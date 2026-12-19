// One Burner session = one throwaway computer, same 7 steps on every driver:
//   1 create (from the image/snapshot) → 2 clone → 3 plant bait → 4 start code-server + watcher
//   → 5 expose port 8080 → 6 stream alerts → 7 destroy
// A driver only has to provide: create(), exec(cmd), url(port), destroy().
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';

export const CODE_PORT = 8080;

export async function loadDriver(name = process.env.BURNER_DRIVER || 'docker') {
  if (name === 'docker') return new (await import('./docker.mjs')).DockerDriver();
  if (name === 'daytona') return new (await import('./daytona.mjs')).DaytonaDriver();
  throw new Error(`unknown BURNER_DRIVER ${name} (docker | daytona)`);
}

// Accepts https://github.com/owner/repo[.git][/tree/<branch>[/sub/path]]
export function parseRepo(input) {
  let u;
  try { u = new URL(String(input).trim()); } catch { throw new Error('Paste a GitHub URL, like https://github.com/owner/repo'); }
  if (u.protocol !== 'https:' || u.hostname !== 'github.com') throw new Error('Only https://github.com/... repos for now');
  const parts = u.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  if (parts.length < 2) throw new Error('That URL has no owner/repo in it');
  const [owner, repoRaw, kind, branch, ...sub] = parts;
  const repo = repoRaw.replace(/\.git$/, '');
  const safe = /^[A-Za-z0-9_.-]+$/;
  if (!safe.test(owner) || !safe.test(repo)) throw new Error('That owner/repo name looks odd');
  if (kind && kind !== 'tree') throw new Error('Link to the repo, or to a folder (…/tree/branch/path)');
  if (branch && !safe.test(branch)) throw new Error('Unsupported branch name');
  for (const s of sub) if (!safe.test(s) || s === '..') throw new Error('Unsupported path');
  return { cloneUrl: `https://github.com/${owner}/${repo}.git`, owner, repo, branch: branch || null, sub: sub.join('/') };
}

const sessions = new Map();
export const getSession = (id) => sessions.get(id);
export const allSessions = () => [...sessions.values()];

export class Session extends EventEmitter {
  constructor(driver, repo) {
    super();
    this.id = randomUUID().slice(0, 8);
    this.driver = driver;
    this.repo = repo;
    this.history = []; // replayed to late or reconnecting viewers
    this.state = 'booting';
    this.seen = new Map(); // alert de-dupe across the two sensors
    this.offset = 0;
    sessions.set(this.id, this);
  }

  push(ev) {
    this.history.push(ev);
    this.emit('event', ev);
  }

  async step(name, fn) {
    const t = Date.now();
    this.push({ type: 'step', step: name, status: 'start' });
    try {
      const detail = await fn();
      this.push({ type: 'step', step: name, status: 'done', ms: Date.now() - t, detail: detail || undefined });
    } catch (e) {
      this.push({ type: 'step', step: name, status: 'fail', ms: Date.now() - t, detail: String(e.message || e).slice(0, 300) });
      throw e;
    }
  }

  async exec(cmd, timeoutSec = 120) {
    const r = await this.driver.exec(this.handle, cmd, timeoutSec);
    if (r.code !== 0) throw new Error(`${cmd.split(' ')[0]} failed (${r.code}): ${r.out.trim().slice(-300)}`);
    return r.out.trim();
  }

  async boot() {
    const t0 = Date.now();
    const r = this.repo;
    try {
      await this.step('create', async () => {
        this.handle = await this.driver.create({ label: this.id });
        return this.driver.describe(this.handle);
      });
      const dir = `$HOME/${r.repo}`;
      await this.step('clone', async () => {
        const b = r.branch ? `-b ${r.branch} ` : '';
        return this.exec(`git clone -q --depth 1 ${b}${r.cloneUrl} ${dir} && git -C ${dir} log -1 --format='%h %s'`);
      });
      await this.step('bait', () => this.exec('bash /opt/burner/plant-bait.sh'));
      await this.step('start', () => this.exec(`bash /opt/burner/start.sh ${dir}${r.sub ? '/' + r.sub : ''}`));
      let url;
      await this.step('expose', async () => { url = await this.driver.url(this.handle, CODE_PORT); return url.replace(/\?.*/, ''); });
      this.state = 'ready';
      this.push({ type: 'ready', url, ms: Date.now() - t0 });
      this.tail();
    } catch (e) {
      this.push({ type: 'error', message: String(e.message || e).slice(0, 400) });
      await this.destroy();
    }
  }

  // Step 6: tail /tmp/burner/events.jsonl inside the sandbox.
  tail() {
    const tick = async () => {
      if (this.state !== 'ready') return;
      try {
        const r = await this.driver.exec(this.handle, `tail -c +${this.offset + 1} /tmp/burner/events.jsonl 2>/dev/null || true`, 15);
        const text = r.out;
        const lastNl = text.lastIndexOf('\n');
        if (lastNl >= 0) {
          this.offset += Buffer.byteLength(text.slice(0, lastNl + 1));
          for (const line of text.slice(0, lastNl).split('\n')) this.ingest(line);
        }
      } catch {}
      this.timer = setTimeout(tick, 700);
    };
    tick();
  }

  ingest(line) {
    let ev;
    try { ev = JSON.parse(line); } catch { return; }
    if (ev.type === 'armed') return this.push({ type: 'bait', items: ev.bait });
    if (ev.type !== 'alert') return;
    // The tap and the watcher can both see the same thing. Keep the first, prefer the tap's richer version.
    const key = ev.kind === 'file' ? `f:${ev.path}` : `n:${ev.host}:${ev.port}`;
    const prev = this.seen.get(key);
    const now = Date.now();
    if (prev && now - prev.t < 15000 && (prev.via === 'tap' || ev.via !== 'tap')) return;
    this.seen.set(key, { t: now, via: ev.via });
    this.push(ev);
  }

  async destroy() {
    if (this.state === 'destroyed' || this.state === 'destroying') return;
    const wasHandle = this.handle;
    this.state = 'destroying';
    clearTimeout(this.timer);
    const t = Date.now();
    try { if (wasHandle) await this.driver.destroy(wasHandle); } catch (e) { console.error('destroy failed', e.message); }
    this.state = 'destroyed';
    this.push({ type: 'destroyed', ms: Date.now() - t });
    setTimeout(() => sessions.delete(this.id), 60_000).unref();
  }
}

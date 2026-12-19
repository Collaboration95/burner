// Smoke test for the Daytona path, one PASS/FAIL line per step. Always deletes what it created.
// Usage: npm run check:daytona   (needs DAYTONA_API_KEY in .env and the snapshot from `npm run setup:daytona`)
// Add --full to also run the whole Burner flow (clone the sample, plant bait, run its npm install, expect alerts).
import { DaytonaDriver, SNAPSHOT } from '../sandbox/daytona.mjs';
import { parseRepo } from '../sandbox/index.mjs';

const FULL = process.argv.includes('--full');
const SAMPLE = process.env.BURNER_SAMPLE || 'https://github.com/Collaboration95/burner/tree/main/fixtures/take-home';
let failed = false;
const results = [];

async function step(name, fn) {
  const t = Date.now();
  try {
    const detail = await fn();
    const line = `PASS  ${name.padEnd(34)} ${String(Date.now() - t).padStart(6)} ms  ${detail ?? ''}`;
    console.log(line);
    results.push(line);
    return true;
  } catch (e) {
    failed = true;
    console.log(`FAIL  ${name.padEnd(34)} ${String(Date.now() - t).padStart(6)} ms  ${String(e.message || e).slice(0, 400)}`);
    return false;
  }
}

let driver, h;
const sh = async (cmd, timeout = 120) => {
  const r = await driver.exec(h, cmd, timeout);
  if (r.code !== 0) throw new Error(`exit ${r.code}: ${r.out.trim().slice(-300)}`);
  return r.out.trim();
};

console.log(`Burner check:daytona (snapshot: ${SNAPSHOT})\n`);
try {
  if (!(await step('api key present', async () => { driver = new DaytonaDriver(); return 'ok'; }))) process.exit(1);

  await step('snapshot exists and is active', async () => {
    const s = await driver.dt.snapshot.get(SNAPSHOT);
    if (s.state !== 'active') throw new Error(`state is ${s.state}; run npm run setup:daytona`);
    return s.state;
  });

  if (!(await step('create sandbox from snapshot', async () => { h = await driver.create({ label: 'check' }); return h.id; }))) process.exit(1);

  await step('image has code-server, node, bait kit', () =>
    sh('code-server --version | head -1 && node -v && test -f /opt/burner/tap.cjs && test -f /etc/burner-sandbox && echo kit-ok'));

  await step('egress: github.com reachable', () =>
    sh('git ls-remote https://github.com/Collaboration95/burner.git HEAD | cut -c1-12', 30));

  await step('egress: 203.0.113.7 blocked (expected)', async () => {
    const r = await driver.exec(h, 'curl -s -m 5 -o /dev/null -w "%{http_code}" http://203.0.113.7/ ; echo " exit=$?"', 20);
    if (/^2\d\d/.test(r.out.trim())) throw new Error('got through: ' + r.out);
    return r.out.trim();
  });

  let dir = '$HOME';
  if (FULL) {
    const repo = parseRepo(SAMPLE);
    dir = `$HOME/${repo.repo}${repo.sub ? '/' + repo.sub : ''}`;
    await step('clone sample take-home', () =>
      sh(`git clone -q --depth 1 ${repo.branch ? '-b ' + repo.branch : ''} ${repo.cloneUrl} $HOME/${repo.repo} && ls ${dir}`, 60));
    await step('plant bait', () => sh('bash /opt/burner/plant-bait.sh'));
  }

  await step('start code-server + watcher', () => sh(`bash /opt/burner/start.sh ${dir}`, 60));

  let url;
  if (await step('signed preview URL (port 8080)', async () => { url = await driver.url(h, 8080); return url.replace(/(\/\/[^.]{6})[^.]*/, '$1…'); })) {
    await step('preview URL loads code-server', async () => {
      const r = await fetch(url, { redirect: 'follow' });
      const body = await r.text();
      const ok = r.ok && /code-server|vscode|workbench/i.test(body);
      const xfo = r.headers.get('x-frame-options');
      const csp = r.headers.get('content-security-policy') || '';
      const framing = xfo || /frame-ancestors/.test(csp) ? ` WARNING iframe may be blocked (x-frame-options=${xfo}; csp frame-ancestors=${/frame-ancestors[^;]*/.exec(csp)?.[0]})` : ' iframe-ok';
      if (!ok) throw new Error(`HTTP ${r.status}, body starts: ${body.slice(0, 200).replace(/\s+/g, ' ')}`);
      return `HTTP ${r.status}${framing}`;
    });
  }

  if (FULL) {
    await step('sample npm install trips alerts', async () => {
      await sh(`cd ${dir} && bash -ic "npm install --no-audit --no-fund" </dev/null`, 90);
      await new Promise((r) => setTimeout(r, 1500));
      const ev = await sh('cat /tmp/burner/events.jsonl');
      const alerts = ev.split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.type === 'alert');
      const files = new Set(alerts.filter((a) => a.kind === 'file').map((a) => a.path));
      const nets = alerts.filter((a) => a.kind === 'net').map((a) => `${a.host}:${a.port} ${a.blocked ? 'blocked' : 'GOT OUT'} (${a.outcome})`);
      if (!files.size || !nets.length) throw new Error(`files=${[...files]} net=${nets}`);
      return `${files.size} bait files read; ${[...new Set(nets)].join(', ')}`;
    });
  }
} finally {
  if (h) await step('delete sandbox', async () => { await driver.destroy(h); return 'deleted'; });
  console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: PASS');
  process.exit(failed ? 1 : 0);
}

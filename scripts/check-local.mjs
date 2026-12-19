// End-to-end check of the whole Burner flow through the real server and API, on whichever driver is set
// (docker by default). It plays the user: paste the sample → wait for VS Code → run `npm install` in the
// sandbox's terminal environment → expect file + network alerts on the event stream → Destroy.
// Usage: npm run check:local   (docker driver needs `npm run image` first)
import { spawn } from 'node:child_process';
import path from 'node:path';


const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = 4400 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const SAMPLE = process.env.BURNER_SAMPLE || 'https://github.com/Collaboration95/burner/tree/main/fixtures/take-home';
let failed = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function step(name, fn) {
  const t = Date.now();
  try {
    const d = await fn();
    console.log(`PASS  ${name.padEnd(36)} ${String(Date.now() - t).padStart(6)} ms  ${d ?? ''}`);
    return d;
  } catch (e) {
    failed = true;
    console.log(`FAIL  ${name.padEnd(36)} ${String(Date.now() - t).padStart(6)} ms  ${String(e.message || e).slice(0, 400)}`);
    throw e;
  }
}

const server = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));

const events = [];
let id;
try {
  await step('server up', async () => {
    for (let i = 0; i < 50; i++) {
      try { const r = await fetch(BASE + '/api/config'); if (r.ok) return JSON.stringify(await r.json()); } catch {}
      await sleep(100);
    }
    throw new Error('server did not start: ' + serverLog);
  });

  await step('UI served', async () => {
    const r = await fetch(BASE + '/');
    const t = await r.text();
    if (!r.ok || !t.includes('<script')) throw new Error('HTTP ' + r.status);
    return `HTTP ${r.status}`;
  });

  await step('rejects non-GitHub URL', async () => {
    const r = await fetch(BASE + '/api/sessions', { method: 'POST', body: JSON.stringify({ repo: 'https://evil.example/x' }) });
    if (r.status !== 400) throw new Error('got ' + r.status);
    return (await r.json()).error;
  });

  id = await step('POST /api/sessions (sample)', async () => {
    const r = await fetch(BASE + '/api/sessions', { method: 'POST', body: JSON.stringify({ repo: SAMPLE }) });
    const j = await r.json();
    if (!j.id) throw new Error(JSON.stringify(j));
    return j.id;
  });

  // Subscribe to the event stream like the browser does.
  const ac = new AbortController();
  (async () => {
    const r = await fetch(`${BASE}/api/sessions/${id}/events`, { signal: ac.signal });
    const dec = new TextDecoder();
    let buf = '';
    for await (const chunk of r.body) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const data = block.split('\n').find((l) => l.startsWith('data: '));
        if (data) events.push(JSON.parse(data.slice(6)));
      }
    }
  })().catch(() => {});

  const waitFor = async (pred, ms, what) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const e = events.find(pred);
      if (e) return e;
      const err = events.find((x) => x.type === 'error');
      if (err) throw new Error(err.message);
      await sleep(100);
    }
    throw new Error('timed out waiting for ' + what);
  };

  const ready = await step('boot → ready (VS Code URL)', async () => {
    const r = await waitFor((e) => e.type === 'ready', 120_000, 'ready');
    const steps = events.filter((e) => e.type === 'step' && e.status === 'done').map((e) => `${e.step} ${e.ms}ms`).join(', ');
    return `${r.ms} ms total [${steps}] ${r.url}`;
  });

  const url = events.find((e) => e.type === 'ready').url;
  await step('code-server page loads', async () => {
    const r = await fetch(url);
    const t = await r.text();
    if (!r.ok || !/vscode|workbench|code-server/i.test(t)) throw new Error(`HTTP ${r.status}`);
    return `HTTP ${r.status}, x-frame-options=${r.headers.get('x-frame-options') || 'none'}`;
  });

  await step('bait list announced', async () => {
    const b = await waitFor((e) => e.type === 'bait', 10_000, 'bait');
    return b.items.map((i) => i.path).join(', ');
  });

  await step('no alerts before running anything', async () => {
    await sleep(1500);
    const a = events.filter((e) => e.type === 'alert');
    if (a.length) throw new Error(JSON.stringify(a));
    return 'quiet';
  });

  // Same environment as the VS Code terminal: interactive bash (reads ~/.bashrc, so the tap is loaded).
  await step('npm install in the sandbox terminal', async () => {
    const { loadDriver } = await import('../sandbox/index.mjs');
    const driver = await loadDriver();
    const handle = await findHandle(driver);
    const r = await driver.exec(handle, `cd $HOME/burner/fixtures/take-home && bash -ic "npm install --no-audit --no-fund" </dev/null 2>&1 | tail -4`, 90);
    return r.out.trim().replace(/\s+/g, ' ');
  });

  await step('file alerts for all 4 bait files', async () => {
    const end = Date.now() + 10_000;
    let files;
    while (Date.now() < end) {
      files = new Set(events.filter((e) => e.type === 'alert' && e.kind === 'file').map((e) => e.path));
      if (files.size >= 4) break;
      await sleep(200);
    }
    if (files.size < 4) throw new Error('only ' + [...files]);
    const sample = events.find((e) => e.type === 'alert' && e.kind === 'file');
    return `${[...files].join(', ')} (by "${sample.proc}", via ${sample.via})`;
  });

  await step('network alert for the exfil attempt', async () => {
    const n = await waitFor((e) => e.type === 'alert' && e.kind === 'net' && e.host === '203.0.113.7', 10_000, 'net alert');
    const other = events.filter((e) => e.type === 'alert' && e.kind === 'net' && e.host !== '203.0.113.7');
    if (other.length) throw new Error('noise alerts: ' + other.map((e) => e.host).join(', '));
    return `${n.method || ''} ${n.url || n.host + ':' + n.port} blocked=${n.blocked} (${n.outcome}, via ${n.via})`;
  });

  await step('DELETE → destroyed', async () => {
    const r = await fetch(`${BASE}/api/sessions/${id}`, { method: 'DELETE' });
    const j = await r.json();
    await waitFor((e) => e.type === 'destroyed', 30_000, 'destroyed');
    return `ok=${j.ok} in ${j.ms} ms`;
  });

  await step('computer is really gone', async () => {
    const { loadDriver } = await import('../sandbox/index.mjs');
    const driver = await loadDriver();
    const h = await findHandle(driver).catch(() => null);
    if (h) throw new Error('still exists: ' + h.id);
    return 'gone';
  });
  ac.abort();
} catch {
  // already reported
} finally {
  server.kill('SIGTERM');
  await sleep(1500);
  console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: PASS');
  if (failed) console.log('\n--- server log ---\n' + serverLog.slice(-3000));
  process.exit(failed ? 1 : 0);
}

// The server owns the session; find its computer by the session label so we can play "the user's terminal".
async function findHandle(driver) {
  if (driver.name === 'docker') {
    const { execFileSync } = await import('node:child_process');
    const out = execFileSync('docker', ['ps', '-q', '--filter', `name=burner-${id}`]).toString().trim();
    if (!out) throw new Error('no container');
    return { id: out };
  }
  for await (const sb of driver.dt.list({ labels: { app: 'burner', session: id } })) return { sb, id: sb.id };
  throw new Error('no sandbox');
}

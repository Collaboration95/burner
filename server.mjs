// Burner web server: static UI + a tiny JSON/SSE API. No framework.
//   GET    /api/config               → {driver, sample}
//   POST   /api/sessions {repo}      → {id}            (boots a burner in the background)
//   GET    /api/sessions/:id/events  → Server-Sent Events (history replayed, then live)
//   DELETE /api/sessions/:id         → {ok}            (destroys the computer)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { loadDriver, parseRepo, Session, getSession, allSessions } from './sandbox/index.mjs';
import { watchSession, alookEnabled } from './sandbox/alook.mjs';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const PORT = Number(process.env.PORT || 4321);
const SAMPLE = process.env.BURNER_SAMPLE || 'https://github.com/Collaboration95/burner/tree/main/fixtures/take-home';
const MAX_SESSIONS = Number(process.env.BURNER_MAX_SESSIONS || 3);
const MAX_MINUTES = Number(process.env.BURNER_MAX_MINUTES || 30);

const driver = await loadDriver();

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
function serveStatic(req, res) {
  const u = new URL(req.url, 'http://x');
  let p = path.normalize(decodeURIComponent(u.pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p === '/' || p === '') p = '/index.html';
  for (const base of [path.join(ROOT, 'public'), path.join(ROOT, 'assets')]) {
    const f = path.join(base, p.replace(/^\/assets\//, '/'));
    if (f.startsWith(base) && fs.existsSync(f) && fs.statSync(f).isFile()) {
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      return fs.createReadStream(f).pipe(res);
    }
  }
  res.writeHead(404).end('not found');
}

const json = (res, code, body) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
const readBody = (req) => new Promise((resolve) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => resolve(b)); });

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const m = u.pathname.match(/^\/api\/sessions\/([\w-]+)(\/events)?$/);
  try {
    if (u.pathname === '/api/config') return json(res, 200, { driver: driver.name, sample: SAMPLE });

    if (u.pathname === '/api/sessions' && req.method === 'POST') {
      let repo;
      try { repo = parseRepo(JSON.parse((await readBody(req)) || '{}').repo); } catch (e) { return json(res, 400, { error: e.message }); }
      const live = allSessions().filter((s) => s.state === 'booting' || s.state === 'ready');
      if (live.length >= MAX_SESSIONS) return json(res, 429, { error: `Already ${live.length} burners running. Destroy one first.` });
      const s = new Session(driver, repo);
      console.log(`[${s.id}] ${driver.name}: ${repo.cloneUrl}${repo.sub ? ' /' + repo.sub : ''}`);
      s.on('event', (ev) => console.log(`[${s.id}]`, ev.type, ev.step || ev.kind || '', ev.status || ev.path || ev.host || ev.message || ev.url || ''));
      watchSession(s, { uiUrl: process.env.BURNER_PUBLIC_URL || `http://localhost:${PORT}/` });
      s.boot();
      setTimeout(() => s.destroy(), MAX_MINUTES * 60_000).unref();
      return json(res, 200, { id: s.id });
    }

    if (m) {
      const s = getSession(m[1]);
      if (!s) return json(res, 404, { error: 'No such burner (it may already be destroyed)' });
      if (m[2] && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        const send = (ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`);
        s.history.forEach(send);
        s.on('event', send);
        const ping = setInterval(() => res.write(': ping\n\n'), 15000);
        req.on('close', () => { s.off('event', send); clearInterval(ping); });
        return;
      }
      if (!m[2] && req.method === 'DELETE') {
        await s.destroy();
        return json(res, 200, { ok: true, ms: s.history.at(-1)?.ms });
      }
    }

    if (req.method === 'GET' && !u.pathname.startsWith('/api/')) return serveStatic(req, res);
    json(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(e);
    json(res, 500, { error: String(e.message || e) });
  }
});

server.listen(PORT, process.env.HOST || '127.0.0.1', () => console.log(`Burner on http://localhost:${PORT} (driver: ${driver.name}${alookEnabled ? ', Alook webhook on' : ''})`));

// Never leave computers behind.
let quitting = false;
async function quit() {
  if (quitting) process.exit(1);
  quitting = true;
  console.log('\ndestroying all burners…');
  await Promise.all(allSessions().map((s) => s.destroy()));
  await driver.cleanupAll?.().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', quit);
process.on('SIGTERM', quit);

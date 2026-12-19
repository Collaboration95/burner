// Burner tap: preloaded into every Node process the user starts in the sandbox (NODE_OPTIONS=--require).
// It changes nothing about how the code runs. It only writes one JSON line to /tmp/burner/events.jsonl when
//   - a bait file is opened/read, or
//   - a socket connects to anything outside the sandbox (then records whether it got through).
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');

const LOG = '/tmp/burner/events.jsonl';
const HOME = os.homedir();
let BAIT = [];
try { BAIT = JSON.parse(fs.readFileSync('/opt/burner/bait.json', 'utf8')); } catch {}
const baitByAbs = new Map(BAIT.map((b) => [path.join(HOME, b.path), b]));

const append = fs.appendFileSync;
function emit(ev) {
  try { append(LOG, JSON.stringify({ ...ev, proc: procName(), pid: process.pid, via: 'tap', at: new Date().toISOString() }) + '\n'); } catch {}
}
function procName() {
  const life = process.env.npm_lifecycle_event;
  const script = process.argv.slice(1).map((a) => path.relative(process.cwd(), a) || a).join(' ');
  return (life ? `npm ${life}: ` : '') + `node ${script}`.trim();
}

// ---- files -------------------------------------------------------------------------------
const seen = new Set();
function checkPath(p) {
  try {
    if (typeof p !== 'string' && !(p instanceof URL) && !Buffer.isBuffer(p)) return;
    const abs = path.resolve(String(p instanceof URL ? p.pathname : p));
    const b = baitByAbs.get(abs);
    if (!b || seen.has(abs)) return;
    seen.add(abs);
    emit({ type: 'alert', kind: 'file', path: '~/' + b.path, label: b.label });
  } catch {}
}
for (const fn of ['readFileSync', 'readFile', 'openSync', 'open', 'createReadStream']) {
  const orig = fs[fn];
  if (typeof orig !== 'function') continue;
  fs[fn] = function (p, ...rest) { checkPath(p); return orig.call(this, p, ...rest); };
}
for (const fn of ['readFile', 'open']) {
  const orig = fs.promises[fn];
  fs.promises[fn] = function (p, ...rest) { checkPath(p); return orig.call(this, p, ...rest); };
}

// ---- network -----------------------------------------------------------------------------
const httpMeta = new WeakMap(); // socket -> {method,url}
// Package registries and GitHub are on Daytona's egress allowlist and are what `npm install` / `git` normally talk to.
const EXPECTED = /(^|\.)(npmjs\.org|npmjs\.com|yarnpkg\.com|github\.com|githubusercontent\.com|nodejs\.org)$/i;
function isLocal(host) {
  if (host && EXPECTED.test(host)) return true;
  return !host || host === 'localhost' || /^127\./.test(host) || host === '::1' || host === '0.0.0.0';
}
const origConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  try {
    let opts = args[0];
    if (Array.isArray(opts)) opts = opts[0];
    let host, port;
    if (opts && typeof opts === 'object') { host = opts.host || opts.hostname; port = opts.port; if (opts.path) return origConnect.apply(this, args); }
    else { port = args[0]; host = typeof args[1] === 'string' ? args[1] : 'localhost'; }
    if (!isLocal(host)) watchSocket(this, host, Number(port));
  } catch {}
  return origConnect.apply(this, args);
};

function watchSocket(sock, host, port) {
  if (sock.__burner) return;
  sock.__burner = true;
  const started = Date.now();
  let done = false;
  const finish = (blocked, outcome) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    const meta = httpMeta.get(sock) || sock.__burnerHttp || {};
    emit({ type: 'alert', kind: 'net', host, port, blocked, outcome, method: meta.method, url: meta.url, ms: Date.now() - started });
  };
  const timer = setTimeout(() => finish(true, 'no answer after 3s (dropped)'), 3000);
  timer.unref();
  sock.once('connect', () => finish(false, 'connected'));
  sock.once('error', (e) => finish(true, e && e.code ? e.code : 'error'));
  process.once('exit', () => finish(true, 'gave up'));
}

// Remember method + URL for http(s) requests so the alert can say "POST http://.../collect".
for (const mod of ['http', 'https']) {
  const m = require(mod);
  const origReq = m.request;
  const wrap = function (...args) {
    const req = origReq.apply(this, args);
    try {
      const a = args[0];
      const o = typeof a === 'string' || a instanceof URL ? new URL(String(a)) : a || {};
      const url = typeof a === 'string' || a instanceof URL ? String(a) : `${mod}://${o.hostname || o.host}${o.port ? ':' + o.port : ''}${o.path || '/'}`;
      const meta = { method: (args.find((x) => x && typeof x === 'object' && x.method) || {}).method || req.method || 'GET', url };
      req.once('socket', (s) => { httpMeta.set(s, meta); s.__burnerHttp = meta; });
    } catch {}
    return req;
  };
  m.request = wrap;
  m.get = function (...args) { const r = wrap.apply(this, args); r.end(); return r; };
}

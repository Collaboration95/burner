// Burner watcher: a second, independent sensor that runs outside the repo's processes.
//   - bait files: polls access time (catches `cat ~/.ssh/id_ed25519`, python, anything, not just Node)
//   - network: polls /proc/net/tcp{,6} for outbound connections stuck in SYN_SENT (nobody answered: blocked)
// Writes JSON lines to /tmp/burner/events.jsonl, the same file the tap writes to.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LOG = '/tmp/burner/events.jsonl';
const HOME = os.homedir();
const BAIT = JSON.parse(fs.readFileSync('/opt/burner/bait.json', 'utf8'));
const emit = (ev) => fs.appendFileSync(LOG, JSON.stringify({ ...ev, at: new Date().toISOString() }) + '\n');

// Reset atime below mtime, then any read bumps it (works with relatime).
const OLD = new Date('2020-01-01T00:00:00Z');
const armed = new Map();
for (const b of BAIT) {
  const abs = path.join(HOME, b.path);
  try { const st = fs.statSync(abs); fs.utimesSync(abs, OLD, st.mtime); armed.set(abs, b); } catch {}
}
emit({ type: 'armed', bait: BAIT.map((b) => ({ path: '~/' + b.path, label: b.label })) });

function pollFiles() {
  for (const [abs, b] of armed) {
    try {
      const st = fs.statSync(abs);
      if (st.atimeMs > OLD.getTime() + 1000) {
        emit({ type: 'alert', kind: 'file', path: '~/' + b.path, label: b.label, via: 'atime' });
        fs.utimesSync(abs, OLD, st.mtime); // re-arm
      }
    } catch {}
  }
}

const hex2ip4 = (h) => h.match(/../g).reverse().map((x) => parseInt(x, 16)).join('.');
function hex2ip6(h) {
  // /proc stores four little-endian 32-bit words
  const words = h.match(/.{8}/g).map((w) => w.match(/../g).reverse().join(''));
  const full = words.join('');
  if (full.startsWith('00000000000000000000ffff')) return hex2ip4(h.slice(24));
  return full.match(/.{4}/g).join(':');
}
const reported = new Set();
function pollNet() {
  for (const [file, v6] of [['/proc/net/tcp', false], ['/proc/net/tcp6', true]]) {
    let lines;
    try { lines = fs.readFileSync(file, 'utf8').trim().split('\n').slice(1); } catch { continue; }
    for (const line of lines) {
      const f = line.trim().split(/\s+/);
      if (f[3] !== '02') continue; // 02 = SYN_SENT
      const [ipHex, portHex] = f[2].split(':');
      const host = v6 ? hex2ip6(ipHex) : hex2ip4(ipHex);
      const port = parseInt(portHex, 16);
      if (/^127\./.test(host) || host === '0:0:0:0:0:0:0:1') continue;
      const key = `${host}:${port}:${f[1]}`;
      if (reported.has(key)) continue;
      reported.add(key);
      emit({ type: 'alert', kind: 'net', host, port, blocked: true, outcome: 'SYN_SENT, no answer', via: 'proc' });
    }
  }
}

setInterval(() => { pollFiles(); pollNet(); }, 200);

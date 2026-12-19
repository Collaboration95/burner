// CLI: open a repo on a burner through the running Burner server and print the links.
// Made for agents too (e.g. Claude Code in an Alook room): `npm run open -- https://github.com/owner/repo`
// Talks to BURNER_URL (default http://localhost:4321), so the session shows up in the UI and Destroy works.
const BASE = (process.env.BURNER_URL || `http://localhost:${process.env.PORT || 4321}`).replace(/\/$/, '');
const repo = process.argv[2];
if (!repo) {
  console.error('usage: npm run open -- <github repo url>');
  process.exit(2);
}

let res;
try {
  res = await fetch(`${BASE}/api/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ repo }) });
} catch {
  console.error(`Burner server not reachable at ${BASE}. Start it with npm start (or set BURNER_URL).`);
  process.exit(1);
}
const j = await res.json();
if (!res.ok) { console.error('error:', j.error); process.exit(1); }

const r = await fetch(`${BASE}/api/sessions/${j.id}/events`);
const dec = new TextDecoder();
let buf = '';
for await (const chunk of r.body) {
  buf += dec.decode(chunk, { stream: true });
  let i;
  while ((i = buf.indexOf('\n\n')) >= 0) {
    const line = buf.slice(0, i).split('\n').find((l) => l.startsWith('data: '));
    buf = buf.slice(i + 2);
    if (!line) continue;
    const ev = JSON.parse(line.slice(6));
    if (ev.type === 'step' && ev.status === 'done') console.error(`  ✓ ${ev.step} ${(ev.ms / 1000).toFixed(1)}s`);
    if (ev.type === 'error') { console.error('error:', ev.message); process.exit(1); }
    if (ev.type === 'ready') {
      console.log(`VS Code:      ${ev.url}`);
      console.log(`Burner panel: ${BASE}/?s=${j.id}`);
      console.log(`Destroy:      curl -X DELETE ${BASE}/api/sessions/${j.id}`);
      process.exit(0);
    }
  }
}

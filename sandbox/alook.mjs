// Optional Alook integration: post session links and alerts into a team's Alook room through a bot's
// generic inbound webhook (POST /bot/:token; the generic formatter reads title/summary/event).
// Set ALOOK_WEBHOOK_URL to the full URL from the Alook bot's webhook settings. Unset = silent no-op.
const URL_ = process.env.ALOOK_WEBHOOK_URL;
export const alookEnabled = Boolean(URL_);

async function post(body) {
  if (!URL_) return;
  try {
    const r = await fetch(URL_, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    if (!r.ok) console.error(`alook webhook: HTTP ${r.status}`);
  } catch (e) {
    console.error('alook webhook failed:', e.message);
  }
}

const repoLabel = (s) => s.repo.cloneUrl.replace(/\.git$/, '') + (s.repo.branch ? `/tree/${s.repo.branch}` : '') + (s.repo.sub ? '/' + s.repo.sub : '');

// Wire one session: a message when VS Code is ready, then alerts batched over 2 s so one npm install = one message.
export function watchSession(s, { uiUrl } = {}) {
  if (!URL_) return;
  let pending = [];
  const told = new Set(); // one message per bait file / destination, even if both sensors report it
  let timer = null;
  const flush = () => {
    timer = null;
    const alerts = pending;
    pending = [];
    const files = [...new Set(alerts.filter((a) => a.kind === 'file').map((a) => a.path))];
    const nets = [...new Set(alerts.filter((a) => a.kind === 'net').map((a) => `${a.host}:${a.port}${a.blocked ? ' (blocked)' : ' (GOT OUT)'}`))];
    const parts = [];
    if (files.length) parts.push(`tried to read ${files.join(', ')}`);
    if (nets.length) parts.push(`${files.length ? 'and ' : ''}call ${nets.join(', ')}`);
    const who = alerts.find((a) => a.proc)?.proc;
    post({
      event: 'burner.alert',
      title: `Take-home repo ${repoLabel(s)} ${parts.join(' ')}`,
      summary: `Burner session ${s.id}: ${files.length} bait file(s) read, ${nets.length} outbound attempt(s)${who ? `, by "${who}"` : ''}. The secrets were fake bait and the computer is disposable.`,
      session: s.id,
      repo: repoLabel(s),
      alerts,
    });
  };
  s.on('event', (ev) => {
    if (ev.type === 'ready') {
      post({
        event: 'burner.session.ready',
        title: `Burner ready: ${repoLabel(s)} is open in VS Code on a throwaway computer`,
        summary: `Open VS Code: ${ev.url}${uiUrl ? `\nBurner panel (alerts + Destroy): ${uiUrl}?s=${s.id}` : ''}\nBooted in ${(ev.ms / 1000).toFixed(1)} s.`,
        session: s.id,
        repo: repoLabel(s),
        url: ev.url,
      });
    } else if (ev.type === 'alert') {
      const key = ev.kind === 'file' ? ev.path : `${ev.host}:${ev.port}`;
      if (told.has(key)) return;
      told.add(key);
      pending.push(ev);
      timer ??= setTimeout(flush, 2000);
    } else if (ev.type === 'destroyed') {
      if (timer) { clearTimeout(timer); flush(); }
      post({ event: 'burner.session.destroyed', title: `Burner ${s.id} destroyed (${repoLabel(s)})`, summary: 'The computer and everything the repo touched are gone.', session: s.id });
    }
  });
}

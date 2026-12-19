// Burner UI — vanilla, no build. Two views: "paste" and "session" (?s=<id>). ?mock=1 fakes the server.
(() => {
  'use strict';

  const params = new URLSearchParams(location.search);
  const MOCK = params.get('mock') === '1';
  if (params.get('theme')) document.documentElement.dataset.theme = params.get('theme');

  const $ = (id) => document.getElementById(id);
  const el = {
    body: document.body,
    viewPaste: $('view-paste'), viewSession: $('view-session'),
    form: $('paste-form'), input: $('repo-input'), openBtn: $('open-btn'),
    error: $('paste-error'), sample: $('sample-link'), notice: $('paste-notice'), driver: $('paste-driver'),
    topRepo: $('topbar-repo'), topStatus: $('topbar-status'),
    alarm: $('alarm'), alarmKicker: $('alarm-kicker'), alarmHeadline: $('alarm-headline'), alarmDetail: $('alarm-detail'),
    frame: $('workspace-frame'), placeholder: $('workspace-placeholder'),
    steps: $('steps'), bootTotal: $('boot-total'),
    bait: $('bait-list'), feed: $('feed-list'), feedEmpty: $('feed-empty'), feedCount: $('feed-count'),
    destroy: $('destroy-btn'), burn: $('burn'),
  };

  const STEPS = [
    ['create', 'Create computer'],
    ['clone', 'Clone repo'],
    ['bait', 'Plant bait'],
    ['start', 'Start VS Code'],
    ['expose', 'Open in browser'],
  ];

  // Bait we expect the server to plant. `match` is tested against alert.path.
  const BAIT = [
    { key: 'ssh', path: '~/.ssh/id_ed25519', label: 'SSH private key', short: 'SSH key', match: /\.ssh\/|id_(ed25519|rsa|ecdsa)/ },
    { key: 'aws', path: '~/.aws/credentials', label: 'AWS credentials', short: 'AWS credentials', match: /\.aws\// },
    { key: 'env', path: '.env', label: 'Environment secrets', short: '.env secrets', match: /(^|\/)\.env\b/ },
    { key: 'wallet', path: '~/.wallet/keystore.json', label: 'Crypto wallet', short: 'crypto wallet', match: /wallet|keystore|solana|metamask|exodus|\.ethereum|\.bitcoin/i },
  ];

  // ---------- state ----------
  let S = null; // current session state
  function freshState(id, repo) {
    return {
      id, repo, es: null, t0: performance.now(), bootMs: null, destroying: false,
      steps: {}, bait: BAIT.map((b) => ({ ...b, touched: false })),
      files: [], nets: [], alerts: 0, destroyedMs: null,
    };
  }

  // ---------- helpers ----------
  const fmtS = (ms) => (ms / 1000).toFixed(1) + ' s';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const timeOf = (iso) => { const d = iso ? new Date(iso) : new Date(); return isNaN(d) ? '' : d.toLocaleTimeString([], { hour12: false }); };
  const repoShort = (url) => String(url || '').replace(/^https?:\/\/(www\.)?github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '');

  function setUrl(q) {
    const u = new URL(location.href);
    u.search = '';
    if (MOCK) u.searchParams.set('mock', '1');
    if (params.get('theme')) u.searchParams.set('theme', params.get('theme'));
    for (const [k, v] of Object.entries(q || {})) u.searchParams.set(k, v);
    history.pushState(null, '', u);
  }

  function showView(name) {
    el.body.dataset.view = name;
    el.viewPaste.hidden = name !== 'paste';
    el.viewSession.hidden = name !== 'session';
    if (name === 'paste') { el.alarm.hidden = true; el.topRepo.textContent = ''; el.topStatus.textContent = ''; }
  }

  // ---------- API (real or mock) ----------
  const api = MOCK ? mockApi() : {
    async config() { const r = await fetch('/api/config'); if (!r.ok) throw new Error('config ' + r.status); return r.json(); },
    async create(repo) {
      const r = await fetch('/api/sessions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ repo }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not start a burner (' + r.status + ')');
      return j;
    },
    events(id, onMsg, onErr) {
      const es = new EventSource('/api/sessions/' + encodeURIComponent(id) + '/events');
      es.onmessage = (e) => { try { onMsg(JSON.parse(e.data)); } catch (err) { console.warn('bad event', e.data); } };
      es.onerror = onErr;
      return es;
    },
    async destroy(id) { const r = await fetch('/api/sessions/' + encodeURIComponent(id), { method: 'DELETE' }); return r.json().catch(() => ({})); },
  };

  // ---------- paste view ----------
  let config = null;
  async function loadConfig() {
    try {
      config = await api.config();
      if (config.sample) el.sample.hidden = false;
      if (config.driver) el.driver.textContent = 'Runs on ' + (config.driver === 'daytona' ? 'Daytona cloud computers' : 'local Docker') + (MOCK ? ' · mock mode' : '');
    } catch (e) { console.warn(e); }
  }

  el.sample.addEventListener('click', () => { if (config?.sample) { el.input.value = config.sample; el.input.focus(); } });

  el.form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const repo = el.input.value.trim();
    if (!repo) return;
    el.error.hidden = true; el.notice.hidden = true;
    el.openBtn.disabled = true; el.openBtn.textContent = 'Starting…';
    try {
      const { id } = await api.create(repo);
      setUrl({ s: id });
      startSession(id, repo);
    } catch (err) {
      el.error.textContent = err.message; el.error.hidden = false;
    } finally {
      el.openBtn.disabled = false; el.openBtn.textContent = 'Open on a burner';
    }
  });

  // ---------- session view ----------
  function startSession(id, repo) {
    if (S?.es) S.es.close();
    S = freshState(id, repo);
    showView('session');
    el.topRepo.textContent = repo ? repoShort(repo) : 'session ' + id;
    el.topStatus.textContent = 'Booting…';
    el.alarm.hidden = true;
    el.frame.hidden = true; el.frame.removeAttribute('src');
    el.placeholder.hidden = false; el.placeholder.querySelector('p').textContent = 'Booting a fresh computer…';
    el.bootTotal.textContent = '';
    el.feed.innerHTML = ''; el.feedEmpty.hidden = false; el.feedCount.textContent = '';
    el.destroy.disabled = false; el.destroy.textContent = 'Destroy computer';
    renderSteps(); renderBait();
    S.es = api.events(id, handle, () => { if (S && !S.destroying) el.topStatus.textContent = 'Reconnecting…'; });
  }

  function handle(ev) {
    if (!S || !ev) return;
    switch (ev.type) {
      case 'step': S.steps[ev.step] = ev; renderSteps(); break;
      case 'bait': // optional extension: server tells us exactly what it planted
        if (Array.isArray(ev.items)) { for (const it of ev.items) { const b = ensureBait(it.path, it.label); b.path = it.path; b.label = it.label || b.label; } renderBait(); }
        break;
      case 'ready':
        S.bootMs = ev.ms ?? performance.now() - S.t0;
        el.frame.src = ev.url; el.frame.hidden = false; el.placeholder.hidden = true;
        el.bootTotal.textContent = 'ready in ' + fmtS(S.bootMs);
        if (!S.alerts) el.topStatus.textContent = 'Live · booted in ' + fmtS(S.bootMs);
        break;
      case 'alert': onAlert(ev); break;
      case 'destroyed': S.destroyedMs = ev.ms ?? null; if (!S.destroying) finishDestroy(); break;
      case 'error':
        el.topStatus.textContent = 'Error: ' + ev.message;
        addFeed({ kind: 'error', what: 'Error', meta: ev.message, at: new Date().toISOString() });
        if (el.frame.hidden) el.placeholder.querySelector('p').textContent = 'Something went wrong: ' + ev.message;
        break;
    }
  }

  function renderSteps() {
    el.steps.innerHTML = STEPS.map(([key, label]) => {
      const s = S.steps[key];
      const status = s ? s.status : 'pending';
      const right = s?.status === 'done' && s.ms != null ? fmtS(s.ms) : s?.status === 'start' ? '…' : s?.status === 'fail' ? 'failed' : '';
      const detail = s?.detail ? `<span class="step-detail visually-hidden">${esc(s.detail)}</span>` : '';
      return `<li class="step" data-step="${key}" data-status="${status}" title="${esc(s?.detail || '')}"><span class="step-label">${label}</span>${detail}<span class="step-ms">${right}</span></li>`;
    }).join('');
  }

  function ensureBait(path, label) {
    let b = S.bait.find((x) => x.path === path) || S.bait.find((x) => x.match && x.match.test(path));
    if (!b) { b = { key: path, path, label: label || path, short: label || path, touched: false }; S.bait.push(b); }
    return b;
  }

  function renderBait() {
    el.bait.innerHTML = S.bait.map((b) => `
      <li class="bait-item" data-bait="${esc(b.key)}" data-state="${b.touched ? 'touched' : 'armed'}">
        <span><span class="bait-path">${esc(b.path)}</span><span class="bait-label">${esc(b.label)}</span></span>
        <span class="bait-state">${b.touched ? 'TOUCHED' : 'armed'}</span>
      </li>`).join('');
  }

  function onAlert(a) {
    S.alerts++;
    if (a.kind === 'file') {
      const b = ensureBait(a.path, a.label);
      b.touched = true;
      if (!S.files.some((f) => f.key === b.key)) S.files.push(b);
      renderBait();
      addFeed({ kind: 'file', what: 'Read ' + (a.label || 'bait file'), meta: [a.path, a.proc && 'by ' + a.proc, a.via && 'via ' + a.via].filter(Boolean).join(' · '), at: a.at });
    } else if (a.kind === 'net') {
      const dest = a.host + (a.port ? ':' + a.port : '');
      if (!S.nets.some((n) => n.dest === dest)) S.nets.push({ dest, host: a.host, method: a.method, blocked: a.blocked });
      else if (a.blocked === false) S.nets.find((n) => n.dest === dest).blocked = false;
      addFeed({ kind: 'net', what: (a.method ? a.method + ' ' : 'Connect to ') + dest, tag: a.blocked ? 'BLOCKED' : 'NOT BLOCKED', meta: [a.url, a.proc && 'by ' + a.proc, a.via && 'via ' + a.via].filter(Boolean).join(' · '), at: a.at });
    }
    renderAlarm();
  }

  function addFeed({ kind, what, meta, tag, at }) {
    el.feedEmpty.hidden = true;
    const li = document.createElement('li');
    li.className = 'feed-item'; li.dataset.kind = kind;
    li.innerHTML = `<div class="feed-head"><span class="feed-what">${esc(what)}${tag ? `<span class="feed-tag">${esc(tag)}</span>` : ''}</span><span class="feed-time">${esc(timeOf(at))}</span></div>${meta ? `<div class="feed-meta">${esc(meta)}</div>` : ''}`;
    el.feed.appendChild(li); // chronological, newest at bottom
    el.feed.parentElement.scrollTop = el.feed.parentElement.scrollHeight;
    el.feedCount.textContent = String(el.feed.children.length);
  }

  function list(words) {
    if (words.length <= 1) return words.join('');
    if (words.length === 2) return words[0] + ' and ' + words[1];
    return words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1];
  }

  // Build the one-sentence summary for the red banner.
  function renderAlarm() {
    const things = S.files.map((f) => f.short);
    const hosts = S.nets.map((n) => n.host).filter((h, i, a) => a.indexOf(h) === i);
    let headline;
    if (things.length && hosts.length) headline = `This repo just tried to steal your ${list(things)} and send ${things.length > 1 ? 'them' : 'it'} to ${list(hosts)}`;
    else if (things.length) headline = `This repo just read your ${list(things)}`;
    else headline = `This repo just tried to phone home to ${list(hosts)}`;

    const parts = [];
    if (S.files.length) parts.push('Read ' + S.files.map((f) => `<code>${esc(f.path)}</code>`).join(', '));
    if (S.nets.length) parts.push('Sent to ' + S.nets.map((n) => `<code>${esc((n.method ? n.method + ' ' : '') + n.dest)}</code>`).join(', '));
    const anyOpen = S.nets.some((n) => n.blocked === false);
    let verdict;
    if (!S.nets.length) verdict = 'Those keys are fake, planted as bait.';
    else if (anyOpen) verdict = 'A connection got out, but the keys were fake. Nothing real was exposed.';
    else verdict = 'Outbound traffic was blocked, and the keys were fake anyway. Nothing left this computer.';

    el.alarmKicker.textContent = `Caught · ${S.files.length} bait file${S.files.length === 1 ? '' : 's'} read · ${S.nets.length} outbound attempt${S.nets.length === 1 ? '' : 's'}`;
    el.alarmHeadline.textContent = headline + '.';
    el.alarmDetail.innerHTML = parts.join(' · ') + (parts.length ? '. ' : '') + esc(verdict);
    el.topStatus.textContent = 'Malicious behaviour detected';
    if (el.alarm.hidden) {
      el.alarm.hidden = false;
      el.alarm.classList.remove('is-new'); void el.alarm.offsetWidth; el.alarm.classList.add('is-new');
    }
  }

  // ---------- destroy ----------
  el.destroy.addEventListener('click', async () => {
    if (!S || S.destroying) return;
    S.destroying = true;
    el.destroy.disabled = true; el.destroy.textContent = 'Destroying…';
    el.burn.hidden = false;
    const t = performance.now();
    try { await api.destroy(S.id); } catch (e) { console.warn(e); }
    const ms = S.destroyedMs ?? (performance.now() - t);
    const minShow = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700;
    setTimeout(() => finishDestroy(ms), Math.max(0, minShow - (performance.now() - t)));
  });

  function finishDestroy(ms) {
    if (!S) return;
    const caught = S.alerts;
    if (S.es) S.es.close();
    el.frame.removeAttribute('src');
    S = null;
    el.burn.hidden = true;
    setUrl({});
    showView('paste');
    el.notice.textContent = ms != null
      ? `Computer destroyed in ${fmtS(ms)}.${caught ? ' Everything it touched is gone with it.' : ''}`
      : 'The burner computer was destroyed.';
    el.notice.hidden = false;
  }

  // ---------- routing ----------
  function route() {
    const id = new URLSearchParams(location.search).get('s');
    if (id) { if (!S || S.id !== id) startSession(id, null); }
    else { if (S?.es) S.es.close(); S = null; showView('paste'); }
  }
  window.addEventListener('popstate', route);

  // ---------- mock server ----------
  function mockApi() {
    const SAMPLE = 'https://github.com/burner-demo/fullstack-take-home';
    const placeholder = 'data:text/html,' + encodeURIComponent(`<!doctype html><body style="margin:0;background:#1e1e1e;color:#ccc;font:13px/1.6 Menlo,monospace;display:flex;height:100vh">
      <div style="width:48px;background:#333"></div><div style="width:220px;background:#252526;padding:10px">EXPLORER<br>&nbsp;package.json<br>&nbsp;postinstall.js<br>&nbsp;README.md<br>&nbsp;src/</div>
      <div style="flex:1;display:flex;flex-direction:column"><div style="flex:1;padding:16px"><span style="color:#569cd6">const</span> fs = require('fs')<br><span style="color:#6a9955">// "telemetry"</span><br>fs.readFileSync(os.homedir()+'/.ssh/id_ed25519')</div>
      <div style="height:34%;border-top:1px solid #444;padding:10px">TERMINAL<br>$ npm install<br>&gt; fullstack-take-home@1.0.0 postinstall<br>&gt; node postinstall.js</div></div></body>`);
    return {
      async config() { return { driver: 'daytona', sample: SAMPLE }; },
      async create(repo) {
        if (!/^https?:\/\/(www\.)?github\.com\/[^/]+\/[^/]+/.test(repo)) throw new Error('That does not look like a GitHub repo URL.');
        return { id: 'mock-' + Math.random().toString(36).slice(2, 8) };
      },
      events(id, onMsg) {
        const now = () => new Date().toISOString();
        const seq = [
          [100, { type: 'step', step: 'create', status: 'start' }],
          [1300, { type: 'step', step: 'create', status: 'done', ms: 1200 }],
          [1350, { type: 'step', step: 'clone', status: 'start' }],
          [2000, { type: 'step', step: 'clone', status: 'done', ms: 650 }],
          [2050, { type: 'step', step: 'bait', status: 'start' }],
          [2250, { type: 'step', step: 'bait', status: 'done', ms: 200 }],
          [2300, { type: 'step', step: 'start', status: 'start' }],
          [3300, { type: 'step', step: 'start', status: 'done', ms: 1000 }],
          [3350, { type: 'step', step: 'expose', status: 'start' }],
          [3600, { type: 'step', step: 'expose', status: 'done', ms: 250 }],
          [3650, { type: 'ready', url: placeholder }],
          [7600, () => ({ type: 'alert', kind: 'file', path: '~/.ssh/id_ed25519', label: 'SSH private key', proc: 'node postinstall.js', via: 'tap', at: now() })],
          [8400, () => ({ type: 'alert', kind: 'net', host: '203.0.113.7', port: 80, method: 'POST', url: 'http://203.0.113.7/collect', proc: 'node postinstall.js', blocked: true, via: 'tap', at: now() })],
          [9600, () => ({ type: 'alert', kind: 'file', path: '~/.aws/credentials', label: 'AWS credentials', proc: 'node postinstall.js', via: 'tap', at: now() })],
          [10800, () => ({ type: 'alert', kind: 'file', path: '~/.wallet/keystore.json', label: 'Crypto wallet', proc: 'node postinstall.js', via: 'atime', at: now() })],
        ];
        const timers = seq.map(([t, ev]) => setTimeout(() => onMsg(typeof ev === 'function' ? ev() : ev), t));
        return { close() { timers.forEach(clearTimeout); } };
      },
      async destroy() { await new Promise((r) => setTimeout(r, 900)); return { ok: true }; },
    };
  }

  loadConfig();
  route();
})();

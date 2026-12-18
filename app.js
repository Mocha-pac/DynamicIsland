/* Dynamic Island for Windows — renderer */
const B = window.bridge;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const island = $('#island');
const root = document.documentElement;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad2 = (n) => String(n).padStart(2, '0');
const fmt = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${pad2(s % 60)}`; };
const hms = (sec, tenths) => {
  sec = Math.max(0, sec);
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = Math.floor(sec % 60);
  const base = h ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
  return tenths ? base + '.' + Math.floor((sec * 10) % 10) : base;
};
const uid = () => Math.random().toString(36).slice(2, 10);
const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const clockText = (d = new Date()) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '');

const THEMES = {
  violet: ['#8b5cf6', '#c084fc'], blue: ['#3b82f6', '#7dd3fc'], pink: ['#ec4899', '#f9a8d4'], emerald: ['#10b981', '#6ee7b7'],
  amber: ['#f59e0b', '#fcd34d'], crimson: ['#ef4444', '#fb7185'], cyan: ['#06b6d4', '#67e8f9'], mono: ['#71717a', '#e4e4e7'],
  scarlet: ['#cb1306', '#ff3a24', 'assets/scarlet.png'],
};
const FONTS = [['Caveat', 118], ['Pacifico', 78], ['Orbitron', 70], ['Bebas Neue', 112], ['Playfair Display', 86], ['Space Grotesk', 90], ['JetBrains Mono', 80], ['Inter', 90]];
const COLORS = ['#ffffff', 'gradient', '#c4b5fd', '#f9a8d4', '#93c5fd', '#6ee7b7', '#fde68a', '#fca5a5'];

const TABS = [
  ['home', 'Home', '<path d="M3 11l9-8 9 8M5 9.5V20h5v-6h4v6h5V9.5"/>'],
  ['robo', 'Robo', '<rect x="4" y="7" width="16" height="12" rx="4"/><path d="M12 7V4M9.5 13h.01M14.5 13h.01" stroke-width="2.6"/>'],
  ['claude', 'Claude', '<path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4"/>'],
  ['music', 'Music', '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'],
  ['focus', 'Focus', '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/>'],
  ['shelf', 'Shelf', '<path d="M3 13h5l1.5 3h5l1.5-3h5M5.5 5h13L21 13v6H3v-6z"/>'],
  ['clips', 'Clipboard', '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'],
  ['tasks', 'Tasks', '<path d="M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>'],
  ['calendar', 'Calendar', '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>'],
  ['notifs', 'Alerts', '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>'],
  ['mirror', 'Mirror', '<rect x="3" y="6" width="13" height="12" rx="3"/><path d="M16 10.5l5-3v9l-5-3"/>'],
];
const SIZES = {
  home: [640, 318], robo: [640, 356], music: [640, 344], focus: [640, 322], shelf: [640, 286], clips: [640, 344],
  tasks: [640, 344], calendar: [640, 356], notifs: [640, 344], claude: [640, 356], mirror: [640, 372], settings: [640, 380],
};

const st = {
  mode: 'closed', tab: 'home', hovering: false, locked: false,
  media: { active: false }, trackKey: '', stats: { cpu: 0, ram: 0 }, sys: null, battery: null,
  settings: {}, notifs: [], unread: 0, tasks: [], events: [], clips: [], cc: [],
};

/* ============================================================
   MODES & SIZING
   ============================================================ */
function setSize(w, h, r) {
  island.style.width = w + 'px';
  island.style.height = h + 'px';
  island.style.borderRadius = `0 0 ${r}px ${r}px`;
}
let peekCfg = null;
function render() {
  const m = st.mode;
  $('#closed').classList.toggle('hidden', m !== 'closed');
  $('#peek').classList.toggle('hidden', m !== 'peek');
  $('#open').classList.toggle('hidden', m !== 'open');
  island.classList.toggle('is-open', m === 'open');
  if (m === 'closed') setSize(...pillSize());
  else if (m === 'peek') setSize(...peekCfg.size);
  else { const [w, h] = st.tab === 'home' && homeNP() ? [640, 372] : SIZES[st.tab]; setSize(w, h, 32); }
}
function setMode(m) { if (m !== 'open') closePops(); st.mode = m; render(); }

let lastRect = '';
setInterval(() => {
  const r = island.getBoundingClientRect();
  const rect = { x: Math.round(r.left - 14), y: 0, w: Math.round(r.width + 28), h: Math.round(r.bottom) };
  const k = JSON.stringify(rect);
  if (k !== lastRect) { lastRect = k; B.rect(rect); }
}, 50);

let leaveTimer = null;
B.onHover((on) => {
  st.hovering = on;
  clearTimeout(leaveTimer);
  if (on) {
    clearTimeout(peekTimer);
    if (st.mode === 'peek' && peekCfg && peekCfg.tab) openTab(peekCfg.tab);
    else if (st.mode !== 'open') openTab(robo.state !== 'idle' ? 'robo' : ccNeedsYou() ? 'claude' : (['mirror', 'settings'].includes(st.tab) ? 'home' : st.tab));
  } else leaveTimer = setTimeout(maybeCollapse, 420);
});
function maybeCollapse() {
  if (st.hovering || st.locked) return;
  stopMirror();
  setMode('closed');
  setTimeout(nextPeek, 500);
}
function lock(on) {
  st.locked = on; B.force(on);
  if (!on) { clearTimeout(leaveTimer); leaveTimer = setTimeout(maybeCollapse, 300); }
}
document.addEventListener('focusin', (e) => { if (e.target.matches('input:not([type=range]):not([type=checkbox]), select')) lock(true); });
const TEXT_INPUT = 'input:not([type=range]):not([type=checkbox]), select, textarea';
document.addEventListener('pointerover', (e) => { if (e.target.closest(TEXT_INPUT)) B.canFocus(); }, true);
document.addEventListener('mousedown', (e) => {
  const el = e.target.closest(TEXT_INPUT);
  if (!el) return;
  B.wantFocus();
  setTimeout(() => { if (document.activeElement !== el) el.focus(); }, 60);
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { document.activeElement.blur(); closePops(); lock(false); } });
B.onBlur(() => { if (document.activeElement) document.activeElement.blur(); lock(false); });

/* ============================================================
   DOCK, TABS, POPOVERS
   ============================================================ */
$('#dockTabs').innerHTML = TABS.map(([id, label, ic]) =>
  `<button class="dtab" data-tab="${id}" title="${label}"><svg viewBox="0 0 24 24">${ic}</svg><span>${label}</span>${['notifs', 'claude'].includes(id) ? '<b class="badge"></b>' : ''}</button>`).join('');
$$('.dtab').forEach((t) => t.addEventListener('click', () => openTab(t.dataset.tab)));
$$('[data-go]').forEach((c) => c.addEventListener('click', (e) => { if (!e.target.closest('.round-play')) openTab(c.dataset.go); }));
$('#moreBtn').addEventListener('click', () => openTab(st.tab === 'settings' ? 'home' : 'settings'));

function openTab(tab) {
  st.tab = tab;
  closePops();
  $$('.dtab').forEach((t) => t.classList.toggle('on', t.dataset.tab === tab));
  $$('.view').forEach((v) => v.classList.toggle('on', v.dataset.view === tab));
  if (tab === 'notifs') { st.unread = 0; updateBadge(); }
  if (tab === 'mirror') startMirror(); else stopMirror();
  if (tab === 'settings') loadSettingsUI();
  if (tab === 'music') { spRefreshNow(); renderApp(); }
  if (tab === 'calendar') renderCalendar();
  if (tab === 'claude') renderCC();
  setMode('open');
}

function closePops(except) { $$('.pop').forEach((p) => { if (p !== except) p.classList.remove('show'); }); }
function togglePop(pop) { const show = !pop.classList.contains('show'); closePops(pop); pop.classList.toggle('show', show); }
$('#bigClock').addEventListener('click', () => togglePop($('#fontPop')));
$('#plusBtn').addEventListener('click', () => togglePop($('#plusPop')));
$('#volBtn').addEventListener('click', () => { togglePop($('#volPop')); if ($('#volPop').classList.contains('show')) qsOpened(); });
document.addEventListener('click', (e) => { if (!e.target.closest('.pop, #bigClock, #plusBtn, #volBtn')) closePops(); });

$$('#plusPop button').forEach((b) => b.addEventListener('click', () => {
  const a = b.dataset.plus;
  closePops();
  if (a === 'task') { openTab('tasks'); B.wantFocus(); setTimeout(() => $('#taskInput').focus(), 80); }
  if (a === 'timer') { setFocusView('timer'); startCountdown('timer', 300); openTab('focus'); }
  if (a === 'focus') { setFocusView('focus'); startCountdown('focus', F.focusMin * 60); openTab('focus'); }
  if (a === 'event') { openTab('calendar'); B.wantFocus(); setTimeout(() => $('#evText').focus(), 80); }
  if (a === 'robo') summonRobo();
}));

/* ============================================================
   PEEKS (temporary expansions)
   ============================================================ */
const peekQueue = [];
let peekTimer = null;
function peek(cfg) {
  if (cfg.key) {
    const i = peekQueue.findIndex((p) => p.key === cfg.key);
    if (i >= 0) peekQueue.splice(i, 1);
    if (st.mode === 'peek' && peekCfg && peekCfg.key === cfg.key) { showPeek(cfg); return; }
  }
  if (cfg.key === 'hud' && st.mode === 'peek' && !st.hovering) {
    if (peekCfg && peekCfg.key !== 'hud') peekQueue.unshift(peekCfg);
    showPeek(cfg); return;
  }
  peekQueue.push(cfg);
  if (st.mode === 'closed') nextPeek();
}
function nextPeek() {
  if (st.mode !== 'closed' || !peekQueue.length || st.hovering || robo.state !== 'idle') return;
  showPeek(peekQueue.shift());
}
function showPeek(cfg) {
  peekCfg = cfg;
  const p = $('#peek');
  p.classList.toggle('hud', !!cfg.hud);
  const ic = $('.p-icon', p);
  ic.innerHTML = cfg.icon || '';
  ic.style.background = cfg.image ? `center/cover url("${cfg.image}")` : (cfg.iconBg || '#333');
  $('.p-txt', p).innerHTML = cfg.hud ? cfg.hud
    : `<div class="p-app">${esc(cfg.app || '')}</div><div class="p-title">${esc(cfg.title || '')}</div>${cfg.body ? `<div class="p-body">${esc(cfg.body)}</div>` : ''}`;
  $('.p-right', p).innerHTML = cfg.right || '';
  setMode('peek');
  clearTimeout(peekTimer);
  peekTimer = setTimeout(() => { if (st.mode === 'peek') { setMode('closed'); setTimeout(nextPeek, 500); } }, cfg.ms || 3500);
}

/* ============================================================
   SOUND
   ============================================================ */
let actx = null;
function tone(seq, vol = 0.18) {
  if (st.settings.sounds === false) return;
  actx = actx || new AudioContext();
  const now = actx.currentTime;
  for (const [f, t, d] of seq) {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0, now + t); g.gain.linearRampToValueAtTime(vol, now + t + 0.015); g.gain.exponentialRampToValueAtTime(0.001, now + t + d);
    o.connect(g).connect(actx.destination); o.start(now + t); o.stop(now + t + d + 0.05);
  }
}
const chimeWake = () => tone([[660, 0, 0.18], [990, 0.09, 0.25]], 0.12);
const chimeDone = () => tone([[784, 0, 0.3], [988, 0.15, 0.3], [1319, 0.3, 0.5]]);
const alarm = () => { for (let i = 0; i < 3; i++) tone([[880, i * 0.5, 0.3], [1320, i * 0.5 + 0.12, 0.3]], 0.22); };

/* ============================================================
   STATUS BAR, CLOCK, HOME
   ============================================================ */
function tickClock() {
  const d = new Date();
  $('#bigClock').textContent = clockText(d);
  $('#stDate').textContent = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
  $('#wifiIcon').classList.toggle('off', !navigator.onLine);
}
setInterval(tickClock, 1000); tickClock();

function applyClockStyle() {
  const s = st.settings;
  const f = FONTS.find((x) => x[0] === s.clockFont) || FONTS[0];
  const el = $('#bigClock');
  el.style.fontFamily = `"${f[0]}", var(--ui)`;
  el.style.fontSize = f[1] + 'px';
  el.style.fontWeight = ['Caveat'].includes(f[0]) ? 700 : (['Pacifico', 'Bebas Neue'].includes(f[0]) ? 400 : 600);
  el.classList.toggle('gradient', s.clockColor === 'gradient');
  el.style.color = s.clockColor === 'gradient' ? '' : s.clockColor;
  const hc = $('#hnClock'); // the small clock above the big album cover uses the same font and colour
  hc.style.fontFamily = el.style.fontFamily; hc.style.fontWeight = el.style.fontWeight;
  hc.classList.toggle('gradient', s.clockColor === 'gradient'); hc.style.color = s.clockColor === 'gradient' ? '' : s.clockColor;
  $$('#fontGrid button').forEach((b) => b.classList.toggle('on', b.dataset.font === f[0]));
  $$('#colorRow button').forEach((b) => b.classList.toggle('on', b.dataset.color === s.clockColor));
}
$('#fontGrid').innerHTML = FONTS.map(([f]) => `<button data-font="${f}" style="font-family:'${f}'">4:26</button>`).join('');
$('#colorRow').innerHTML = COLORS.map((c) => `<button data-color="${c}" style="background:${c === 'gradient' ? 'linear-gradient(135deg,var(--theme2),var(--theme))' : c}"></button>`).join('');
$$('#fontGrid button').forEach((b) => b.addEventListener('click', () => saveSetting({ clockFont: b.dataset.font })));
$$('#colorRow button').forEach((b) => b.addEventListener('click', () => saveSetting({ clockColor: b.dataset.color })));

function renderHomeCards() {
  renderHomeNP();
  const left = st.tasks.filter((t) => !t.done).length;
  $('#cTasksNum').textContent = left;
  $('#cTasksSub').textContent = left === 1 ? 'task left' : (left ? 'tasks left' : 'all done ✓');
  $('.c-tasks').classList.toggle('has', left > 0);
  const m = st.media, active = m.active && (m.title || m.artist);
  $('#cTitle').textContent = active ? m.title : 'Nothing playing';
  $('#cArtist').textContent = active ? (m.artist || appName(m.app)) : '';
  $('#cArt').style.background = active && m.art ? `center/cover url("${m.art}")` : '';
}

/* ============================================================
   MEDIA, MUSIC VIEW, LYRICS
   ============================================================ */
const PLAY = '<path d="M8 5v14l11-7z"/>', PAUSE = '<path d="M6 5h4v14H6zm8 0h4v14h-4z"/>';
function appName(id) {
  id = (id || '').toLowerCase();
  const map = { spotify: 'Spotify', chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', zune: 'Media Player', applemusic: 'Apple Music', vlc: 'VLC', brave: 'Brave', opera: 'Opera' };
  for (const k in map) if (id.includes(k)) return map[k];
  return id.split(/[!\\._]/)[0];
}
const mediaActive = () => !!(st.media.active && (st.media.title || st.media.artist));
function posNow() {
  const m = st.media;
  if (!m.active) return 0;
  let p = m.position || 0;
  if (m.playing && m.updated) p += (Date.now() - m.updated) / 1000;
  return m.duration > 0 ? Math.min(p, m.duration) : p;
}

let accentFor = '';
function extractAccent(src) {
  if (!src || accentFor === src) return;
  accentFor = src;
  const img = new Image();
  img.crossOrigin = 'anonymous';   // covers can come from Spotify's image server
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = c.height = 24;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, 24, 24);
    const d = g.getImageData(0, 0, 24, 24).data;
    let r = 0, gg = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) {
      const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
      const w = (mx - mn) / 255 + 0.04;
      r += d[i] * w; gg += d[i + 1] * w; b += d[i + 2] * w; n += w;
    }
    r /= n; gg /= n; b /= n;
    const k = Math.max(1, 200 / Math.max(r, gg, b, 1));
    root.style.setProperty('--accent', `rgb(${Math.min(255, r * k) | 0},${Math.min(255, gg * k) | 0},${Math.min(255, b * k) | 0})`);
  };
  img.src = src;
}

// Spotify sometimes gives Windows its logo instead of the album cover; the media helper drops that,
// and when Spotify is connected the island uses the real cover from Spotify instead.
let lastMediaMsg = null;
function withSpotifyArt(m) {
  if (!m || !m.active || m.art) return m;
  const it = sp.now && sp.now.item;
  return it && it.art && normT(it.name) === normT(m.title) ? { ...m, art: it.art } : m;
}
B.onMedia((m) => onMediaMsg(m));
function onMediaMsg(raw) {
  lastMediaMsg = raw;
  const m = withSpotifyArt(raw);
  st.media = m;
  const active = mediaActive();
  island.classList.toggle('has-media', active);
  island.classList.toggle('playing', active && m.playing);
  island.classList.toggle('tint', !!st.settings.tint);
  renderHomeCards();
  if (!active) {
    root.style.removeProperty('--accent'); accentFor = '';
    $('#pTitle').textContent = 'Nothing playing'; $('#pArtist').textContent = 'Play something in Spotify, YouTube…';
    $('#pArt').classList.remove('has-art'); $('#pArt').style.backgroundImage = '';
    $('.ambient').style.backgroundImage = '';
    if (st.trackKey) { st.trackKey = ''; lyr = { lines: [], plain: '', state: 'idle' }; renderLyrics(); }
    updatePill(); return;
  }
  $('#pTitle').textContent = m.title || 'Unknown';
  $('#pArtist').textContent = [m.artist, appName(m.app)].filter(Boolean).join(' · ');
  $('#pArt').classList.toggle('has-art', !!m.art);
  $('#pArt').style.backgroundImage = m.art ? `url("${m.art}")` : '';
  $('.ambient').style.backgroundImage = m.art ? `url("${m.art}")` : '';
  $('#playIcon').innerHTML = m.playing ? PAUSE : PLAY;
  if (m.art) extractAccent(m.art);
  const key = m.title + '|' + m.artist;
  if (key !== st.trackKey) {
    const first = st.trackKey === '';
    st.trackKey = key;
    loadLyrics(m);
    spRefreshNow(); setTimeout(spRefreshNow, 1500);
    if (!first && m.playing) {
      peek({ key: 'media', image: m.art, icon: m.art ? '' : '♪', iconBg: 'linear-gradient(135deg,#e11d48,#9f1239)', app: 'Now playing',
        title: m.title, body: m.artist, right: '<div class="wave" style="display:flex"><i></i><i></i><i></i><i></i><i></i></div>', size: [400, 68, 24], ms: 3800, tab: 'music' });
    }
  }
  updatePill();
}
$$('.transport button').forEach((b) => b.addEventListener('click', () => {
  B.sys(b.dataset.cmd);
  if (b.dataset.cmd === 'toggle') { st.media.playing = !st.media.playing; $('#playIcon').innerHTML = st.media.playing ? PAUSE : PLAY; }
}));
$('#scrub').addEventListener('click', (e) => {
  const m = st.media;
  if (!m.duration) return;
  const r = e.currentTarget.getBoundingClientRect();
  seekTo(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * m.duration);
});
function seekTo(sec) {
  B.sys(`seek ${sec.toFixed(2)}`);
  st.media.position = sec; st.media.updated = Date.now();
  updateMusicTick();
}

// ---- lyrics ----
let lyr = { lines: [], plain: '', state: 'idle', cur: -1 };
function parseLrc(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const tags = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!tags.length) continue;
    const words = line.replace(/\[[^\]]*\]/g, '').trim();
    for (const t of tags) out.push({ t: +t[1] * 60 + +t[2], text: words });
  }
  return out.sort((a, b) => a.t - b.t);
}
async function loadLyrics(m) {
  const key = st.trackKey;
  lyr = { lines: [], plain: '', state: 'loading', cur: -1 };
  renderLyrics();
  const res = await B.lyrics({ title: m.title, artist: m.artist, duration: m.duration || 0 }).catch(() => ({ none: true }));
  if (key !== st.trackKey) return;
  if (res.none) lyr.state = 'none';
  else if (res.instrumental && !res.synced) lyr.state = 'instrumental';
  else if (res.synced) { lyr.lines = parseLrc(res.synced); lyr.state = 'synced'; }
  else { lyr.plain = res.plain; lyr.state = 'plain'; }
  renderLyrics();
}
function renderLyrics() {
  const box = $('#lyrics');
  lyr.cur = -1;
  if (!box) return; // lyrics now live only in the closed pill
  if (lyr.state === 'synced') {
    box.innerHTML = lyr.lines.map((l, i) => `<div class="ly ${l.text ? '' : 'ly-dots'}" data-i="${i}">${l.text ? esc(l.text) : '• • •'}</div>`).join('');
    $$('.ly', box).forEach((el) => el.addEventListener('click', () => seekTo(lyr.lines[+el.dataset.i].t)));
    scrollLyric(true);
  } else if (lyr.state === 'plain') {
    box.innerHTML = lyr.plain.split(/\r?\n/).map((l) => `<div class="ly plain">${esc(l) || '&nbsp;'}</div>`).join('');
    box.scrollTop = 0;
  } else {
    const msg = { idle: 'Play a song to see its lyrics', loading: 'Finding lyrics…', none: 'No lyrics found for this track', instrumental: '♪ Instrumental' }[lyr.state];
    box.innerHTML = `<div class="ly-msg">${msg}</div>`;
    $('#lyricsSrc').textContent = lyr.state === 'loading' ? 'LRCLIB' : $('#lyricsSrc').textContent;
  }
}
function lyricIndex(pos) {
  const L = lyr.lines;
  let i = -1;
  for (let k = 0; k < L.length; k++) { if (L[k].t <= pos + 0.25) i = k; else break; }
  return i;
}
function scrollLyric(force) {
  if (lyr.state !== 'synced') return;
  const i = lyricIndex(posNow());
  if (i === lyr.cur && !force) return;
  lyr.cur = i;
  const box = $('#lyrics');
  if (!box) return;
  $$('.ly', box).forEach((el, k) => { el.classList.toggle('cur', k === i); el.classList.toggle('past', k < i); });
  const el = box.children[Math.max(0, i)];
  if (el && st.mode === 'open' && st.tab === 'music') box.scrollTop = el.offsetTop - box.clientHeight * 0.38;
}
function currentLyric() {
  if (lyr.state !== 'synced' || !st.media.playing) return '';
  const i = lyricIndex(posNow());
  return i >= 0 ? lyr.lines[i].text : '';
}
function updateMusicTick() {
  const m = st.media;
  const show = mediaActive() && m.duration > 0;
  const pos = posNow();
  $('#scrubFill').style.width = show ? (100 * pos / m.duration) + '%' : '0';
  $('#tPos').textContent = show ? fmt(pos) : '0:00';
  $('#tDur').textContent = show ? fmt(m.duration) : '0:00';
  scrollLyric();
}
setInterval(updateMusicTick, 250);

/* ============================================================
   CLOSED PILL
   ============================================================ */
let pillMode = 'idle';
function pillSize() {
  if (pillMode === 'robo') return [400, 38, 19];
  if (pillMode === 'claude') return [430, 38, 19];
  if (pillMode === 'lyric') return [460, 36, 18];
  if (pillMode === 'media') return [360, 36, 18];
  return [260, 36, 18];
}
let shownPillText = '';
function setPillText(t) {
  if (t === shownPillText) return;
  shownPillText = t;
  const el = $('#pillText');
  el.classList.add('swap');
  setTimeout(() => { el.textContent = t; el.classList.remove('swap'); }, 180);
}
function setRing(frac, green) {
  $('#pillRing').style.strokeDashoffset = 56.55 * (1 - Math.max(0, Math.min(1, frac)));
  $('.ring').classList.toggle('green', !!green);
}
function updatePill() {
  const prev = pillMode;
  const lyric = st.settings.liveLyrics !== false ? currentLyric() : '';
  const ccS = ccActive();
  if (robo.state !== 'idle') pillMode = 'robo';
  else if (ccS) pillMode = 'claude';
  else if (lyric) pillMode = 'lyric';
  else if (st.settings.mediaPill !== false && mediaActive() && st.media.playing) pillMode = 'media';
  else pillMode = 'idle';
  island.classList.toggle('robo-active', pillMode === 'robo');
  island.classList.toggle('lyric-mode', pillMode === 'lyric');
  island.classList.toggle('media-mode', pillMode === 'media');
  island.classList.toggle('robo-listen', robo.state === 'listen');
  island.classList.toggle('robo-think', robo.state === 'think');
  island.classList.toggle('cc-mode', pillMode === 'claude');
  island.classList.toggle('cc-perm', pillMode === 'claude' && ccS.state === 'permission');

  if (pillMode === 'robo') setPillText(robo.pill || '');
  else if (pillMode === 'claude') setPillText(ccS.state === 'permission' ? `${ccS.project} needs your OK · ${ccS.perm ? ccS.perm.tool : ''}` : `${ccS.tool || 'Working'}${ccS.detail ? ' ' + ccS.detail : ''}`);
  else if (pillMode === 'lyric') setPillText(lyric);
  else if (pillMode === 'media') setPillText(st.media.title || st.media.artist || appName(st.media.app));
  else setPillText('');

  // ring + time
  const C = F.cd;
  if (pillMode === 'media') {
    const m = st.media, art = m.art ? `url("${m.art}")` : '';
    const a = $('.mini-art'); if (a.dataset.src !== art) { a.dataset.src = art; a.style.backgroundImage = art; a.classList.toggle('none', !art); }
    const p = posNow();
    $('#pillTime').textContent = m.duration > 0 ? '-' + hms(Math.max(0, Math.ceil(m.duration - p))) : appName(m.app);
    $('#pillProg').style.width = m.duration > 0 ? (100 * p / m.duration).toFixed(2) + '%' : '0%';
  } else if (pillMode === 'claude') setRing(0.3);
  else if (C.kind && (C.running || C.remaining < C.total)) {
    const rem = cdRemaining();
    $('#pillTime').textContent = hms(Math.ceil(rem));
    setRing(C.total ? rem / C.total : 0, C.phase === 'break');
  } else if (F.sw.running) {
    $('#pillTime').textContent = hms(swElapsed());
    setRing((swElapsed() % 60) / 60);
  } else if (mediaActive() && st.media.duration > 0) {
    $('#pillTime').textContent = clockText();
    setRing(posNow() / st.media.duration);
  } else {
    const d = new Date();
    $('#pillTime').textContent = clockText(d);
    setRing((d.getSeconds() + d.getMilliseconds() / 1000) / 60);
  }
  if (prev !== pillMode && st.mode === 'closed') render();
}
setInterval(updatePill, 250);

/* ============================================================
   VOLUME / BRIGHTNESS / STATS / BATTERY
   ============================================================ */
const ICON_VOL = '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>';
const ICON_MUTE = '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>';
const ICON_SUN = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5"/></svg>';
function setRange(el, v) { el.value = v; el.style.setProperty('--p', v + '%'); }
function hud(kind, value, muted) {
  const v = Math.round(value);
  peek({ key: 'hud', hud: `<div class="hud-bar"><div style="width:${muted ? 0 : v}%"></div></div>`,
    icon: kind === 'vol' ? (muted || v === 0 ? ICON_MUTE : ICON_VOL) : ICON_SUN, iconBg: 'none',
    right: `<span class="hud-val">${muted ? '' : v}</span>`, size: [330, 40, 18], ms: 1500 });
}
let sliderBusy = false;
B.onSys((s) => {
  const prev = st.sys;
  st.sys = s;
  if (!sliderBusy) {
    setRange($('#vol'), Math.round(s.volume * 100));
    $('#volVal').textContent = Math.round(s.volume * 100);
    if (s.brightness >= 0) { setRange($('#bright'), s.brightness); $('#brightVal').textContent = s.brightness; }
  }
  $('#brightRow').style.display = s.brightness < 0 ? 'none' : '';
  $('#volIcon').innerHTML = (s.muted || s.volume === 0 ? ICON_MUTE : ICON_VOL).replace(/<\/?svg[^>]*>/g, '');
  if (!prev || st.mode === 'open') return;
  if (prev.volume !== s.volume || prev.muted !== s.muted) hud('vol', s.volume * 100, s.muted);
  else if (prev.brightness !== s.brightness && s.brightness >= 0) hud('bright', s.brightness);
});
for (const [id, val, cmd] of [['#vol', '#volVal', (v) => `vol ${(v / 100).toFixed(2)}`], ['#bright', '#brightVal', (v) => `bright ${v}`]]) {
  const el = $(id);
  let t = null;
  el.addEventListener('input', () => {
    sliderBusy = true;
    el.style.setProperty('--p', el.value + '%');
    $(val).textContent = el.value;
    clearTimeout(t); t = setTimeout(() => B.sys(cmd(+el.value)), id === '#bright' ? 120 : 30);
  });
  el.addEventListener('change', () => setTimeout(() => { sliderBusy = false; }, 900));
}
function nudgeVolume(delta) {
  if (!st.sys) return;
  const v = Math.max(0, Math.min(1, st.sys.volume + delta));
  st.sys.volume = v;
  setRange($('#vol'), Math.round(v * 100));
  B.sys(`vol ${v.toFixed(2)}`);
}
$('#closed').addEventListener('wheel', (e) => nudgeVolume(e.deltaY < 0 ? 0.02 : -0.02), { passive: true });
$('#volBtn').addEventListener('wheel', (e) => nudgeVolume(e.deltaY < 0 ? 0.02 : -0.02), { passive: true });
$('#volBtn').addEventListener('contextmenu', () => B.sys('mute'));

B.onStats((s) => {
  st.stats = s;
  $('#stats').innerHTML = `<span>CPU <b>${s.cpu}%</b></span><span>RAM <b>${s.ram}%</b></span>` + (st.battery ? `<span>BAT <b>${Math.round(st.battery.level * 100)}%</b></span>` : '');
});

const BATT_SVG = (pct, color) => `<svg viewBox="0 0 30 16" style="width:30px;height:16px"><rect x="1" y="1" width="25" height="14" rx="4" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="1.4"/><rect x="3" y="3" width="${21 * pct / 100}" height="10" rx="2.2" fill="${color}" stroke="none"/><rect x="27.3" y="5.5" width="1.8" height="5" rx="1" fill="rgba(255,255,255,.4)" stroke="none"/></svg>`;
if (navigator.getBattery) navigator.getBattery().then((b) => {
  st.battery = b;
  let lowWarned = false;
  const upd = () => {
    const pct = Math.round(b.level * 100);
    let extra = '';
    if (!b.charging && isFinite(b.dischargingTime) && b.dischargingTime > 0) extra = ` · ${Math.floor(b.dischargingTime / 3600)}:${pad2(Math.floor(b.dischargingTime / 60) % 60)}`;
    if (b.charging && isFinite(b.chargingTime) && b.chargingTime > 0) extra = ` · full in ${Math.ceil(b.chargingTime / 60)}m`;
    $('#battText').textContent = pct + '%' + extra;
    $('.batt-fill').style.width = pct + '%';
    $('#stBatt').classList.toggle('charging', b.charging);
    $('#stBatt').classList.toggle('low', !b.charging && pct <= 20);
    if (!b.charging && pct <= 15 && !lowWarned) {
      lowWarned = true;
      peek({ key: 'batt', icon: BATT_SVG(pct, '#f87171'), iconBg: 'none', app: 'Battery', title: 'Low battery', body: pct + '% remaining', size: [360, 62, 22], ms: 4500 });
    }
    if (b.charging) lowWarned = false;
  };
  ['levelchange', 'chargingtimechange', 'dischargingtimechange'].forEach((ev) => b.addEventListener(ev, upd));
  b.addEventListener('chargingchange', () => {
    upd();
    const pct = Math.round(b.level * 100);
    peek({ key: 'batt', icon: '', iconBg: 'none', hud: `<div class="p-title" style="color:${b.charging ? '#34d399' : '#fff'}">${b.charging ? 'Charging' : 'On battery'}</div>`,
      right: `<span style="display:flex;align-items:center;gap:8px;font:600 12px var(--mono);color:var(--fg2)">${pct}% ${BATT_SVG(pct, b.charging ? '#34d399' : '#fff')}</span>`, size: [330, 40, 18], ms: 2600 });
  });
  upd();
});

/* ============================================================
   FOCUS / TIMER / STOPWATCH
   ============================================================ */
const F = {
  view: 'focus', focusMin: 25, breakMin: 5, sessions: 0, timerSec: 300,
  cd: { kind: null, phase: 'focus', total: 1500, remaining: 1500, endAt: 0, running: false },
  sw: { start: 0, acc: 0, running: false, laps: [] },
};
const FOCUS_CHIPS = [15, 25, 45, 60], TIMER_CHIPS = [1, 3, 5, 10, 15, 30, 60];
const cdRemaining = () => F.cd.running ? Math.max(0, (F.cd.endAt - Date.now()) / 1000) : F.cd.remaining;
const swElapsed = () => (F.sw.acc + (F.sw.running ? Date.now() - F.sw.start : 0)) / 1000;

function startCountdown(kind, seconds, phase = 'focus') {
  Object.assign(F.cd, { kind, phase, total: seconds, remaining: seconds, endAt: Date.now() + seconds * 1000, running: true });
  renderFocus();
}
function toggleCountdown() {
  const C = F.cd;
  if (C.kind !== F.view) {
    if (F.view === 'focus') return startCountdown('focus', F.focusMin * 60);
    return startCountdown('timer', F.timerSec);
  }
  if (C.running) { C.remaining = cdRemaining(); C.running = false; }
  else { if (C.remaining <= 0) C.remaining = C.total; C.endAt = Date.now() + C.remaining * 1000; C.running = true; }
  renderFocus();
}
function resetCountdown() {
  const C = F.cd;
  C.running = false;
  if (F.view === 'focus') Object.assign(C, { kind: 'focus', phase: 'focus', total: F.focusMin * 60, remaining: F.focusMin * 60 });
  else C.remaining = C.total;
  if (F.view === 'focus' || F.view === 'timer') C.kind = null;
  renderFocus();
}
function countdownDone() {
  const C = F.cd;
  C.running = false;
  if (C.kind === 'focus' && C.phase === 'focus') {
    F.sessions++;
    chimeDone();
    const long = F.sessions % 4 === 0, mins = long ? 15 : F.breakMin;
    addNotification({ app: 'Focus', title: 'Focus session complete', body: `Nice work! Take a ${mins}-minute break.`, time: Date.now() });
    peek({ key: 'focus', icon: '<svg viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>', iconBg: 'linear-gradient(135deg,var(--theme),var(--theme2))',
      app: 'Focus', title: 'Session complete 🎉', body: `Break time — ${mins} minutes`, size: [380, 66, 24], ms: 6000, tab: 'focus' });
    startCountdown('focus', mins * 60, 'break');
  } else if (C.kind === 'focus') {
    chimeDone();
    peek({ key: 'focus', icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/></svg>', iconBg: 'linear-gradient(135deg,#10b981,#34d399)',
      app: 'Focus', title: "Break's over", body: 'Ready for another session?', size: [380, 66, 24], ms: 6000, tab: 'focus' });
    Object.assign(C, { kind: null, phase: 'focus', total: F.focusMin * 60, remaining: F.focusMin * 60 });
  } else {
    alarm(); setTimeout(alarm, 1700);
    addNotification({ app: 'Timer', title: 'Timer done', body: hms(C.total) + ' timer finished', time: Date.now() });
    peek({ key: 'timer', icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/></svg>', iconBg: 'linear-gradient(135deg,#f59e0b,#f97316)',
      app: 'Timer', title: "Time's up!", body: hms(C.total) + ' timer finished', size: [380, 66, 24], ms: 7000, tab: 'focus' });
    Object.assign(C, { kind: null, remaining: C.total });
  }
  renderFocus();
}
function renderChips() {
  const list = F.view === 'focus' ? FOCUS_CHIPS : TIMER_CHIPS;
  const cur = F.view === 'focus' ? F.focusMin : Math.round(F.timerSec / 60);
  $('#chips').innerHTML = list.map((m) => `<button data-min="${m}" class="${m === cur ? 'on' : ''}">${m}m</button>`).join('');
  $$('#chips button').forEach((b) => b.addEventListener('click', () => {
    const min = +b.dataset.min;
    if (F.view === 'focus') { F.focusMin = min; if (!F.cd.running) Object.assign(F.cd, { kind: null, phase: 'focus', total: min * 60, remaining: min * 60 }); }
    else { F.timerSec = min * 60; startCountdown('timer', min * 60); }
    renderChips(); renderFocus();
  }));
}
function setFocusView(k) {
  F.view = k;
  $$('#seg button').forEach((x) => x.classList.toggle('on', x.dataset.k === k));
  $('.focus-grid').dataset.k = k;
  renderChips(); renderFocus();
}
$$('#seg button').forEach((b) => b.addEventListener('click', () => setFocusView(b.dataset.k)));
$$('#adj button').forEach((b) => b.addEventListener('click', () => {
  const d = +b.dataset.adj, C = F.cd;
  if (C.kind !== F.view) {
    if (F.view === 'focus') F.focusMin = Math.max(1, F.focusMin + Math.round(d / 60));
    else F.timerSec = Math.max(10, F.timerSec + d);
    renderChips();
  } else if (C.running) { C.endAt += d * 1000; C.total = Math.max(1, C.total + d); }
  else { C.remaining = Math.max(5, C.remaining + d); C.total = Math.max(C.total, C.remaining); }
  renderFocus();
}));
$('#fStart').addEventListener('click', () => {
  if (F.view === 'stopwatch') {
    if (F.sw.running) { F.sw.acc += Date.now() - F.sw.start; F.sw.running = false; } else { F.sw.start = Date.now(); F.sw.running = true; }
    renderFocus();
  } else toggleCountdown();
});
$('#fReset').addEventListener('click', () => {
  if (F.view === 'stopwatch') {
    if (F.sw.running) F.sw.laps.unshift(swElapsed()); else { F.sw.acc = 0; F.sw.laps = []; }
    renderFocus();
  } else resetCountdown();
});
$('#cFocusBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  if (!F.cd.kind) startCountdown('focus', F.focusMin * 60); else { const v = F.view; F.view = F.cd.kind; toggleCountdown(); F.view = v; }
});

function renderFocus() {
  const C = F.cd;
  const view = F.view;
  let time, sub, frac = 1, brk = false;
  if (view === 'stopwatch') {
    const el = swElapsed();
    time = hms(el, true); sub = F.sw.running ? 'Running' : (el ? 'Paused' : 'Stopwatch'); frac = (el % 60) / 60;
    $('#fStart').textContent = F.sw.running ? 'Stop' : 'Start';
    $('#fReset').textContent = F.sw.running ? 'Lap' : 'Reset';
    $('#laps').innerHTML = F.sw.laps.map((l, i) => `<div>Lap ${F.sw.laps.length - i} · ${hms(l, true)}</div>`).join('');
    $('#fStart').classList.toggle('stop', F.sw.running);
  } else {
    const mine = C.kind === view;
    const total = mine ? C.total : (view === 'focus' ? F.focusMin * 60 : F.timerSec);
    const rem = mine ? cdRemaining() : total;
    time = hms(Math.ceil(rem)); frac = total ? rem / total : 0;
    brk = mine && C.phase === 'break';
    sub = view === 'focus' ? (brk ? 'Break' : 'Focus') : 'Timer';
    if (mine && !C.running && rem < total) sub += ' · paused';
    $('#fStart').textContent = mine && C.running ? 'Pause' : (mine && rem < total ? 'Resume' : 'Start');
    $('#fStart').classList.toggle('stop', mine && C.running);
    $('#fReset').textContent = 'Reset';
    if (mine && C.running && rem <= 0) return countdownDone();
  }
  $('#dialTime').textContent = time;
  $('#dialSub').textContent = sub;
  $('#dialFg').style.strokeDashoffset = 552.9 * (1 - frac);
  $('.dial').classList.toggle('brk', brk);
  $('#sessions').innerHTML = 'Sessions ' + Array.from({ length: 4 }, (_, i) => `<i class="${i < F.sessions % 4 || (F.sessions && F.sessions % 4 === 0) ? 'done' : ''}"></i>`).join('') + (F.sessions ? ` <span>${F.sessions} today</span>` : '');

  // home card always reflects the countdown
  const active = !!C.kind;
  const rem = active ? cdRemaining() : F.focusMin * 60;
  $('#cFocusTime').textContent = hms(Math.ceil(rem));
  $('#cFocusSub').textContent = !active ? 'Focus, ready' : `${C.kind === 'timer' ? 'Timer' : (C.phase === 'break' ? 'Break' : 'Focus')}, ${C.running ? 'running' : 'paused'}`;
  $('#cFocusBtn').innerHTML = `<svg viewBox="0 0 24 24" class="fill">${active && C.running ? PAUSE : PLAY}</svg>`;
  if (C.running && cdRemaining() <= 0) countdownDone();
}
setInterval(() => { if (F.cd.running || F.sw.running) renderFocus(); }, 100);
const inFocus = () => F.cd.kind === 'focus' && F.cd.running && F.cd.phase === 'focus';

/* ============================================================
   TASKS
   ============================================================ */
function saveTasks() { B.storeSet('tasks', st.tasks); renderTasks(); renderHomeCards(); }
function renderTasks() {
  const list = $('#taskList');
  if (!st.tasks.length) { list.innerHTML = '<div class="empty"><b>No tasks yet</b>Add one above, or say “Hey Robo, add a task…”</div>'; return; }
  const sorted = [...st.tasks].sort((a, b) => a.done - b.done || b.created - a.created);
  list.innerHTML = sorted.map((t) => `<div class="row task ${t.done ? 'done' : ''}" data-id="${t.id}">
    <span class="check"><svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg></span>
    <div class="r-main"><div class="r-title">${esc(t.text)}</div></div>
    <button class="r-x" title="Delete"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>`).join('');
  $$('.task', list).forEach((row) => {
    const t = st.tasks.find((x) => x.id === row.dataset.id);
    $('.check', row).addEventListener('click', () => { t.done = !t.done; if (t.done) tone([[1046, 0, .12], [1568, .07, .2]], .1); saveTasks(); });
    $('.r-x', row).addEventListener('click', () => { st.tasks = st.tasks.filter((x) => x !== t); saveTasks(); });
  });
}
function addTask(text) { st.tasks.push({ id: uid(), text, done: false, created: Date.now() }); saveTasks(); }
$('#taskForm').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#taskInput').value.trim(); if (v) { addTask(v); $('#taskInput').value = ''; } });
$('#taskClear').addEventListener('click', () => { st.tasks = st.tasks.filter((t) => !t.done); saveTasks(); });

/* ============================================================
   CLIPBOARD
   ============================================================ */
function ago(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  return Math.floor(s / 86400) + 'd';
}
function renderClips() {
  const q = $('#clipSearch').value.trim().toLowerCase();
  const items = st.clips.filter((c) => !q || c.text.toLowerCase().includes(q));
  $('#clipList').innerHTML = items.length ? items.map((c, i) => `<div class="row clip" data-i="${st.clips.indexOf(c)}">
      <div class="r-main"><div class="r-sub">${esc(c.text.slice(0, 400))}</div></div><span class="r-meta">${ago(c.time)}</span></div>`).join('')
    : '<div class="empty"><b>Clipboard history</b>Anything you copy shows up here. Click an item to copy it again.</div>';
  $$('.clip').forEach((row) => row.addEventListener('click', () => {
    B.clipCopy(st.clips[+row.dataset.i].text);
    row.classList.add('copied'); $('.r-meta', row).textContent = 'Copied ✓';
    setTimeout(() => renderClips(), 1200);
  }));
}
B.onClips((c) => { st.clips = c; if (st.tab === 'clips') renderClips(); });
$('#clipSearch').addEventListener('input', renderClips);
$('#clipClear').addEventListener('click', () => { st.clips = []; B.storeSet('clips', []); renderClips(); });

/* ============================================================
   CALENDAR + REMINDERS
   ============================================================ */
let calMonth = new Date(); calMonth.setDate(1);
let calSel = ymd(new Date());
function renderCalendar() {
  const y = calMonth.getFullYear(), mo = calMonth.getMonth();
  $('#mTitle').textContent = calMonth.toLocaleDateString([], { month: 'long', year: 'numeric' });
  const first = new Date(y, mo, 1), start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  const today = ymd(new Date());
  const withEvents = new Set(st.events.map((e) => e.date));
  let html = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<div class="dn">${d}</div>`).join('');
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const k = ymd(d);
    html += `<div class="md ${d.getMonth() !== mo ? 'other' : ''} ${k === today ? 'today' : ''} ${k === calSel ? 'sel' : ''} ${withEvents.has(k) ? 'has' : ''}" data-d="${k}">${d.getDate()}</div>`;
  }
  $('#mDays').innerHTML = html;
  $$('.md').forEach((el) => el.addEventListener('click', () => { calSel = el.dataset.d; renderCalendar(); }));
  const sel = new Date(calSel + 'T00:00');
  $('#dTitle').textContent = calSel === today ? 'Today' : sel.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  const evs = st.events.filter((e) => e.date === calSel).sort((a, b) => a.time.localeCompare(b.time));
  $('#evList').innerHTML = evs.length ? evs.map((e) => `<div class="row" data-id="${e.id}"><span class="ev-time">${e.time}</span>
      <div class="r-main"><div class="r-title">${esc(e.title)}</div></div><button class="r-x"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>`).join('')
    : '<div class="empty">Nothing planned</div>';
  $$('#evList .row').forEach((row) => $('.r-x', row).addEventListener('click', () => {
    st.events = st.events.filter((e) => e.id !== row.dataset.id); B.storeSet('events', st.events); renderCalendar();
  }));
}
$('#mPrev').addEventListener('click', () => { calMonth.setMonth(calMonth.getMonth() - 1); renderCalendar(); });
$('#mNext').addEventListener('click', () => { calMonth.setMonth(calMonth.getMonth() + 1); renderCalendar(); });
$('#evForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const title = $('#evText').value.trim();
  if (!title) return;
  st.events.push({ id: uid(), date: calSel, time: $('#evTime').value || '09:00', title, notified: false });
  B.storeSet('events', st.events);
  $('#evText').value = '';
  renderCalendar();
});
setInterval(() => {
  const now = Date.now();
  let changed = false;
  for (const e of st.events) {
    if (e.notified) continue;
    const at = new Date(`${e.date}T${e.time}`).getTime();
    if (at <= now) {
      e.notified = true; changed = true;
      if (now - at < 10 * 60000) {
        tone([[880, 0, .25], [1175, .15, .35]]);
        addNotification({ app: 'Calendar', title: e.title, body: 'Now · ' + e.time, time: now });
        peek({ key: 'cal' + e.id, icon: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
          iconBg: 'linear-gradient(135deg,#ef4444,#f97316)', app: 'Calendar · ' + e.time, title: e.title, body: 'Starting now', size: [380, 66, 24], ms: 7000, tab: 'calendar' });
      }
    }
  }
  if (changed) B.storeSet('events', st.events);
}, 15000);

/* ============================================================
   NOTIFICATIONS
   ============================================================ */
const NCOL = ['#3b82f6', '#10b981', '#f59e0b', '#f43f5e', '#a855f7', '#06b6d4', '#eab308', '#ef4444'];
const colorFor = (s) => NCOL[[...(s || '?')].reduce((a, c) => a + c.charCodeAt(0), 0) % NCOL.length];
function nIcon(n) {
  return n.image ? `<div class="n-ic" style="background-image:url('${n.image}')"></div>`
    : `<div class="n-ic" style="background:${colorFor(n.app)}">${esc((n.app || '?')[0].toUpperCase())}</div>`;
}
function renderNotifs() {
  $('#nList').innerHTML = st.notifs.length ? st.notifs.map((n) => `<div class="row">${nIcon(n)}
      <div class="r-main"><div class="r-sub" style="font-size:10.5px;color:var(--fg3)">${esc(n.app)}</div><div class="r-title">${esc(n.title)}</div><div class="r-sub">${esc(n.body)}</div></div>
      <span class="r-meta">${ago(n.time)}</span></div>`).join('')
    : '<div class="empty"><b>All caught up</b>Windows notifications show up here.<br>Turn them on in Windows Settings → System → Notifications.</div>';
}
function updateBadge() { $('.dtab[data-tab=notifs] .badge').classList.toggle('show', st.unread > 0); }
function addNotification(n) {
  st.notifs.unshift(n); st.notifs = st.notifs.slice(0, 80);
  if (!(st.mode === 'open' && st.tab === 'notifs')) st.unread++;
  updateBadge(); renderNotifs();
}
B.onNotification((n) => {
  addNotification(n);
  if (st.settings.dnd || (st.settings.focusDnd && inFocus())) return;
  peek({ image: n.image, icon: n.image ? '' : esc((n.app || '?')[0].toUpperCase()), iconBg: colorFor(n.app),
    app: n.app, title: n.title, body: n.body, size: [420, 74, 26], ms: 5500, tab: 'notifs' });
});
$('#nClear').addEventListener('click', () => { st.notifs = []; renderNotifs(); });
$('#dndToggle').addEventListener('change', (e) => saveSetting({ dnd: e.target.checked }));
setInterval(() => { if (st.mode === 'open' && st.tab === 'notifs') renderNotifs(); }, 30000);

/* ============================================================
   SHELF
   ============================================================ */
async function renderShelf(files) {
  files = files || await B.shelfGet();
  $('#shelf').classList.toggle('has-files', files.length > 0);
  $('#shelfGrid').innerHTML = files.map((f) => `<div class="file" draggable="true" data-path="${esc(f.path)}" title="${esc(f.path)}">
      <button class="x" title="Remove">✕</button><img src="${f.icon}"><span>${esc(f.name)}</span></div>`).join('');
  $$('.file').forEach((el) => {
    const p = el.dataset.path;
    el.addEventListener('dragstart', (e) => { e.preventDefault(); B.shelfDrag(p); });
    el.addEventListener('dblclick', () => B.shelfOpen(p));
    el.addEventListener('contextmenu', () => B.shelfReveal(p));
    $('.x', el).addEventListener('click', async (e) => { e.stopPropagation(); renderShelf(await B.shelfRemove(p)); });
  });
}
let dragDepth = 0;
document.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer.types.includes('Files')) return;
  dragDepth++;
  if (st.tab !== 'shelf' || st.mode !== 'open') openTab('shelf');
  $('#shelf').classList.add('drag');
  st.locked = true;
});
document.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#shelf').classList.remove('drag'); st.locked = false; } });
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', async (e) => {
  e.preventDefault(); dragDepth = 0; st.locked = false;
  $('#shelf').classList.remove('drag');
  const paths = [...e.dataTransfer.files].map((f) => B.filePath(f)).filter(Boolean);
  if (paths.length) renderShelf(await B.shelfAdd(paths));
});

/* ============================================================
   MIRROR
   ============================================================ */
let camStream = null;
async function startMirror() {
  if (camStream) return;
  $('#mirrorMsg').style.display = ''; $('#mirrorMsg').textContent = 'Starting camera…';
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { width: 960, height: 540 }, audio: false });
    if (st.tab !== 'mirror' || st.mode !== 'open') return stopMirror();
    $('#mirrorVideo').srcObject = camStream; $('#mirrorMsg').style.display = 'none';
  } catch { $('#mirrorMsg').textContent = 'No camera available'; }
}
function stopMirror() {
  if (!camStream) return;
  camStream.getTracks().forEach((t) => t.stop()); camStream = null; $('#mirrorVideo').srcObject = null;
}

/* ============================================================
   ROBO — voice + chat assistant
   ============================================================ */
const robo = { state: 'idle', pill: '', history: [], busy: false, voiceTurn: false, bubble: null, text: '', idleTimer: null };
const roboName = () => st.settings.roboName || 'Robo';

function setRobo(state, pill) {
  robo.state = state;
  if (pill !== undefined) robo.pill = pill;
  const r = $('#robot');
  r.className = 'robot ' + (state === 'idle' ? '' : state);
  const label = { idle: st.settings.wakeWord !== false ? `Say “Hey ${roboName()}”` : 'Type or tap the mic', listen: 'Listening…', think: 'Thinking…', speak: 'Speaking…', happy: 'Done!', sad: 'Hmm…' }[state] || '';
  $('#roboState').textContent = label;
  $('#micBtn').classList.toggle('live', state === 'listen');
  clearTimeout(robo.idleTimer);
  if (state === 'happy' || state === 'sad') robo.idleTimer = setTimeout(() => setRobo('idle', ''), 1800);
  updatePill();
  if (state === 'idle') setTimeout(nextPeek, 300);
}
setInterval(() => { // eyes wander when idle
  if (robo.state !== 'idle') { $('.robot .eyes').style.transform = ''; return; }
  const x = (Math.random() - 0.5) * 10, y = (Math.random() - 0.5) * 5;
  $('.robot .eyes').style.transform = `translate(${x}px, ${y}px)`;
}, 2600);

function summonRobo() {
  openTab('robo'); lock(true); B.wantFocus();
  setTimeout(() => $('#chatText').focus(), 120);
}
B.onSummon(() => { if (st.mode === 'open' && st.tab === 'robo') startListening(); else summonRobo(); });

function startListening() {
  if (robo.busy) { B.aiStop(); stopSpeaking(); }
  B.voice('listen');
}
$('#micBtn').addEventListener('click', () => { robo.state === 'listen' ? (B.voice('cancel'), setRobo('idle', '')) : startListening(); });

B.onVoice((v) => {
  if (v.type === 'wake') {
    stopSpeaking();
    if (st.mode === 'peek') { clearTimeout(peekTimer); setMode('closed'); }
    chimeWake();
    robo.voiceTurn = true;
    $('#roboHeard').textContent = '';
    setRobo('listen', 'Listening…');
  } else if (v.type === 'partial') {
    $('#roboHeard').textContent = v.text;
    robo.pill = v.text;
  } else if (v.type === 'command') {
    $('#roboHeard').textContent = '“' + v.text + '”';
    handleCommand(v.text, true);
  } else if (v.type === 'timeout') {
    if (robo.state === 'listen') setRobo('idle', '');
  } else if (v.type === 'error') {
    $('#roboHeard').textContent = 'Microphone unavailable: ' + v.message;
  }
});

function chatHello() {
  $('#chatLog').innerHTML = `<div class="chat-hello"><b>Hi, I'm ${esc(roboName())} 👋</b><br>Say “Hey ${esc(roboName())}” or type below.
    <div class="sugs"><button>What time is it?</button><button>Set a timer for 10 minutes</button><button>What's playing?</button><button>Open YouTube</button><button>Tell me a joke</button></div></div>`;
  $$('.chat-hello .sugs button').forEach((b) => b.addEventListener('click', () => handleCommand(b.textContent, false)));
}
function md(s) {
  let h = esc(s);
  h = h.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, _l, code) => `<pre><code>${code}</code></pre>`);
  h = h.replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/^#{1,4} (.*)$/gm, '<b>$1</b>');
  return h;
}
function addMsg(cls, html) {
  const hello = $('.chat-hello'); if (hello) hello.remove();
  const el = document.createElement('div');
  el.className = 'msg ' + cls; el.innerHTML = html;
  $('#chatLog').appendChild(el);
  $('#chatLog').scrollTop = 1e9;
  return el;
}

// ---- speech out ----
let voices = [];
function loadVoices() {
  voices = speechSynthesis.getVoices();
  const sel = $('#sVoice');
  sel.innerHTML = '<option value="">Default</option>' + voices.map((v) => `<option>${esc(v.name)}</option>`).join('');
  sel.value = st.settings.voice || '';
}
speechSynthesis.onvoiceschanged = loadVoices;
function speak(text) {
  const clean = text.replace(/```[\s\S]*?```/g, ' code snippet ').replace(/[*_#`>]/g, '').replace(/https?:\/\/\S+/g, 'a link').slice(0, 600);
  if (!clean.trim()) return Promise.resolve();
  return new Promise((res) => {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(clean);
    const v = voices.find((x) => x.name === st.settings.voice);
    if (v) u.voice = v;
    u.rate = 1.04; u.pitch = 1.08;
    u.onend = u.onerror = () => { setTimeout(() => B.voice('resume'), 350); res(); };
    B.voice('pause');
    speechSynthesis.speak(u);
  });
}
function stopSpeaking() { if (speechSynthesis.speaking) speechSynthesis.cancel(); }

async function respond(text, voice) {
  if (robo.bubble) { robo.bubble.classList.remove('typing'); robo.bubble.innerHTML = md(text); } else addMsg('bot', md(text));
  robo.bubble = null;
  robo.history.push({ role: 'assistant', content: text });
  robo.busy = false;
  if (voice && st.settings.speak !== false) {
    setRobo('speak', text);
    await speak(text);
  }
  if (robo.state !== 'listen') setRobo('happy', '');
}

async function handleCommand(raw, voice) {
  const text = raw.trim();
  if (!text) return;
  robo.voiceTurn = voice;
  addMsg('user', esc(text));
  robo.history.push({ role: 'user', content: text });
  robo.bubble = addMsg('bot typing', '');
  robo.busy = true;
  setRobo('think', 'Thinking…');
  const local = await localIntent(text);
  if (local) return respond(local, voice);
  const provider = await B.aiAvailable();
  if (!provider) {
    return respond(`I can handle timers, music, volume, apps, tasks and more right now. To answer questions like that, give me a brain: add a Claude API key or an Ollama model in Settings.`, voice);
  }
  robo.text = '';
  B.aiSend(robo.history.filter((m) => m.role === 'user' || m.role === 'assistant').slice(-20));
}
B.onAiDelta((t) => {
  robo.text += t;
  if (robo.bubble) { robo.bubble.classList.remove('typing'); robo.bubble.innerHTML = md(robo.text); }
  robo.pill = robo.text.split(/(?<=[.!?])\s/).pop().slice(-80);
  $('#chatLog').scrollTop = 1e9;
});
B.onAiDone((full) => {
  const text = full || robo.text;
  if (!text) { // stopped before any reply: drop the unanswered user turn
    if (robo.bubble) robo.bubble.remove();
    robo.bubble = null; robo.busy = false; robo.history.pop(); setRobo('idle', ''); return;
  }
  respond(text, robo.voiceTurn);
});
B.onAiError((msg) => {
  if (robo.bubble) { robo.bubble.classList.remove('typing'); robo.bubble.classList.add('err'); robo.bubble.textContent = msg === 'NO_AI' ? 'No AI model is set up yet.' : msg; }
  robo.bubble = null; robo.busy = false;
  robo.history.pop();
  setRobo('sad', '');
});
$('#chatForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (robo.busy) { B.aiStop(); return; }
  const v = $('#chatText').value; $('#chatText').value = '';
  handleCommand(v, false);
});
$('#chatClear').addEventListener('click', () => { B.aiStop(); stopSpeaking(); robo.history = []; robo.busy = false; chatHello(); setRobo('idle', ''); });

// ---- built-in skills (work without any AI) ----
const NUMW = { zero: 0, one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
function wordsToNums(s) {
  return s.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-](one|two|three|four|five|six|seven|eight|nine)\b/g, (_, a, b) => NUMW[a] + NUMW[b])
    .replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)\b/g, (w) => NUMW[w])
    .replace(/\b(a|an)\s+(hour|minute|second)/g, '1 $2');
}
function parseDuration(s) {
  s = wordsToNums(s.toLowerCase()).replace(/half an? hour|half hour/, '30 minutes').replace(/(\d+) and a half (hours?)/, (_, n) => `${n} hours 30 minutes`);
  let sec = 0, hit = false;
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h\b|minutes?|mins?|m\b|seconds?|secs?|s\b)/g)) {
    hit = true;
    const n = parseFloat(m[1]), u = m[2][0];
    sec += u === 'h' ? n * 3600 : u === 'm' ? n * 60 : n;
  }
  if (!hit) { const n = s.match(/(\d+(?:\.\d+)?)/); if (n) sec = parseFloat(n[1]) * 60; }
  return Math.round(sec);
}
const JOKES = [
  'Why do programmers prefer dark mode? Because light attracts bugs.',
  'I told my computer I needed a break, and it said: no problem, I\'ll go to sleep.',
  'Why did the robot go on vacation? It needed to recharge its batteries.',
  'There are 10 kinds of people: those who understand binary and those who don\'t.',
  'Why was the computer cold? It left its Windows open.',
  'I would tell you a UDP joke, but you might not get it.',
];
const durText = (sec) => { const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60; return [h && `${h} hour${h > 1 ? 's' : ''}`, m && `${m} minute${m > 1 ? 's' : ''}`, s && `${s} second${s > 1 ? 's' : ''}`].filter(Boolean).join(' '); };

async function localIntent(raw) {
  const t = wordsToNums(raw.toLowerCase().replace(/[.,!?]+$/g, '').replace(/^(please|can you|could you|would you)\s+/, '').trim());
  const m = st.media, playing = mediaActive() && m.playing;
  let x;
  if (/^(hi|hello|hey|yo|sup|good (morning|afternoon|evening))\b.{0,10}$/.test(t)) return `Hey! What can I do for you?`;
  if (/^(thanks|thank you|cheers|nice|great|awesome|cool)\b/.test(t)) return 'Anytime! 😊';
  if (/^(never ?mind|cancel|forget it|nothing|stop)$/.test(t)) { stopSpeaking(); return 'Okay.'; }
  if (/who are you|what('s| is) your name|what can you do|help$/.test(t))
    return `I'm ${roboName()}, your island assistant. I can set timers, control music and volume, show lyrics, open apps and websites, add tasks, read your schedule, and chat.`;
  if (/what('s| is) the time|what time is it|^(the )?time$|tell me the time|current time/.test(t)) return `It's ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`;
  if (/what('s| is) (the |today'?s )?(date|day)|what day is (it|today)/.test(t)) return `It's ${new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}.`;
  if (/\b(tell me a |another )?joke\b/.test(t)) return JOKES[Math.floor(Math.random() * JOKES.length)];

  // music
  if ((x = t.match(/^(?:play|search|put on) (.+?) on youtube$/))) { B.openUrl('https://www.youtube.com/results?search_query=' + encodeURIComponent(x[1])); return `Searching YouTube for ${x[1]}.`; }
  if (/^(play|resume|continue)( the)?( music| song| it)?$/.test(t)) { if (!playing) B.sys('toggle'); return mediaActive() ? 'Playing.' : 'Nothing to play yet. Open Spotify or YouTube first.'; }
  if (/^(pause|stop)( the)?( music| song| it| playback)?$/.test(t)) { if (playing) B.sys('toggle'); return 'Paused.'; }
  if (/\b(next|skip)( song| track| this)?\b/.test(t) && t.length < 25) { B.sys('next'); return 'Skipping.'; }
  if (/\b(previous|last|go back)( song| track)?\b/.test(t) && t.length < 25) { B.sys('prev'); return 'Going back.'; }
  if (/what('s| is) (this song|playing|this)|what song|who sings|now playing/.test(t))
    return mediaActive() ? `That's ${m.title}${m.artist ? ' by ' + m.artist : ''}.` : 'Nothing is playing right now.';
  if (/lyrics/.test(t)) return lyr.state === 'synced' ? 'The lyrics are showing in the island pill while the song plays.' : 'I couldn\'t find synced lyrics for this track.';

  // volume / brightness
  if ((x = t.match(/(?:set )?(?:the )?volume (?:to |at )?(\d+)/))) { B.sys(`vol ${Math.min(100, +x[1]) / 100}`); return `Volume ${Math.min(100, +x[1])}.`; }
  if (/(volume up|louder|turn (it )?up)/.test(t)) { nudgeVolume(0.1); return 'Louder.'; }
  if (/(volume down|quieter|softer|turn (it )?down)/.test(t)) { nudgeVolume(-0.1); return 'Quieter.'; }
  if (/^(un)?mute\b/.test(t)) { B.sys('mute'); return t.startsWith('un') ? 'Unmuted.' : 'Muted.'; }
  if ((x = t.match(/brightness (?:to |at )?(\d+)/))) { B.sys(`bright ${Math.min(100, +x[1])}`); return `Brightness ${Math.min(100, +x[1])}.`; }
  if (/brightness up|brighter/.test(t) && st.sys) { B.sys(`bright ${Math.min(100, st.sys.brightness + 15)}`); return 'Brighter.'; }
  if (/brightness down|dimmer|darker/.test(t) && st.sys) { B.sys(`bright ${Math.max(0, st.sys.brightness - 15)}`); return 'Dimmer.'; }

  // timers & focus
  if (/(stop|cancel|end) (the )?(timer|focus|countdown)/.test(t)) { Object.assign(F.cd, { kind: null, running: false }); renderFocus(); return 'Timer cancelled.'; }
  if (/(start|begin) (a )?(focus|pomodoro)|focus mode/.test(t)) {
    const d = parseDuration(t); const sec = d >= 60 ? d : F.focusMin * 60;
    setFocusView('focus'); startCountdown('focus', sec); return `Focus started for ${durText(sec)}. I'll keep things quiet.`;
  }
  if ((x = t.match(/(?:set |start )?(?:a |an )?(?:timer|countdown|alarm)(?: for)? (.+)|^(?:remind me in|wake me in) (.+)/)) || /\d+\s*(minutes?|seconds?|hours?) timer/.test(t)) {
    const sec = parseDuration(x ? (x[1] || x[2]) : t);
    if (sec > 0) { F.timerSec = sec; setFocusView('timer'); startCountdown('timer', sec); return `Timer set for ${durText(sec)}.`; }
  }
  if (/how (much|long) (time )?(is )?left|time left/.test(t) && F.cd.kind) return `${durText(Math.ceil(cdRemaining()))} left.`;

  // tasks & calendar
  if ((x = t.match(/^(?:add|create|new) (?:a )?(?:task|to-?do|reminder)(?: to)?:? (.+)|^remind me to (.+)/))) { const task = (x[1] || x[2]).replace(/^to /, ''); addTask(task[0].toUpperCase() + task.slice(1)); return `Added “${task}” to your tasks.`; }
  if (/(what are|read|list) (my )?(tasks|to-?dos)|my tasks/.test(t)) {
    const left = st.tasks.filter((k) => !k.done);
    return left.length ? `You have ${left.length} task${left.length > 1 ? 's' : ''}: ${left.slice(0, 5).map((k) => k.text).join(', ')}.` : 'Your task list is clear!';
  }
  if (/(calendar|schedule|events?|agenda)( today)?/.test(t) && /what|my|today|read/.test(t)) {
    const evs = st.events.filter((e) => e.date === ymd(new Date())).sort((a, b) => a.time.localeCompare(b.time));
    return evs.length ? `Today you have ${evs.map((e) => `${e.title} at ${e.time}`).join(', ')}.` : 'Nothing on your calendar today.';
  }

  // system
  if (/battery/.test(t) && st.battery) return `Battery is at ${Math.round(st.battery.level * 100)}%${st.battery.charging ? ' and charging' : ''}.`;
  if (/\b(cpu|processor|ram|memory|system)\b/.test(t)) return `CPU is at ${st.stats.cpu}% and memory at ${st.stats.ram}%.`;
  if (/(turn on|enable|start) (do not disturb|dnd)/.test(t)) { saveSetting({ dnd: true }); $('#dndToggle').checked = true; return 'Do Not Disturb is on.'; }
  if (/(turn off|disable|stop) (do not disturb|dnd)/.test(t)) { saveSetting({ dnd: false }); $('#dndToggle').checked = false; return 'Do Not Disturb is off.'; }

  // open / search
  if ((x = t.match(/^(?:search|google|look up)(?: for)? (.+)/))) { B.openUrl('https://www.google.com/search?q=' + encodeURIComponent(x[1])); return `Searching for ${x[1]}.`; }
  if ((x = t.match(/^(?:open|launch|start|go to)(?: up)? (.+)/))) {
    const target = x[1].replace(/\s+(app|application|website|please)$/, '');
    const tabs = { lyrics: 'music', music: 'music', timer: 'focus', focus: 'focus', tasks: 'tasks', calendar: 'calendar', clipboard: 'clips', shelf: 'shelf', mirror: 'mirror', camera: 'mirror', notifications: 'notifs' };
    if (tabs[target]) { openTab(tabs[target]); return `Here's ${target}.`; }
    B.open(target); return `Opening ${target}.`;
  }
  return null;
}

/* ============================================================
   SETTINGS
   ============================================================ */
function applyTheme() {
  const s = st.settings;
  const [a, b] = THEMES[s.theme] || THEMES.violet;
  root.style.setProperty('--theme', a);
  root.style.setProperty('--theme2', b);
  root.style.setProperty('--alpha', s.opacity ?? 0.72);
  island.classList.toggle('tint', !!s.tint);
  applyClockStyle();
}
$('#themeSwatches').innerHTML = Object.entries(THEMES).map(([k, [a, b, tex]]) => `<button data-theme="${k}" title="${k}" style="background:${tex ? `url(${tex}) center/cover` : `linear-gradient(135deg,${a},${b})`}"></button>`).join('');
$$('#themeSwatches button').forEach((b) => b.addEventListener('click', () => { saveSetting({ theme: b.dataset.theme }); markSwatch(); }));
const markSwatch = () => $$('#themeSwatches button').forEach((b) => b.classList.toggle('on', b.dataset.theme === st.settings.theme));

async function loadSettingsUI() {
  const s = st.settings = await B.settingsGet();
  markSwatch();
  setRange($('#sOpacity'), Math.round(s.opacity * 100));
  $('#sTint').checked = s.tint; $('#sLyrics').checked = s.liveLyrics; $('#sMediaPill').checked = s.mediaPill !== false; $('#sNotif').checked = s.notifications;
  $('#sFocusDnd').checked = s.focusDnd; $('#sCC').checked = s.claudeCode !== false; $('#sHideMode').value = s.hideMode || 'any'; $('#sSounds').checked = s.sounds; $('#sStartup').checked = await B.startupGet();
  $('#sName').value = s.roboName; $('#sWake').checked = s.wakeWord; $('#sSpeak').checked = s.speak;
  loadVoices();
  $('#sProvider').value = s.provider; $('#sKey').value = s.apiKey;
  const models = await B.ollamaModels();
  $('#sOllama').innerHTML = '<option value="">(first installed)</option>' + models.map((m) => `<option>${esc(m)}</option>`).join('');
  $('#sOllama').value = s.ollamaModel || '';
}
async function saveSetting(patch) {
  Object.assign(st.settings, patch);
  applyTheme();
  const fresh = await B.settingsSet(patch);
  st.settings = { ...st.settings, ...fresh };
  if ('roboName' in patch || 'wakeWord' in patch) { setRobo(robo.state); if (!robo.history.length) chatHello(); $('#chatText').placeholder = `Message ${roboName()}…`; }
}
$('#sOpacity').addEventListener('input', (e) => { e.target.style.setProperty('--p', e.target.value + '%'); saveSetting({ opacity: e.target.value / 100 }); });
const bindToggle = (id, key) => $(id).addEventListener('change', (e) => saveSetting({ [key]: e.target.checked }));
bindToggle('#sTint', 'tint'); bindToggle('#sLyrics', 'liveLyrics'); bindToggle('#sMediaPill', 'mediaPill'); bindToggle('#sNotif', 'notifications'); bindToggle('#sFocusDnd', 'focusDnd'); bindToggle('#sCC', 'claudeCode');
$('#sHideMode').addEventListener('change', (e) => saveSetting({ hideMode: e.target.value }));
bindToggle('#sSounds', 'sounds'); bindToggle('#sWake', 'wakeWord'); bindToggle('#sSpeak', 'speak');
$('#sStartup').addEventListener('change', (e) => B.settingsSet({ startup: e.target.checked }));
$('#sName').addEventListener('change', (e) => { const n = e.target.value.trim(); if (n) saveSetting({ roboName: n }); });
$('#sVoice').addEventListener('change', (e) => { saveSetting({ voice: e.target.value }); speak(`Hi, I'm ${roboName()}.`); });
$('#sProvider').addEventListener('change', (e) => saveSetting({ provider: e.target.value }));
$('#sOllama').addEventListener('change', (e) => saveSetting({ ollamaModel: e.target.value }));
$('#sKey').addEventListener('change', (e) => saveSetting({ apiKey: e.target.value.trim() }));
B.onSettingsChanged((p) => { Object.assign(st.settings, p); if ('dnd' in p) $('#dndToggle').checked = p.dnd; if ('hideMode' in p) $('#sHideMode').value = p.hideMode; if ('wakeWord' in p) setRobo(robo.state); });

/* ============================================================
   BOOT
   ============================================================ */
(async () => {
  st.settings = await B.settingsGet();
  st.tasks = (await B.storeGet('tasks')) || [];
  st.events = (await B.storeGet('events')) || [];
  st.clips = (await B.storeGet('clips')) || [];
  applyTheme();
  $('#dndToggle').checked = !!st.settings.dnd;
  $('#chatText').placeholder = `Message ${roboName()}…`;
  $('.focus-grid').dataset.k = 'focus';
  chatHello(); renderTasks(); renderClips(); renderNotifs(); renderShelf(); renderHomeCards(); renderChips(); renderFocus(); renderLyrics();
  setRobo('idle', '');
  openTab('home');
  setMode('closed');
})();


/* ============================================================
   CLAUDE CODE (live status, permission prompts, replies)
   ============================================================ */
const SPARK_SVG = '<svg viewBox="0 0 24 24" class="cc-spark-svg"><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4"/></svg>';
const ccNeedsYou = () => st.settings.claudeCode !== false && st.cc.some((s) => s.state === 'permission');
function ccActive() {
  if (st.settings.claudeCode === false) return null;
  return st.cc.find((s) => s.state === 'permission') || st.cc.find((s) => s.state === 'working') || null;
}
const ccAgo = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'now' : m < 60 ? m + 'm' : Math.round(m / 60) + 'h'; };
const CC_LABEL = { working: 'Working', permission: 'Needs you', done: 'Finished', error: 'Error', idle: 'Idle' };

function renderCC() {
  const list = $('#ccList');
  const attention = st.cc.filter((s) => s.state === 'permission' || (s.state === 'done' && s.canReply && !s.seen)).length;
  $('.dtab[data-tab=claude] .badge').classList.toggle('show', attention > 0);
  $('#ccHint').textContent = st.cc.length ? `${st.cc.length} session${st.cc.length > 1 ? 's' : ''}` : '';
  if (st.tab !== 'claude' && list.childElementCount) return;
  if (!st.cc.length) {
    list.innerHTML = `<div class="empty"><b>No Claude Code sessions yet</b>Start Claude Code in a terminal and you'll see what it's doing here,<br>approve its actions, and reply when it finishes.</div>`;
    return;
  }
  // keep whatever is being typed in a reply box across re-renders
  const drafts = {}; $$('.cc-reply input', list).forEach((i) => { drafts[i.dataset.sid] = i.value; });
  const focused = document.activeElement && document.activeElement.closest && document.activeElement.closest('.cc-reply') ? document.activeElement.dataset.sid : null;
  list.innerHTML = st.cc.map((s) => `
    <div class="cc-card st-${s.state}">
      <div class="cc-top"><span class="cc-spark">${SPARK_SVG}</span><b>${esc(s.project)}</b>
        <span class="cc-state">${s.state === 'working' ? esc(s.tool || 'Working') : CC_LABEL[s.state] || ''}</span><span class="cc-ago">${ccAgo(s.updated)}</span></div>
      ${s.state === 'working' && s.detail ? `<div class="cc-detail">${esc(s.detail)}</div>` : ''}
      ${s.prompt ? `<div class="cc-prompt"><span>You</span>${esc(s.prompt)}</div>` : ''}
      ${s.perm ? `<div class="cc-perm"><div class="cc-perm-t">Allow <b>${esc(s.perm.tool)}</b>?</div><code>${esc(s.perm.detail)}</code>
        <div class="cc-perm-b"><button class="cc-btn deny" data-perm="${s.perm.id}" data-d="deny">Deny</button><button class="cc-btn allow" data-perm="${s.perm.id}" data-d="allow">Allow</button></div></div>` : ''}
      ${s.message ? `<div class="cc-msg">${esc(s.message)}</div>` : ''}
      ${s.state === 'done' || s.state === 'error' ? (s.canReply
        ? `<form class="chat-input cc-reply" data-sid="${esc(s.id)}"><input data-sid="${esc(s.id)}" placeholder="Reply to Claude…" autocomplete="off"><button type="submit" class="send"><svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></form>`
        : `<div class="cc-note">Reply in the terminal</div>`) : ''}
    </div>`).join('');
  $$('.cc-reply input', list).forEach((i) => { if (drafts[i.dataset.sid]) i.value = drafts[i.dataset.sid]; if (i.dataset.sid === focused) i.focus(); });
  st.cc.forEach((s) => { if (s.state === 'done') s.seen = true; });
}
$('#ccList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-perm]');
  if (!b) return;
  b.disabled = true;
  const ok = await B.ccDecide(b.dataset.perm, b.dataset.d);
  if (ok) tone(b.dataset.d === 'allow' ? [[880, 0, 0.15], [1175, 0.08, 0.2]] : [[440, 0, 0.2]], 0.1);
});
$('#ccList').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target.closest('.cc-reply');
  const input = $('input', form);
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  const ok = await B.ccReply(form.dataset.sid, text);
  if (!ok) { input.value = text; input.placeholder = 'Claude stopped waiting. Reply in the terminal'; }
  else { document.activeElement.blur(); lock(false); }
});

let ccPrev = {};
B.onCc((list) => {
  const seen = Object.fromEntries(st.cc.map((s) => [s.id, s.seen]));
  st.cc = list.map((s) => ({ ...s, seen: s.state === 'done' && ccPrev[s.id] === 'done' ? seen[s.id] : false }));
  ccPrev = Object.fromEntries(list.map((s) => [s.id, s.state]));
  renderCC();
});
B.onCcEvent((ev) => {
  if (st.settings.claudeCode === false) return;
  const s = st.cc.find((x) => x.id === ev.id);
  const project = s ? s.project : 'Claude Code';
  if (st.mode === 'open' && st.tab === 'claude') return;
  if (ev.type === 'perm') {
    chimeWake();
    peek({ key: 'cc-' + ev.id, app: 'Claude Code · ' + project, title: 'Wants permission' + (s && s.perm ? ' · ' + s.perm.tool : ''),
      body: s && s.perm ? s.perm.detail : '', icon: SPARK_SVG, iconBg: 'linear-gradient(135deg,#f59e0b,#d97706)', tab: 'claude', size: [460, 80, 28], ms: 12000 });
  } else if (!st.settings.dnd) {
    if (ev.type === 'done') chimeDone();
    peek({ key: 'cc-' + ev.id, app: 'Claude Code · ' + project, title: ev.type === 'error' ? 'Stopped with an error' : 'Finished',
      body: s ? s.message.replace(/\s+/g, ' ').slice(0, 160) : '', icon: SPARK_SVG,
      iconBg: ev.type === 'error' ? 'linear-gradient(135deg,#ef4444,#b91c1c)' : 'linear-gradient(135deg,#e07a5f,#c2410c)',
      tab: 'claude', size: [460, 80, 28], ms: 6500 });
  }
});
setInterval(() => { if (st.mode === 'open' && st.tab === 'claude') renderCC(); }, 30000);
B.ccRefresh();


/* ============================================================
   WI-FI & BLUETOOTH (quick settings panel)
   ============================================================ */
const qs = { radios: null, list: '', nets: null, scanning: false, pending: {} };
const qsShown = () => $('#volPop').classList.contains('show');
function qsOpened() { B.sys('radios'); }
setInterval(() => { if (qsShown() && st.mode === 'open') B.sys('radios'); }, 3000);

const bars = (sig) => { const n = sig >= 75 ? 4 : sig >= 50 ? 3 : sig >= 25 ? 2 : 1;
  return `<span class="qs-bars">${[1, 2, 3, 4].map((i) => `<i class="${i <= n ? 'on' : ''}" style="height:${3 + i * 2.5}px"></i>`).join('')}</span>`; };
const LOCK = '<svg class="qs-lock" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const cleanName = (d) => String(d).replace(/[‎‏⁦-⁩�]/g, '').trim();

function renderQS() {
  const r = qs.radios;
  if (!r) return;
  const w = r.wifi, b = r.bt;
  $('#qsWifi').style.display = w.present ? '' : 'none';
  $('#qsBt').style.display = b.present ? '' : 'none';
  $('#qsWifi').classList.toggle('on', w.on); $('#qsBt').classList.toggle('on', b.on);
  $('#qsWifi').classList.toggle('busy', !!qs.pending.wifi); $('#qsBt').classList.toggle('busy', !!qs.pending.bt);
  $('#qsWifiSub').textContent = !w.on ? 'Off' : w.ssid || 'Not connected';
  $('#qsBtSub').textContent = !b.on ? 'Off' : b.connected.length ? b.connected.map(cleanName).join(', ') : 'On';
  $$('.qs-more').forEach((x) => x.classList.toggle('open', x.dataset.list === qs.list));
  const L = $('#qsList');
  L.classList.toggle('show', !!qs.list);
  if (qs.list === 'wifi') {
    if (!w.on) L.innerHTML = '<div class="qs-empty">Wi-Fi is off</div>';
    else if (!qs.nets) L.innerHTML = '<div class="qs-empty"><span class="qs-spin"></span>Looking for networks…</div>';
    else L.innerHTML = (qs.nets.length ? qs.nets.map((n) => `<button class="qs-row ${n.current ? 'cur' : ''}" data-ssid="${esc(n.ssid)}">
        ${bars(n.signal)}<span class="qs-name">${esc(n.ssid)}</span>${n.current ? '<em>Connected</em>' : n.connecting ? '<em>Connecting…</em>' : n.failed ? '<em class="bad">Failed</em>' : ''}${n.secure ? LOCK : ''}</button>`).join('')
        : '<div class="qs-empty">No networks found</div>') +
      `<div class="qs-foot"><button data-qs="rescan">${qs.scanning ? 'Scanning…' : 'Refresh'}</button><button data-qs="ms-settings:network-wifi">Wi-Fi settings</button></div>`;
  } else if (qs.list === 'bt') {
    if (!b.on) L.innerHTML = '<div class="qs-empty">Bluetooth is off</div>';
    else {
      const con = new Set(b.connected);
      const devs = [...new Set([...b.connected, ...b.paired])].sort((x, y) => con.has(y) - con.has(x));
      L.innerHTML = (devs.length ? devs.map((d) => `<button class="qs-row ${con.has(d) ? 'cur' : ''}" data-bt="1"><span class="qs-dot"></span><span class="qs-name">${esc(cleanName(d))}</span>${con.has(d) ? '<em>Connected</em>' : ''}</button>`).join('')
        : '<div class="qs-empty">No paired devices</div>') +
        '<div class="qs-foot"><button data-qs="ms-settings:bluetooth">Bluetooth settings</button></div>';
    }
  }
  fitQS();
}
// keep the panel inside the island: hide the stats row and let the list scroll if it would not fit
function fitQS() {
  const L = $('#qsList'), pop = $('#volPop');
  pop.classList.toggle('listing', !!qs.list);
  L.style.maxHeight = '';
  if (!qs.list || !pop.offsetParent) return;
  const over = pop.offsetHeight - (pop.offsetParent.clientHeight - 54 - 10);
  if (over > 0) L.style.maxHeight = Math.max(70, L.offsetHeight - over) + 'px';
}

B.onRadios((r) => {
  // right after a switch, Windows can still report the old state for a moment
  for (const k of ['wifi', 'bt']) {
    const p = qs.pending[k];
    if (p && (r[k].on === p.on || Date.now() - p.t > 6000)) delete qs.pending[k];
    if (qs.pending[k]) r[k].on = qs.pending[k].on;
  }
  qs.radios = r;
  if (qs.nets) qs.nets.forEach((n) => { n.current = !!r.wifi.ssid && n.ssid === r.wifi.ssid; });
  renderQS();
});

async function qsScan() {
  if (qs.scanning) return;
  qs.scanning = true; renderQS();
  const res = await B.wifiList();
  qs.scanning = false;
  if (res) qs.nets = res.nets || [];
  else if (!qs.nets) qs.nets = [];
  renderQS();
}

$('#volPop').addEventListener('click', async (e) => {
  const main = e.target.closest('.qs-main');
  if (main) {
    const k = main.parentElement.dataset.radio, r = qs.radios;
    if (!r) return;
    const on = !r[k].on;
    qs.pending[k] = { on, t: Date.now() };
    r[k].on = on;
    if (k === 'wifi' && !on) r.wifi.ssid = '';
    if (k === 'bt' && !on) r.bt.connected = [];
    renderQS();
    B.sys(`radio ${k} ${on ? 'on' : 'off'}`);
    if (k === 'wifi' && on && qs.list === 'wifi') { qs.nets = null; renderQS(); setTimeout(qsScan, 2500); }
    return;
  }
  const more = e.target.closest('.qs-more');
  if (more) {
    qs.list = qs.list === more.dataset.list ? '' : more.dataset.list;
    if (qs.list === 'wifi' && !qs.nets) qsScan();
    renderQS();
    return;
  }
  const act = e.target.closest('[data-qs]');
  if (act) { if (act.dataset.qs === 'rescan') qsScan(); else B.openSettings(act.dataset.qs); return; }
  const row = e.target.closest('.qs-row');
  if (!row) return;
  if (row.dataset.bt) { B.openSettings('ms-settings:bluetooth'); return; }
  const n = (qs.nets || []).find((x) => x.ssid === row.dataset.ssid);
  if (!n || n.current || n.connecting) return;
  if (!n.saved) { B.openSettings('ms-availablenetworks:'); return; } // new network: Windows asks for the password
  n.connecting = true; n.failed = false; renderQS();
  const res = await B.wifiConnect(n.profile);
  n.connecting = false; n.failed = !(res && res.ok);
  renderQS();
  setTimeout(() => B.sys('radios'), 2500);
  setTimeout(() => B.sys('radios'), 6000);
});


/* ============================================================
   NOW-PLAYING APP PANEL (Spotify search / like / playlists; other apps)
   ============================================================ */
const SP_REDIRECT = 'http://127.0.0.1:47831/callback';
const sp = { status: null, now: null, view: 'liked', q: '', results: null, liked: null, playlists: null, busy: '', error: '', connecting: false, toast: '' };
const HEART = '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8 3.6 4.5 7.2 4.5c2 0 3.5 1.1 4.8 2.8 1.3-1.7 2.8-2.8 4.8-2.8 3.6 0 5.7 3.5 4.5 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>';
const SP_LOGO = '<svg viewBox="0 0 24 24" class="sp-logo"><circle cx="12" cy="12" r="11" fill="#1ed760"/><path d="M6.5 9.3c3.8-1.1 8-.8 11.2 1M7.2 12.4c3.1-.9 6.4-.6 9.1.9M7.8 15.3c2.5-.6 5-.4 7.1.7" stroke="#000" stroke-width="1.7" fill="none" stroke-linecap="round"/></svg>';
const normT = (s) => String(s || '').toLowerCase().replace(/\(.*?\)|\[.*?\]|-.*$/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function spIsPlaying() {
  if (appName(st.media.app) === 'Spotify') return true;
  const it = sp.now && sp.now.item;
  return !!(it && mediaActive() && normT(it.name) && normT(it.name) === normT(st.media.title));
}
// which panel to show: Spotify when Spotify is playing, or when nothing else is and Spotify is set up
function appKind() {
  if (spIsPlaying() || sp.forceSetup) return 'spotify';
  if (mediaActive()) return 'other';
  return 'spotify';
}

async function spLoadStatus() { sp.status = await B.sp('status'); return sp.status; }
let spNowBusy = false;
async function spRefreshNow() {
  if (!sp.status) await spLoadStatus();
  if (!sp.status || !sp.status.connected || spNowBusy) return;
  spNowBusy = true;
  const r = await B.sp('now');
  spNowBusy = false;
  if (r.notConnected) { await spLoadStatus(); renderApp(); return; }
  const key = (n) => (n && n.item ? n.item.uri + (n.item.liked ? '+' : '') : '');
  const changed = !r.error && key(r) !== key(sp.now);
  if (!r.error) sp.now = r;
  if (!r.error && lastMediaMsg && lastMediaMsg.active && !lastMediaMsg.art && r.item && r.item.art) onMediaMsg(lastMediaMsg);
  updateLike();
  if (changed && st.tab === 'music' && st.mode === 'open') renderApp();
}
setInterval(() => { if (st.mode === 'open' && st.tab === 'music') spRefreshNow(); }, 5000);

function updateLike() {
  const it = sp.now && sp.now.item;
  const show = !!(sp.status && sp.status.connected && it && spIsPlaying());
  $('#hnLike').classList.toggle('show', show);
  $('#hnLike').classList.toggle('on', !!(show && it.liked));
  $('#hnLike').title = show && it.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs';
  $('#pLike').classList.toggle('show', show);
  $('#pLike').classList.toggle('on', !!(show && it.liked));
  $('#pLike').title = show && it.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs';
}

async function spSetView(v) {
  sp.view = v; sp.error = '';
  if (v === 'liked' && !sp.liked) { sp.busy = 'liked'; renderApp(); const r = await B.sp('liked'); sp.busy = ''; if (r.error) sp.error = r.error; else sp.liked = r.tracks; }
  if (v === 'playlists' && !sp.playlists) { sp.busy = 'playlists'; renderApp(); const r = await B.sp('playlists'); sp.busy = ''; if (r.error) sp.error = r.error; else sp.playlists = r.playlists; }
  renderApp();
}
let spSearchT = null, spSearchSeq = 0;
function spSearch(q) {
  sp.q = q; clearTimeout(spSearchT);
  if (!q.trim()) { sp.results = null; renderApp(); return; }
  spSearchT = setTimeout(async () => {
    const seq = ++spSearchSeq;
    sp.busy = 'search'; renderAppList();
    const r = await B.sp('search', { q, offset: 0 });
    if (seq !== spSearchSeq) return;
    sp.busy = ''; sp.error = r.error || ''; sp.results = r.tracks || []; sp.more = !!r.more;
    renderAppList();
  }, 350);
}
async function spMore() {
  const seq = spSearchSeq;
  sp.busy = 'more'; renderAppList();
  const r = await B.sp('search', { q: sp.q, offset: (sp.results || []).length });
  if (seq !== spSearchSeq) return;
  sp.busy = '';
  if (r.error) spFlash(r.error); else { sp.results = [...(sp.results || []), ...(r.tracks || [])]; sp.more = !!r.more; }
  renderAppList();
}
function spFlash(msg) { sp.toast = msg; renderAppList(); setTimeout(() => { if (sp.toast === msg) { sp.toast = ''; renderAppList(); } }, 3500); }

const trackRow = (t, i, list) => `<div class="sp-row ${sp.now && sp.now.item && sp.now.item.uri === t.uri ? 'cur' : ''}" data-play="${i}" data-list="${list}">
  <span class="sp-img" style="${t.img ? `background-image:url('${esc(t.img)}')` : ''}"></span>
  <span class="sp-txt"><b>${esc(t.name)}</b><small>${esc(t.artists)}</small></span>
  <button class="sp-heart ${t.liked ? 'on' : ''}" data-like="${i}" data-list="${list}" title="${t.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}">${HEART}</button></div>`;

function renderAppList() {
  const L = $('#spList');
  if (!L) return;
  let html = '';
  if (sp.toast) html += `<div class="sp-toast">${esc(sp.toast)}</div>`;
  if (sp.error) html += `<div class="sp-msg err">${esc(sp.error)}</div>`;
  const loading = (what) => `<div class="sp-msg"><span class="qs-spin"></span>${what}</div>`;
  if (sp.q.trim()) {
    if (sp.busy === 'search' && !sp.results) html += loading('Searching…');
    else if (sp.results) html += sp.results.length ? sp.results.map((t, i) => trackRow(t, i, 'results')).join('') +
      (sp.more ? `<button class="sp-more" data-more>${sp.busy === 'more' ? 'Loading…' : 'More results'}</button>` : '') : '<div class="sp-msg">No songs found on Spotify</div>';
  } else if (sp.view === 'liked') {
    if (sp.busy === 'liked') html += loading('Loading your Liked Songs…');
    else if (sp.liked) html += sp.liked.length ? sp.liked.map((t, i) => trackRow(t, i, 'liked')).join('') : '<div class="sp-msg">No liked songs yet. Tap ♥ on a song to save it.</div>';
  } else {
    if (sp.busy === 'playlists') html += loading('Loading your playlists…');
    else if (sp.playlists) html += sp.playlists.length ? sp.playlists.map((p, i) => `<div class="sp-row" data-pl="${i}">
      <span class="sp-img" style="${p.img ? `background-image:url('${esc(p.img)}')` : ''}"></span>
      <span class="sp-txt"><b>${esc(p.name)}</b><small>${p.count ? p.count + ' songs' : 'Playlist'}${p.owner ? ' · ' + esc(p.owner) : ''}</small></span>
      <span class="sp-go"><svg viewBox="0 0 24 24" class="fill"><path d="M8 5v14l11-7z"/></svg></span></div>`).join('') : '<div class="sp-msg">No playlists yet</div>';
  }
  L.innerHTML = html;
}

function renderApp() {
  const box = $('#appBox');
  if (!box) return;
  updateLike();
  const kind = appKind(), s = sp.status;
  if (kind === 'other') {
    const name = appName(st.media.app) || 'this app';
    const browser = /Chrome|Edge|Firefox|Brave|Opera/.test(name);
    const yt = browser;
    if (box.dataset.kind !== 'other:' + name) {
      box.dataset.kind = 'other:' + name;
      box.innerHTML = `<div class="app-head"><span class="app-title">${yt ? '<svg viewBox="0 0 24 24" class="yt-logo"><rect x="2" y="5" width="20" height="14" rx="4" fill="#ff0033"/><path d="M10 9v6l5-3z" fill="#fff"/></svg>' : ''}Playing in ${esc(name)}</span></div>
        <div class="app-other">
          ${yt ? `<form class="sp-search" id="ytForm"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="ytQ" placeholder="Search YouTube…" autocomplete="off"></form>
          <div class="app-note">Results open in your browser.</div>` : `<div class="app-note">Use the controls on the left to play, pause and skip.</div>`}
          ${s && !s.connected ? '<button class="app-link" data-sp-setup>Connect Spotify to search and like songs here →</button>' : s && s.connected ? '<button class="app-link" data-sp-setup>Open my Spotify (search, liked songs, playlists) →</button>' : ''}
        </div>`;
    }
    return;
  }
  // ---- Spotify ----
  if (!s || !s.connected) {
    if (box.dataset.kind === 'setup' && box.contains(document.activeElement)) return;
    box.dataset.kind = 'setup';
    box.innerHTML = `<div class="app-head"><span class="app-title">${SP_LOGO}Connect Spotify</span></div>
      <div class="sp-setup">
        <p>Search, like songs and play your playlists from the island. One-time setup, about 2 minutes:</p>
        <ol>
          <li>Open the <button class="app-link" data-url="https://developer.spotify.com/dashboard">Spotify Developer Dashboard</button>, log in, then <b>Create app</b>. Name it anything.</li>
          <li>Add this <b>Redirect URI</b>: <code>${SP_REDIRECT}</code> <button class="app-link" data-copy="${SP_REDIRECT}">Copy</button>. Tick <b>Web API</b> and save.</li>
          <li>Copy the app's <b>Client ID</b> and paste it here:</li>
        </ol>
        <form class="sp-connect" id="spConnect"><input id="spClient" placeholder="Client ID" value="${esc(s ? s.clientId : '')}" autocomplete="off" spellcheck="false">
          <button class="pill-btn primary" ${sp.connecting ? 'disabled' : ''}>${sp.connecting ? 'Waiting…' : 'Connect'}</button></form>
        ${sp.error ? `<div class="sp-msg err">${esc(sp.error)}</div>` : sp.connecting ? '<div class="app-note">Approve the request in your browser, then come back here.</div>' : ''}
      </div>`;
    return;
  }
  if (box.dataset.kind !== 'spotify') {
    box.dataset.kind = 'spotify';
    box.innerHTML = `<div class="app-head"><span class="app-title">${SP_LOGO}Spotify</span>
        <span class="sp-tabs"><button data-view="liked">Liked</button><button data-view="playlists">Playlists</button></span>
        <button class="sp-out" title="Disconnect Spotify (${esc(s.user)})" data-sp-out><svg viewBox="0 0 24 24"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4"/></svg></button></div>
      <form class="sp-search" id="spForm"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input id="spQ" placeholder="Search all of Spotify…" autocomplete="off" spellcheck="false"><button type="button" class="sp-clear" title="Clear">×</button></form>
      <div class="sp-list" id="spList"></div>`;
    $('#spQ').value = sp.q;
    if (!sp.liked && !sp.busy && sp.view === 'liked') { spSetView('liked'); return; }
  }
  $$('.sp-tabs button', box).forEach((b) => b.classList.toggle('on', !sp.q.trim() && b.dataset.view === sp.view));
  $('.sp-clear', box).style.visibility = sp.q ? 'visible' : 'hidden';
  renderAppList();
}

const listOf = (name) => (name === 'results' ? sp.results : name === 'liked' ? sp.liked : null) || [];
$('#appBox').addEventListener('input', (e) => {
  if (e.target.id === 'spQ') { spSearch(e.target.value); $('.sp-clear').style.visibility = e.target.value ? 'visible' : 'hidden'; $$('.sp-tabs button').forEach((b) => b.classList.toggle('on', !e.target.value.trim() && b.dataset.view === sp.view)); }
});
$('#appBox').addEventListener('focusin', (e) => { if (e.target.matches('input')) B.wantFocus(); });
$('#appBox').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (e.target.id === 'ytForm') { const q = $('#ytQ').value.trim(); if (q) { B.openUrl('https://www.youtube.com/results?search_query=' + encodeURIComponent(q)); $('#ytQ').value = ''; } }
  if (e.target.id === 'spForm') spSearch($('#spQ').value);
  if (e.target.id === 'spConnect') {
    sp.connecting = true; sp.error = ''; box_reset(); renderApp();
    const r = await B.sp('connect', $('#spClient') ? $('#spClient').value : '');
    sp.connecting = false; sp.status = { clientId: r.clientId, connected: r.connected, user: r.user, redirect: r.redirect };
    if (r.ok) sp.forceSetup = false;
    sp.error = r.ok ? '' : r.error || 'Could not connect.';
    box_reset(); renderApp(); if (r.ok) spRefreshNow();
  }
});
function box_reset() { $('#appBox').dataset.kind = ''; }
$('#appBox').addEventListener('click', async (e) => {
  const t = e.target;
  const url = t.closest('[data-url]'); if (url) { B.openUrl(url.dataset.url); return; }
  const cp = t.closest('[data-copy]'); if (cp) { B.clipCopy(cp.dataset.copy); cp.textContent = 'Copied'; setTimeout(() => { cp.textContent = 'Copy'; }, 1500); return; }
  if (t.closest('[data-sp-setup]')) { sp.forceSetup = true; box_reset(); renderApp(); return; }
  if (t.closest('[data-sp-out]')) { sp.status = await B.sp('disconnect'); Object.assign(sp, { now: null, liked: null, playlists: null, results: null, q: '' }); box_reset(); renderApp(); return; }
  if (t.closest('[data-more]')) { if (sp.busy !== 'more') spMore(); return; }
  if (t.closest('.sp-clear')) { $('#spQ').value = ''; spSearch(''); $('#spQ').focus(); return; }
  const tab = t.closest('.sp-tabs [data-view]');
  if (tab) { if (sp.q) { sp.q = ''; sp.results = null; $('#spQ').value = ''; } spSetView(tab.dataset.view); return; }
  const like = t.closest('[data-like]');
  if (like) {
    const tr = listOf(like.dataset.list)[+like.dataset.like];
    if (!tr) return;
    tr.liked = !tr.liked; renderAppList();
    const r = await B.sp('like', { uri: tr.uri, on: tr.liked });
    if (r.error) { tr.liked = !tr.liked; spFlash(r.error); }
    else { sp.liked = null; if (sp.now && sp.now.item && sp.now.item.uri === tr.uri) sp.now.item.liked = tr.liked; updateLike(); if (!sp.q && sp.view === 'liked') spSetView('liked'); }
    return;
  }
  const row = t.closest('[data-play]');
  if (row) {
    const list = listOf(row.dataset.list), i = +row.dataset.play;
    const uris = row.dataset.list === 'liked' ? list.slice(i).map((x) => x.uri) : [list[i].uri];
    row.classList.add('loading');
    const r = await B.sp('play', { uris });
    row.classList.remove('loading');
    if (r.error) spFlash(r.error); else setTimeout(spRefreshNow, 900);
    return;
  }
  const pl = t.closest('[data-pl]');
  if (pl) {
    const p = (sp.playlists || [])[+pl.dataset.pl];
    pl.classList.add('loading');
    const r = await B.sp('play', { context: p.uri });
    pl.classList.remove('loading');
    if (r.error) spFlash(r.error); else setTimeout(spRefreshNow, 900);
  }
});
$('#pLike').addEventListener('click', async (e) => {
  e.stopPropagation();
  const it = sp.now && sp.now.item;
  if (!it) return;
  it.liked = !it.liked; updateLike();
  const r = await B.sp('like', { uri: it.uri, on: it.liked });
  if (r.error) { it.liked = !it.liked; updateLike(); }
  else {
    sp.liked = null;
    (sp.results || []).forEach((x) => { if (x.uri === it.uri) x.liked = it.liked; });
    if (st.tab === 'music' && !sp.q && sp.view === 'liked') spSetView('liked'); else renderAppList();
  }
});
let lastAppKind = '';
B.onMedia(() => {
  const k = appKind() + ':' + appName(st.media.app);
  if (k !== lastAppKind) { lastAppKind = k; sp.forceSetup = false; renderApp(); }
  updateLike();
});
spLoadStatus().then(() => { renderApp(); spRefreshNow(); });


/* ============================================================
   HOME: big album cover + controls while something is playing
   ============================================================ */
function homeNP() { return mediaActive(); }
var homeNPWas = null, hnArtSrc = null;
function renderHomeNP() {
  const on = homeNP(), m = st.media;
  $('[data-view=home]').classList.toggle('np', on);
  if (on !== homeNPWas) { homeNPWas = on; if (st.mode === 'open' && st.tab === 'home') render(); }
  if (!on) return;
  if (hnArtSrc !== (m.art || '')) {
    hnArtSrc = m.art || '';
    $('#hnArt').style.backgroundImage = m.art ? `url("${m.art}")` : '';
    $('#hnArt').classList.toggle('empty', !m.art);
  }
  $('#hnTitle').textContent = m.title || 'Unknown';
  $('#hnArtist').textContent = [m.artist, appName(m.app)].filter(Boolean).join(' · ');
  $('#hnPlayIcon').innerHTML = m.playing ? PAUSE : PLAY;
  tickHomeNP();
}
function tickHomeNP() {
  if (!homeNP()) return;
  const m = st.media, show = m.duration > 0, pos = posNow();
  $('#hnFill').style.width = show ? (100 * pos / m.duration) + '%' : '0';
  $('#hnPos').textContent = show ? fmt(pos) : '';
  $('#hnDur').textContent = show ? '-' + fmt(m.duration - pos) : '';
  $('#hnClock').textContent = clockText();
}
setInterval(() => { if (st.mode === 'open' && st.tab === 'home') tickHomeNP(); }, 250);
$('#homeNP').addEventListener('click', (e) => {
  const b = e.target.closest('[data-hn]');
  if (b) {
    B.sys(b.dataset.hn);
    if (b.dataset.hn === 'toggle') { st.media.playing = !st.media.playing; $('#hnPlayIcon').innerHTML = st.media.playing ? PAUSE : PLAY; $('#playIcon').innerHTML = $('#hnPlayIcon').innerHTML; }
    else setTimeout(spRefreshNow, 1200);
    return;
  }
  if (e.target.closest('#hnLike')) { $('#pLike').click(); return; }
  if (e.target.closest('#hnArt')) openTab('music');
});
$('#hnScrub').addEventListener('click', (e) => {
  const m = st.media;
  if (!m.duration) return;
  const r = e.currentTarget.getBoundingClientRect();
  seekTo(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * m.duration);
  tickHomeNP();
});
renderHomeNP();

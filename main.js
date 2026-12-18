const { app, BrowserWindow, screen, ipcMain, Tray, Menu, nativeImage, globalShortcut, session, shell, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

const W = 720, H = 470; // window big enough for the largest expanded island
let win, tray, sysHelper, notifHelper, speechHelper, cc, spotify = null;

if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId('Dynamic Island'); // also the name shown in Windows' startup apps list

// ---------------- settings + store ----------------
const dataDir = app.getPath('userData');
const settingsFile = path.join(dataDir, 'settings.json');
const storeFile = path.join(dataDir, 'store.json');
const defaults = {
  opacity: 0.72, provider: 'auto', apiKey: '', ollamaModel: '', notifications: true, dnd: false, shelf: [],
  tint: true, sounds: true, theme: 'violet', clockFont: 'Caveat', clockColor: '#ffffff',
  roboName: 'Robo', wakeWord: true, speak: true, voice: '', liveLyrics: true, mediaPill: true, focusDnd: true, hideMode: 'any', claudeCode: true,
};
const readJson = (f, d) => { try { return { ...d, ...JSON.parse(fs.readFileSync(f, 'utf8')) }; } catch { return { ...d }; } };
let settings = readJson(settingsFile, defaults);
let store = readJson(storeFile, { tasks: [], events: [], clips: [] });
const saveSettings = () => { try { fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2)); } catch {} };
let storeTimer = null;
const saveStore = () => { clearTimeout(storeTimer); storeTimer = setTimeout(() => { try { fs.writeFileSync(storeFile, JSON.stringify(store)); } catch {} }, 300); };
const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

ipcMain.handle('store-get', (_e, key) => store[key]);
ipcMain.on('store-set', (_e, key, val) => { store[key] = val; saveStore(); });

// ---------------- window ----------------
function place() {
  const { bounds } = screen.getPrimaryDisplay();
  win.setBounds({ x: Math.round(bounds.x + bounds.width / 2 - W / 2), y: bounds.y, width: W, height: H });
}
function createWindow() {
  win = new BrowserWindow({
    width: W, height: H, frame: false, transparent: true, resizable: false, movable: false,
    skipTaskbar: true, focusable: false, hasShadow: false, alwaysOnTop: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  place();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile('index.html');
  win.once('ready-to-show', () => win.showInactive());
  win.on('blur', () => { win.setFocusable(false); send('blur'); });
  if (process.env.ISLAND_TEST) require(process.env.ISLAND_TEST)(win, app);
}

// ---- hover detection: poll the cursor against the island rect the page reports ----
let hitRect = { x: 0, y: 0, w: 0, h: 0 }, hovering = false, forced = false, lastOver = false;
ipcMain.on('rect', (_e, r) => { hitRect = r; });
ipcMain.on('force', (_e, v) => { forced = !!v; });
setInterval(() => {
  if (!win || !win.isVisible()) return;
  const c = screen.getCursorScreenPoint(), b = win.getBounds(), pad = 4;
  const over = c.x >= b.x + hitRect.x - pad && c.x <= b.x + hitRect.x + hitRect.w + pad &&
               c.y >= b.y + hitRect.y - pad && c.y <= b.y + hitRect.y + hitRect.h + pad;
  if (over !== lastOver) { lastOver = over; send('pointer', over); if (!over && !win.isFocused()) win.setFocusable(false); }
  const inside = over || forced;
  if (inside !== hovering) { hovering = inside; win.setIgnoreMouseEvents(!inside, { forward: true }); }
}, 40);
ipcMain.on('want-focus', () => { if (win.isFocused()) return; win.setFocusable(true); win.focus(); });
// pointer is over a text box: let the next click activate the window so typing works
ipcMain.on('can-focus', () => { if (!win.isFocused()) win.setFocusable(true); });

// ---------------- helpers (line-delimited JSON child processes) ----------------
function lines(stream, fn) {
  let buf = '';
  stream.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (line) { try { fn(JSON.parse(line)); } catch {} }
    }
  });
}
const ps = (file, args = []) => spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, file), ...args], { windowsHide: true });

// ---- auto-hide depending on what is in front: 'off' | 'fullscreen' | 'maximized' | 'any' ----
const HIDE_AT = { off: 99, fullscreen: 3, maximized: 2, any: 1 };
let fgLevel = 0, autoHidden = false;
function applyAutoHide() {
  if (!win || win.isDestroyed()) return;
  const hide = fgLevel >= (HIDE_AT[settings.hideMode] ?? 99);
  if (hide && win.isVisible()) { autoHidden = true; win.hide(); }
  else if (!hide && autoHidden) { autoHidden = false; win.showInactive(); }
}
function onForeground(level) { fgLevel = level | 0; applyAutoHide(); }
// show the island on demand (hotkey / wake word); it hides again when you switch windows
function reveal() { autoHidden = false; if (!win.isVisible()) win.showInactive(); }
function setHideMode(mode) { settings.hideMode = mode; saveSettings(); if (autoHidden) { autoHidden = false; win.showInactive(); } applyAutoHide(); buildMenu(); send('settings-changed', { hideMode: mode }); }

function startSys() {
  sysHelper = ps('media.ps1');
  lines(sysHelper.stdout, (m) => (m.type === 'foreground' ? onForeground(m.level) : send(m.type, m)));
  sysHelper.on('exit', () => { if (!app.isQuitting) setTimeout(startSys, 3000); });
}
ipcMain.on('sys-cmd', (_e, cmd) => { try { sysHelper.stdin.write(cmd + '\n'); } catch {} });

// Wi-Fi list / connect run in a one-shot helper so a scan never stalls the media loop
function netHelper(args) {
  return new Promise((resolve) => {
    const p = ps('net.ps1', args); let out = '';
    p.stdout.on('data', (d) => (out += d));
    const t = setTimeout(() => { try { p.kill(); } catch {} }, 20000);
    p.on('close', () => { clearTimeout(t); try { resolve(JSON.parse(out.trim().split(/\r?\n/).pop())); } catch { resolve(null); } });
    p.on('error', () => resolve(null));
  });
}
ipcMain.handle('wifi-list', () => netHelper(['list']));
ipcMain.handle('wifi-connect', (_e, name) => netHelper(['connect', String(name || '')]));
ipcMain.on('open-settings', (_e, page) => { if (/^(ms-settings:[\w-]+|ms-availablenetworks:)$/.test(page)) shell.openExternal(page); });

function startNotifs() {
  notifHelper = spawn('python', ['-u', path.join(__dirname, 'notifications.py')], { windowsHide: true });
  lines(notifHelper.stdout, (n) => { if (settings.notifications) send('notification', n); });
  notifHelper.on('error', () => {});
  notifHelper.on('exit', () => { if (!app.isQuitting) setTimeout(startNotifs, 5000); });
}

// ---------------- Robo voice ----------------
let speechRestart = null;
function startSpeech() {
  stopSpeech();
  if (!settings.wakeWord) return;
  const child = ps('speech.ps1', ['-Name', settings.roboName || 'Robo']);
  speechHelper = child;
  lines(child.stdout, (m) => { if (m.type === 'wake') reveal(); send('voice', m); });
  child.on('exit', () => {
    if (speechHelper === child) speechHelper = null;
    if (!app.isQuitting && settings.wakeWord && !child.stopped) speechRestart = setTimeout(startSpeech, 4000);
  });
}
function stopSpeech() {
  clearTimeout(speechRestart);
  if (speechHelper) { speechHelper.stopped = true; try { speechHelper.kill(); } catch {} speechHelper = null; }
}
ipcMain.on('voice-cmd', (_e, cmd) => {
  if (cmd === 'listen' && !speechHelper) { startSpeech(); setTimeout(() => { try { speechHelper.stdin.write('listen\n'); } catch {} }, 2500); return; }
  try { speechHelper && speechHelper.stdin.write(cmd + '\n'); } catch {}
});

ipcMain.on('robo-open', (_e, target) => {
  const t = String(target || '').trim();
  const apps = {
    chrome: 'chrome', 'google chrome': 'chrome', edge: 'msedge', notepad: 'notepad', calculator: 'calc', calc: 'calc',
    explorer: 'explorer', 'file explorer': 'explorer', files: 'explorer', paint: 'mspaint', 'task manager': 'taskmgr',
    spotify: 'spotify:', settings: 'ms-settings:', 'command prompt': 'cmd', terminal: 'wt', word: 'winword', excel: 'excel',
    youtube: 'https://www.youtube.com', gmail: 'https://mail.google.com', google: 'https://www.google.com',
    github: 'https://github.com', whatsapp: 'https://web.whatsapp.com', netflix: 'https://www.netflix.com', 'chat gpt': 'https://chatgpt.com',
    claude: 'https://claude.ai', instagram: 'https://www.instagram.com', twitter: 'https://x.com', reddit: 'https://www.reddit.com',
  };
  const key = t.toLowerCase().replace(/^the\s+/, '');
  let dest = apps[key];
  if (!dest && /^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(key)) dest = 'https://' + key.replace(/\s/g, '');
  if (!dest) dest = key;
  if (/^(https?:|ms-settings:|spotify:)/.test(dest)) shell.openExternal(dest);
  else spawn('cmd', ['/c', 'start', '""', dest], { windowsHide: true, detached: true }).on('error', () => {});
});
ipcMain.on('open-url', (_e, url) => { if (/^https?:/.test(url)) shell.openExternal(url); });

// ---------------- CPU / RAM ----------------
let lastCpu = os.cpus();
setInterval(() => {
  const now = os.cpus();
  let idle = 0, total = 0;
  now.forEach((c, i) => {
    const a = c.times, b = lastCpu[i].times;
    total += (a.user + a.nice + a.sys + a.idle + a.irq) - (b.user + b.nice + b.sys + b.idle + b.irq);
    idle += a.idle - b.idle;
  });
  lastCpu = now;
  send('stats', { cpu: total ? Math.round(100 * (1 - idle / total)) : 0, ram: Math.round(100 * (1 - os.freemem() / os.totalmem())) });
}, 2000);

// ---------------- clipboard history ----------------
let lastClip = clipboard.readText();
setInterval(() => {
  const t = clipboard.readText();
  if (!t || t === lastClip || t.length > 20000) return;
  lastClip = t;
  store.clips = [{ text: t, time: Date.now() }, ...store.clips.filter((c) => c.text !== t)].slice(0, 40);
  saveStore();
  send('clips', store.clips);
}, 900);
ipcMain.on('clip-copy', (_e, text) => { lastClip = text; clipboard.writeText(text); });

// ---------------- lyrics (LRCLIB) ----------------
const lyricCache = new Map();
function cleanTrack(title, artist) {
  let t = (title || '').replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '')
    .replace(/\b(official|music|lyric|lyrics|video|audio|visualizer|hd|4k|mv|remaster(ed)?)\b/gi, '')
    .replace(/\s{2,}/g, ' ').trim();
  let a = (artist || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim();
  const m = t.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) { a = m[1].trim(); t = m[2].trim(); }
  t = t.replace(/\s*(ft\.|feat\.).*$/i, '').replace(/["“”]/g, '').trim();
  return { t, a };
}
async function lrc(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'DynamicIsland/2.0 (desktop widget)' } });
  if (!r.ok) return null;
  return r.json();
}
ipcMain.handle('lyrics', async (_e, { title, artist, duration }) => {
  const key = `${title}|${artist}`;
  if (lyricCache.has(key)) return lyricCache.get(key);
  const { t, a } = cleanTrack(title, artist);
  let res = null;
  try {
    if (a) {
      const q = new URLSearchParams({ track_name: t, artist_name: a });
      if (duration > 0) q.set('duration', Math.round(duration));
      res = await lrc('https://lrclib.net/api/get?' + q).catch(() => null);
    }
    if (!res || (!res.syncedLyrics && !res.plainLyrics)) {
      const list = await lrc('https://lrclib.net/api/search?' + new URLSearchParams({ q: `${a} ${t}`.trim() })) || [];
      const scored = list.filter((x) => x.syncedLyrics || x.plainLyrics)
        .map((x) => ({ x, s: (x.syncedLyrics ? 0 : 50) + (duration > 0 ? Math.abs((x.duration || 0) - duration) : 0) }))
        .sort((p, q) => p.s - q.s);
      if (scored.length && (duration <= 0 || scored[0].s < 60)) res = scored[0].x;
    }
  } catch {}
  const out = res && (res.syncedLyrics || res.plainLyrics)
    ? { synced: res.syncedLyrics || '', plain: res.plainLyrics || '', track: res.trackName, artist: res.artistName, instrumental: !!res.instrumental }
    : { none: true, track: t, artist: a };
  lyricCache.set(key, out);
  return out;
});

// ---------------- file shelf ----------------
async function fileEntry(p) {
  let icon = '';
  try { icon = (await app.getFileIcon(p, { size: 'large' })).toDataURL(); } catch {}
  return { path: p, name: path.basename(p), icon };
}
const shelfList = () => Promise.all(settings.shelf.filter(fs.existsSync).map(fileEntry));
ipcMain.handle('shelf-get', shelfList);
ipcMain.handle('shelf-add', async (_e, paths) => {
  for (const p of paths) if (p && !settings.shelf.includes(p)) settings.shelf.push(p);
  saveSettings(); return shelfList();
});
ipcMain.handle('shelf-remove', async (_e, p) => { settings.shelf = settings.shelf.filter((x) => x !== p); saveSettings(); return shelfList(); });
ipcMain.on('shelf-open', (_e, p) => shell.openPath(p));
ipcMain.on('shelf-reveal', (_e, p) => shell.showItemInFolder(p));
ipcMain.on('shelf-drag', async (e, p) => {
  let icon;
  try { icon = await app.getFileIcon(p, { size: 'normal' }); } catch {}
  if (!icon || icon.isEmpty()) icon = trayIcon();
  e.sender.startDrag({ file: p, icon });
});

// ---------------- settings IPC ----------------
const publicSettings = () => ({ ...settings, apiKey: settings.apiKey ? '••••' + settings.apiKey.slice(-4) : '', hasKey: !!(settings.apiKey || process.env.ANTHROPIC_API_KEY) });
ipcMain.handle('settings-get', publicSettings);
ipcMain.handle('settings-set', (_e, patch) => {
  if ('apiKey' in patch && String(patch.apiKey).startsWith('••••')) delete patch.apiKey;
  const restartVoice = ('roboName' in patch && patch.roboName !== settings.roboName) || ('wakeWord' in patch && patch.wakeWord !== settings.wakeWord);
  settings = { ...settings, ...patch }; saveSettings();
  if ('startup' in patch) app.setLoginItemSettings({ openAtLogin: !!patch.startup, ...loginArgs() });
  if ('claudeCode' in patch && cc) { const r = cc.installHooks(!!settings.claudeCode); if (!r.ok) console.error('claude hooks:', r.error); }
  if ('hideMode' in patch) { if (autoHidden) { autoHidden = false; win.showInactive(); } applyAutoHide(); }
  if (restartVoice) { if (settings.wakeWord) startSpeech(); else stopSpeech(); }
  buildMenu();
  return publicSettings();
});
// Claude Code bridge IPC
ipcMain.handle('sp', (_e, action, arg) => (spotify ? spotify.call(action, arg) : { error: 'Starting up' }));
ipcMain.handle('cc-decide', (_e, id, decision) => (cc ? cc.decide(id, decision) : false));
ipcMain.handle('cc-reply', (_e, sid, text) => (cc ? cc.sendReply(sid, text) : false));
ipcMain.on('cc-refresh', () => { if (cc) cc.push(); });
ipcMain.handle('startup-get', () => app.getLoginItemSettings(loginArgs()).openAtLogin);
ipcMain.handle('ollama-models', async () => {
  try { return (await (await fetch('http://127.0.0.1:11434/api/tags')).json()).models.map((m) => m.name); } catch { return []; }
});

// ---------------- AI (Claude or local Ollama) ----------------
let aiAbort = null;
const claudeKey = () => settings.apiKey || process.env.ANTHROPIC_API_KEY || '';
const roboSystem = () => `You are ${settings.roboName || 'Robo'}, a friendly little robot assistant living in a Dynamic Island at the top of the user's Windows PC. ` +
  'Your replies are often read aloud, so answer in one to three short conversational sentences with no markdown, lists or emoji unless the user asks for detail. ' +
  `The current local time is ${new Date().toLocaleString()}.`;
ipcMain.handle('ai-available', async () => {
  if (settings.provider !== 'ollama' && claudeKey()) return 'claude';
  if (settings.provider === 'claude') return claudeKey() ? 'claude' : null;
  try { const m = (await (await fetch('http://127.0.0.1:11434/api/tags')).json()).models; return m.length ? 'ollama' : null; } catch { return null; }
});
ipcMain.on('ai-stop', () => { try { aiAbort && aiAbort.abort(); } catch {} });
ipcMain.on('ai-send', async (_e, history) => {
  const useClaude = settings.provider === 'claude' || (settings.provider === 'auto' && claudeKey());
  aiAbort = new AbortController();
  let text = '';
  try {
    if (useClaude) {
      if (!claudeKey()) throw new Error('No Claude API key yet. Add one in Settings.');
      const Anthropic = require('@anthropic-ai/sdk');
      const client = new Anthropic({ apiKey: claudeKey() });
      const stream = client.beta.messages.stream({
        model: 'claude-opus-5-5', max_tokens: 64000,
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
        output_config: { effort: 'low' }, system: roboSystem(), messages: history,
      }, { signal: aiAbort.signal });
      for await (const ev of stream) {
        if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') { text += ev.delta.text; send('ai-delta', ev.delta.text); }
      }
      const final = await stream.finalMessage();
      if (final.stop_reason === 'refusal') send('ai-delta', ' (I can\'t help with that one.)');
    } else {
      let model = settings.ollamaModel;
      if (!model) {
        const r = await fetch('http://127.0.0.1:11434/api/tags').catch(() => null);
        const models = r ? ((await r.json()).models || []) : [];
        if (!models.length) throw new Error('NO_AI');
        model = models[0].name;
      }
      const res = await fetch('http://127.0.0.1:11434/api/chat', {
        method: 'POST', signal: aiAbort.signal,
        body: JSON.stringify({ model, stream: true, messages: [{ role: 'system', content: roboSystem() }, ...history] }),
      });
      let buf = '';
      for await (const chunk of res.body) {
        buf += Buffer.from(chunk).toString();
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          const j = JSON.parse(line);
          if (j.error) throw new Error(j.error);
          if (j.message && j.message.content) { text += j.message.content; send('ai-delta', j.message.content); }
        }
      }
    }
    send('ai-done', text);
  } catch (err) {
    if (err.name === 'AbortError' || /abort/i.test(err.message)) send('ai-done', text);
    else send('ai-error', err.status === 401 ? 'That Claude API key didn\'t work. Check it in Settings.' : err.message);
  }
});

// ---------------- permissions (camera for mirror, mic for Robo visualizer) ----------------
function permissions() {
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media'));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => perm === 'media');
}

// ---------------- tray ----------------
function trayIcon() {
  const s = 16, buf = Buffer.alloc(s * s * 4);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const inside = y >= 5 && y <= 10 && Math.hypot(Math.max(0, Math.abs(x - 7.5) - 4.5), y - 7.5) <= 3;
    const o = (y * s + x) * 4;
    buf[o] = 255; buf[o + 1] = inside ? 140 : 0; buf[o + 2] = inside ? 180 : 0; buf[o + 3] = inside ? 255 : 0;
  }
  return nativeImage.createFromBitmap(buf, { width: s, height: s });
}
function loginArgs() { return { path: process.execPath, args: [app.getAppPath()] }; }
function toggle() { autoHidden = false; win.isVisible() ? win.hide() : win.showInactive(); }
function buildMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show / Hide  (Ctrl+Alt+I)', click: toggle },
    { label: `Talk to ${settings.roboName}  (Ctrl+Alt+Space)`, click: () => send('robo-summon') },
    { label: 'Do Not Disturb', type: 'checkbox', checked: settings.dnd,
      click: (m) => { settings.dnd = m.checked; saveSettings(); send('settings-changed', { dnd: m.checked }); } },
    { label: `Listen for "${settings.roboName}"`, type: 'checkbox', checked: settings.wakeWord,
      click: (m) => { settings.wakeWord = m.checked; saveSettings(); m.checked ? startSpeech() : stopSpeech(); send('settings-changed', { wakeWord: m.checked }); } },
    { label: 'Auto-hide', submenu: [['any', 'When any app is open'], ['maximized', 'When an app is maximized'], ['fullscreen', 'Only in full screen'], ['off', 'Never']]
      .map(([v, label]) => ({ label, type: 'radio', checked: settings.hideMode === v, click: () => setHideMode(v) })) },
    { label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings(loginArgs()).openAtLogin,
      click: (m) => app.setLoginItemSettings({ openAtLogin: m.checked, ...loginArgs() }) },
    { type: 'separator' },
    { label: 'Restart', click: () => { app.relaunch({ args: [app.getAppPath()] }); app.isQuitting = true; app.quit(); } },
    { label: 'Quit', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}

app.whenReady().then(() => {
  permissions();
  createWindow();
  if (!process.env.ISLAND_TEST) startSys();
  cc = require('./claude-bridge')({ userData: app.getPath('userData'), send, reveal });
  spotify = require('./spotify')({ userData: app.getPath('userData') });
  if (settings.claudeCode && !process.env.ISLAND_TEST) cc.installHooks(true);
  startNotifs();
  startSpeech();
  tray = new Tray(trayIcon());
  tray.setToolTip('Dynamic Island');
  tray.on('click', toggle);
  buildMenu();
  globalShortcut.register('Control+Alt+I', toggle);
  globalShortcut.register('Control+Alt+Space', () => { reveal(); send('robo-summon'); });
  screen.on('display-metrics-changed', place);
});
app.on('before-quit', () => {
  app.isQuitting = true;
  if (cc) cc.close();
  if (spotify) spotify.close();
  for (const h of [sysHelper, notifHelper, speechHelper]) { try { h && h.kill(); } catch {} }
});
app.on('window-all-closed', () => app.quit());

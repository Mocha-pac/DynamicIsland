// Claude Code bridge: receives Claude Code hook events on a local-only HTTP server,
// tracks sessions for the island, answers permission prompts and passes replies back.
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');

const PORT = 47830;
const CC_SETTINGS = path.join(os.homedir(), '.claude', 'settings.json');
const EVENTS = ['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest', 'Stop', 'StopFailure', 'SessionEnd'];
const PERM_HOLD_MS = 120e3;      // how long the island offers Allow/Deny before leaving it to the terminal
const REPLY_HOLD_MS = 29 * 60e3; // how long a finished session accepts a reply from the island

module.exports = function createBridge({ userData, send, reveal }) {
  // ---- token so only Claude Code's hooks (which know it) can talk to us ----
  const tokenFile = path.join(userData, 'cc-token');
  let token = '';
  try { token = fs.readFileSync(tokenFile, 'utf8').trim(); } catch {}
  if (!token) { token = crypto.randomBytes(24).toString('hex'); try { fs.writeFileSync(tokenFile, token); } catch {} }

  const sessions = new Map(); // session_id -> session
  const perms = new Map();    // perm id -> { res, timer, sid }
  const waits = new Map();    // session_id -> { res, timer }

  const reply = (res, obj) => { try { res.writeHead(200, { 'content-type': 'application/json' }); res.end(obj ? JSON.stringify(obj) : ''); } catch {} };
  const base = (p) => (p ? String(p).split(/[\\/]/).filter(Boolean).pop() : '');

  function push() {
    const now = Date.now();
    for (const [k, s] of sessions) {
      if (now - s.updated > 4 * 3600e3) sessions.delete(k);
      else if (s.state === 'working' && now - s.updated > 15 * 60e3) s.state = 'idle';
    }
    send('cc', [...sessions.values()].sort((a, b) => b.updated - a.updated).slice(0, 8)
      .map((s) => ({ ...s, canReply: waits.has(s.id) })));
  }
  setInterval(push, 60e3);

  function toolInfo(name, inp) {
    inp = inp || {};
    const verbs = { Bash: 'Running', PowerShell: 'Running', Edit: 'Editing', MultiEdit: 'Editing', Write: 'Writing', Read: 'Reading',
      NotebookEdit: 'Editing', Grep: 'Searching', Glob: 'Searching', WebFetch: 'Reading web', WebSearch: 'Searching web', Agent: 'Delegating', Task: 'Delegating' };
    let detail = '';
    if (inp.file_path || inp.notebook_path) detail = base(inp.file_path || inp.notebook_path);
    else if (inp.description) detail = inp.description;
    else if (inp.command) detail = inp.command;
    else if (inp.pattern) detail = inp.pattern;
    else if (inp.query) detail = inp.query;
    else if (inp.url) { try { detail = new URL(inp.url).host; } catch { detail = inp.url; } }
    const mcp = /^mcp__/.test(name || '') ? name.split('__').slice(1).join(' · ') : '';
    return { tool: verbs[name] || mcp || name || 'Working', detail: String(detail).replace(/\s+/g, ' ').slice(0, 120) };
  }
  function permDetail(inp) {
    inp = inp || {};
    if (inp.command) return String(inp.command);
    if (inp.file_path) return String(inp.file_path);
    if (inp.url) return String(inp.url);
    try { return JSON.stringify(inp).slice(0, 400); } catch { return ''; }
  }

  function session(j) {
    const sid = String(j.session_id || 'unknown');
    let s = sessions.get(sid);
    if (!s) { s = { id: sid, project: 'Claude', state: 'idle', tool: '', detail: '', prompt: '', message: '', perm: null, updated: Date.now() }; sessions.set(sid, s); }
    if (j.cwd) s.project = base(j.cwd) || s.project;
    s.updated = Date.now();
    return s;
  }

  // let go of any permission prompt still showing for a session (answered in the terminal, or moved on)
  function clearPerms(sid) {
    for (const [id, p] of perms) if (p.sid === sid) { clearTimeout(p.timer); perms.delete(id); reply(p.res); }
    const s = sessions.get(sid); if (s) s.perm = null;
  }
  function releaseWait(sid) { const w = waits.get(sid); if (w) { clearTimeout(w.timer); waits.delete(sid); reply(w.res, {}); } }

  function onEvent(j, res) {
    const s = session(j);
    let evt = null;
    switch (j.hook_event_name) {
      case 'UserPromptSubmit':
        releaseWait(s.id); clearPerms(s.id);
        Object.assign(s, { state: 'working', prompt: String(j.prompt || '').slice(0, 600), message: '', tool: 'Thinking', detail: '' });
        break;
      case 'PreToolUse':
        s.state = 'working'; Object.assign(s, toolInfo(j.tool_name, j.tool_input));
        break;
      case 'PostToolUse': case 'PostToolUseFailure':
        clearPerms(s.id); Object.assign(s, { state: 'working', tool: 'Thinking', detail: '' });
        break;
      case 'PermissionRequest':
        return onPermission(s, j, res);
      case 'Stop':
        clearPerms(s.id);
        Object.assign(s, { state: 'done', tool: '', detail: '', message: String(j.last_assistant_message || '').slice(0, 6000) });
        evt = { type: 'done', id: s.id };
        break;
      case 'StopFailure':
        clearPerms(s.id);
        Object.assign(s, { state: 'error', tool: '', detail: '', message: String(j.error || j.message || 'Claude stopped because of an error.').slice(0, 600) });
        evt = { type: 'error', id: s.id };
        break;
      case 'SessionEnd':
        clearPerms(s.id); releaseWait(s.id); sessions.delete(s.id);
        break;
    }
    reply(res); push();
    if (evt) { reveal(); send('cc-event', evt); }
  }

  function onPermission(s, j, res) {
    // questions and plan approval need answers only the terminal can give
    if (['AskUserQuestion', 'ExitPlanMode'].includes(j.tool_name)) { reply(res); return; }
    const id = crypto.randomBytes(6).toString('hex');
    const info = toolInfo(j.tool_name, j.tool_input);
    s.state = 'permission';
    s.perm = { id, tool: /^mcp__/.test(j.tool_name || '') ? info.tool : j.tool_name, detail: permDetail(j.tool_input).slice(0, 400) };
    const timer = setTimeout(() => decide(id, null), PERM_HOLD_MS);
    perms.set(id, { res, timer, sid: s.id });
    res.on('close', () => { if (perms.has(id)) { clearTimeout(timer); perms.delete(id); if (s.perm && s.perm.id === id) { s.perm = null; s.state = 'working'; } push(); } });
    push();
    reveal(); send('cc-event', { type: 'perm', id: s.id });
  }

  function decide(id, decision) {
    const p = perms.get(id);
    if (!p) return false;
    clearTimeout(p.timer); perms.delete(id);
    reply(p.res, decision ? { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision:
      decision === 'allow' ? { behavior: 'allow' } : { behavior: 'deny', message: 'The user denied this from the Dynamic Island.' } } } : null);
    const s = sessions.get(p.sid);
    if (s && s.perm && s.perm.id === id) { s.perm = null; s.state = 'working'; if (decision === 'allow') s.tool = 'Working'; }
    push();
    return true;
  }

  function onWait(j, res) {
    const sid = String(j.session_id || '');
    if (!sid) return reply(res, {});
    releaseWait(sid);
    const timer = setTimeout(() => releaseWait(sid), REPLY_HOLD_MS);
    waits.set(sid, { res, timer });
    res.on('close', () => { const w = waits.get(sid); if (w && w.res === res) { clearTimeout(w.timer); waits.delete(sid); push(); } });
    push();
  }

  function sendReply(sid, text) {
    const w = waits.get(sid);
    text = String(text || '').trim();
    if (!w || !text) return false;
    clearTimeout(w.timer); waits.delete(sid);
    reply(w.res, { reply: text });
    const s = sessions.get(sid);
    if (s) Object.assign(s, { state: 'working', prompt: text.slice(0, 600), message: '', tool: 'Thinking', detail: '', updated: Date.now() });
    push();
    return true;
  }

  // ---- local-only HTTP server ----
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST' || req.headers['x-island-token'] !== token) { res.writeHead(403); res.end(); return; }
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 4e6) req.destroy(); });
    req.on('end', () => {
      let j;
      try { j = JSON.parse(body || '{}'); } catch { return reply(res); }
      if (req.url.startsWith('/island-hook')) onEvent(j, res);
      else if (req.url.startsWith('/island-wait')) onWait(j, res);
      else reply(res);
    });
  });
  server.requestTimeout = 0; server.headersTimeout = 10e3;
  server.on('error', () => {});
  server.listen(PORT, '127.0.0.1');

  // ---- add / remove our hooks in Claude Code's user settings (other hooks are left untouched) ----
  const replyScript = path.join(__dirname, 'island-reply.cjs');
  const ours = (h) => String((h && h.url) || '').includes(`:${PORT}/island-hook`) || String((h && h.command) || '').includes('island-reply.cjs');
  function installHooks(on) {
    let raw = '', cfg = {};
    try { raw = fs.readFileSync(CC_SETTINGS, 'utf8'); } catch {}
    if (raw.trim()) { try { cfg = JSON.parse(raw); } catch { return { ok: false, error: 'Could not read ~/.claude/settings.json' }; } }
    const hooks = cfg.hooks && typeof cfg.hooks === 'object' ? cfg.hooks : {};
    for (const ev of Object.keys(hooks)) {
      if (!Array.isArray(hooks[ev])) continue;
      hooks[ev] = hooks[ev].map((g) => {
        if (!g || !Array.isArray(g.hooks) || !g.hooks.some(ours)) return g;
        const left = g.hooks.filter((h) => !ours(h));
        return left.length ? { ...g, hooks: left } : null;
      }).filter(Boolean);
      if (!hooks[ev].length) delete hooks[ev];
    }
    if (on) {
      for (const ev of EVENTS) {
        (hooks[ev] = hooks[ev] || []).push({ hooks: [{ type: 'http', url: `http://127.0.0.1:${PORT}/island-hook`,
          timeout: ev === 'PermissionRequest' ? Math.ceil(PERM_HOLD_MS / 1000) + 10 : 2, headers: { 'X-Island-Token': token } }] });
      }
      hooks.Stop.push({ hooks: [{ type: 'command', command: `node "${replyScript}" ${token}`, asyncRewake: true, timeout: Math.ceil(REPLY_HOLD_MS / 1000) + 60 }] });
    }
    if (Object.keys(hooks).length) cfg.hooks = hooks; else delete cfg.hooks;
    const out = JSON.stringify(cfg, null, 2) + '\n';
    if (out.trim() === raw.trim()) return { ok: true, changed: false };
    try {
      fs.mkdirSync(path.dirname(CC_SETTINGS), { recursive: true });
      const backup = CC_SETTINGS + '.island-backup';
      if (raw && !fs.existsSync(backup)) fs.writeFileSync(backup, raw);
      fs.writeFileSync(CC_SETTINGS, out);
      return { ok: true, changed: true };
    } catch (e) { return { ok: false, error: e.message }; }
  }

  return {
    installHooks, decide, sendReply, push,
    close() { for (const id of [...perms.keys()]) decide(id, null); for (const sid of [...waits.keys()]) releaseWait(sid); try { server.close(); } catch {} },
  };
};

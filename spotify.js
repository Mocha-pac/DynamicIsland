// Spotify Web API for the island: sign-in (PKCE, no client secret), search, liked songs, playlists, like/unlike, play.
// Tokens are stored only on this PC in the app's data folder and are only sent to Spotify.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { shell } = require('electron');

const PORT = 47831;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const SCOPES = ['user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing',
  'user-library-read', 'user-library-modify', 'playlist-read-private', 'playlist-read-collaborative'].join(' ');
const API = 'https://api.spotify.com/v1';

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = function createSpotify({ userData }) {
  const file = path.join(userData, 'spotify.json');
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const save = () => { try { fs.writeFileSync(file, JSON.stringify(cfg)); } catch {} };

  const status = () => ({ clientId: cfg.clientId || '', connected: !!cfg.refresh, user: cfg.user || '', redirect: REDIRECT });

  // ---------- tokens ----------
  async function tokenRequest(params) {
    const r = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(j.error_description || j.error || `Spotify sign-in failed (${r.status})`);
      e.code = j.error; throw e;
    }
    return j;
  }
  function storeToken(t) {
    cfg.access = t.access_token;
    cfg.expires = Date.now() + (t.expires_in || 3600) * 1000 - 60e3;
    if (t.refresh_token) cfg.refresh = t.refresh_token; // refresh tokens rotate with PKCE
    save();
  }
  let refreshing = null;
  async function token(force) {
    if (!cfg.refresh) { const e = new Error('Spotify is not connected'); e.code = 'NOT_CONNECTED'; throw e; }
    if (!force && cfg.access && Date.now() < cfg.expires) return cfg.access;
    if (!refreshing) {
      refreshing = tokenRequest({ grant_type: 'refresh_token', refresh_token: cfg.refresh, client_id: cfg.clientId })
        .then(storeToken)
        .catch((e) => { if (e.code === 'invalid_grant' || e.code === 'invalid_client') { delete cfg.refresh; delete cfg.access; save(); e.code = 'NOT_CONNECTED'; } throw e; })
        .finally(() => { refreshing = null; });
    }
    await refreshing;
    return cfg.access;
  }

  async function api(method, p, { query, body } = {}, retried) {
    const url = new URL(API + p);
    if (query) for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
    const r = await fetch(url, {
      method,
      headers: { authorization: `Bearer ${await token()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 401 && !retried) { await token(true); return api(method, p, { query, body }, true); }
    if (r.status === 204 || r.status === 202) return null;
    const text = await r.text();
    let j = null; try { j = text ? JSON.parse(text) : null; } catch {}
    if (!r.ok) {
      const err = (j && j.error) || {};
      const e = new Error(err.message || `Spotify error ${r.status}`);
      e.status = r.status; e.reason = err.reason || '';
      if (r.status === 429) e.message = 'Spotify is rate-limiting requests. Try again in a moment.';
      throw e;
    }
    return j;
  }

  // ---------- sign-in ----------
  let authServer = null;
  const closeAuth = () => { if (authServer) { try { authServer.close(); } catch {} authServer = null; } };
  const page = (ok, msg) => `<!doctype html><meta charset="utf-8"><title>Dynamic Island</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0b0a10;color:#fff;font:16px system-ui">
<div style="text-align:center"><div style="font-size:42px">${ok ? '✓' : '⚠'}</div><h2 style="margin:8px 0">${ok ? 'Spotify is connected' : 'Could not connect Spotify'}</h2>
<p style="color:#aaa">${msg.replace(/[<>&]/g, '')}</p></div></body>`;

  function connect(clientId) {
    clientId = String(clientId || cfg.clientId || '').trim();
    if (!/^[0-9a-f]{32}$/i.test(clientId)) return Promise.resolve({ ok: false, error: 'That Client ID does not look right. It is 32 letters and numbers.' });
    if (clientId !== cfg.clientId) { cfg = { clientId }; save(); }
    const verifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const state = b64url(crypto.randomBytes(12));
    const auth = new URL('https://accounts.spotify.com/authorize');
    for (const [k, v] of Object.entries({ client_id: clientId, response_type: 'code', redirect_uri: REDIRECT, scope: SCOPES,
      code_challenge_method: 'S256', code_challenge: challenge, state })) auth.searchParams.set(k, v);

    return new Promise((resolve) => {
      closeAuth();
      let timer = null;
      const finish = (res, out) => {
        if (res) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(page(out.ok, out.ok ? 'You can close this tab and go back to the island.' : out.error)); }
        clearTimeout(timer); closeAuth(); resolve(out);
      };
      authServer = http.createServer(async (req, res) => {
        const u = new URL(req.url, REDIRECT);
        if (u.pathname !== '/callback') { res.writeHead(404); res.end(); return; }
        if (u.searchParams.get('state') !== state) return finish(res, { ok: false, error: 'The sign-in check did not match. Please try again.' });
        const err = u.searchParams.get('error');
        if (err) return finish(res, { ok: false, error: err === 'access_denied' ? 'The Spotify sign-in was cancelled.' : `Spotify said: ${err}` });
        try {
          storeToken(await tokenRequest({ grant_type: 'authorization_code', code: u.searchParams.get('code') || '', redirect_uri: REDIRECT,
            client_id: clientId, code_verifier: verifier }));
          try { const me = await api('GET', '/me'); cfg.user = me.display_name || me.id || ''; save(); } catch {}
          finish(res, { ok: true });
        } catch (e) {
          finish(res, { ok: false, error: /redirect/i.test(e.message) ? `The Redirect URI in your Spotify app must be exactly ${REDIRECT}` : e.message });
        }
      });
      authServer.on('error', () => finish(null, { ok: false, error: `Port ${PORT} is busy, so the sign-in cannot finish. Close other copies of the island and try again.` }));
      authServer.listen(PORT, '127.0.0.1', () => shell.openExternal(auth.toString()));
      timer = setTimeout(() => finish(null, { ok: false, error: 'The sign-in timed out. Please try again.' }), 5 * 60e3);
    });
  }
  function disconnect() { cfg = { clientId: cfg.clientId }; save(); return status(); }

  // ---------- data ----------
  const img = (images, small) => { if (!images || !images.length) return ''; const s = [...images].sort((a, b) => (a.width || 0) - (b.width || 0)); return (small ? s.find((i) => (i.width || 0) >= 60) || s[s.length - 1] : s[s.length - 1]).url; };
  const trackOut = (t) => t && ({ uri: t.uri, id: t.id, name: t.name, artists: (t.artists || []).map((a) => a.name).join(', '), art: img(t.album && t.album.images, false),
    album: t.album ? t.album.name : '', img: img(t.album && t.album.images, true), duration: Math.round((t.duration_ms || 0) / 1000) });

  async function contains(uris) {
    if (!uris.length) return [];
    const r = await api('GET', '/me/library/contains', { query: { uris: uris.join(',') } });
    return Array.isArray(r) ? r : [];
  }

  async function now() {
    const r = await api('GET', '/me/player', { query: { additional_types: 'track,episode' } });
    if (!r || !r.item) return { item: null, playing: false, device: r && r.device ? r.device.name : '' };
    const t = r.item.type === 'track' ? trackOut(r.item) : { uri: r.item.uri, id: r.item.id, name: r.item.name, artists: r.item.show ? r.item.show.name : '', img: img(r.item.images, true) };
    let liked = false;
    try { liked = !!(await contains([t.uri]))[0]; } catch {}
    return { item: { ...t, liked }, playing: !!r.is_playing, device: r.device ? r.device.name : '', shuffle: !!r.shuffle_state, repeat: r.repeat_state || 'off' };
  }

  // searches the whole Spotify catalogue; Spotify returns at most 10 per page
  async function search(arg) {
    const q = String((arg && arg.q) || arg || '').trim(), offset = (arg && arg.offset) || 0;
    if (!q) return { tracks: [] };
    const r = await api('GET', '/search', { query: { q, type: 'track', limit: 10, offset } });
    const tracks = ((r && r.tracks && r.tracks.items) || []).filter(Boolean).map(trackOut);
    let liked = [];
    try { liked = await contains(tracks.map((t) => t.uri)); } catch {}
    tracks.forEach((t, i) => { t.liked = !!liked[i]; });
    return { tracks, more: !!(r && r.tracks && r.tracks.next) && offset < 90 };
  }

  async function likedSongs() {
    const r = await api('GET', '/me/tracks', { query: { limit: 40 } });
    return { tracks: ((r && r.items) || []).map((x) => x && trackOut(x.track)).filter(Boolean).map((t) => ({ ...t, liked: true })), total: (r && r.total) || 0 };
  }

  async function playlists() {
    const r = await api('GET', '/me/playlists', { query: { limit: 40 } });
    return { playlists: ((r && r.items) || []).filter(Boolean).map((p) => ({ uri: p.uri, name: p.name, img: img(p.images, true),
      owner: p.owner ? p.owner.display_name || '' : '', count: (p.items && p.items.total) || (p.tracks && p.tracks.total) || 0 })) };
  }

  async function like(uri, on) {
    await api(on ? 'PUT' : 'DELETE', '/me/library', { query: { uris: uri } });
    return { liked: !!on };
  }

  // play tracks or a playlist; wakes up the Spotify app on this PC if nothing is active
  async function play(opts) {
    const body = opts.context ? { context_uri: opts.context, ...(opts.offset ? { offset: { uri: opts.offset } } : {}) } : { uris: (opts.uris || []).slice(0, 50) };
    const tryPlay = (device_id) => api('PUT', '/me/player/play', { query: { device_id }, body });
    try { await tryPlay(); return { ok: true }; } catch (e) {
      if (e.status === 403) return { ok: false, error: e.reason === 'PREMIUM_REQUIRED' ? 'Playing from the island needs Spotify Premium.' : e.message };
      if (e.status !== 404) return { ok: false, error: e.message };
    }
    // no active device: pick one, opening Spotify on this PC if needed
    const pick = async () => {
      const d = ((await api('GET', '/me/player/devices')) || {}).devices || [];
      return d.find((x) => x.type === 'Computer' && !x.is_restricted) || d.find((x) => !x.is_restricted);
    };
    let dev = await pick().catch(() => null);
    if (!dev) {
      shell.openExternal('spotify:');
      for (let i = 0; i < 10 && !dev; i++) { await sleep(1200); dev = await pick().catch(() => null); }
    }
    if (!dev) return { ok: false, error: 'Open Spotify on any device, then try again.' };
    try { await tryPlay(dev.id); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
  }

  async function control(cmd) {
    if (cmd === 'shuffle-on' || cmd === 'shuffle-off') await api('PUT', '/me/player/shuffle', { query: { state: cmd === 'shuffle-on' } });
    else if (/^repeat-(off|context|track)$/.test(cmd)) await api('PUT', '/me/player/repeat', { query: { state: cmd.slice(7) } });
    return { ok: true };
  }

  // one entry point for the renderer; errors come back as { error, notConnected }
  async function call(action, arg) {
    try {
      switch (action) {
        case 'status': return status();
        case 'connect': { const r = await connect(arg); return { ...r, ...status() }; }
        case 'disconnect': return disconnect();
        case 'now': return await now();
        case 'search': return await search(arg);
        case 'liked': return await likedSongs();
        case 'playlists': return await playlists();
        case 'like': return await like(arg.uri, arg.on);
        case 'play': return await play(arg || {});
        case 'control': return await control(arg);
        case 'open': if (/^spotify:[\w:]+$/.test(arg)) shell.openExternal(arg); return { ok: true };
        default: return { error: 'unknown action' };
      }
    } catch (e) {
      return { error: e.message, notConnected: e.code === 'NOT_CONNECTED' };
    }
  }

  return { call, close: closeAuth };
};

// Connexion au serveur, cache local, file d'attente hors ligne, WebSocket.
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { emptyState, apply, NOTIFY_TYPES } from '../shared/reducer.js';
import { log } from './log.js';
import { uid } from './ui.js';

export const isNative = Capacitor.isNativePlatform();
export const BASE = isNative ? (localStorage.getItem('genepi.server') || 'https://genepi.kianouch.com') : '';

const LS = {
  get: (k, d) => { try { const v = localStorage.getItem('genepi.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('genepi.' + k, JSON.stringify(v)); } catch (e) { log('warn', 'localStorage plein', e); } }
};

export const session = LS.get('session', null); // {token, user}
export const store = Object.assign({
  state: emptyState(), positions: {}, users: [], settings: {}, me: session?.user, bulletin: null, offset: 0, online: false, vapidPublicKey: null
}, LS.get('cache', {}));
store.state = Object.assign(emptyState(), store.state);
let queue = LS.get('queue', []);
let lastNotified = LS.get('lastNotified', 0);

const listeners = new Set();
export const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));
let renderPending = false;
function changed() {
  if (renderPending) return;
  renderPending = true;
  requestAnimationFrame(() => {
    renderPending = false;
    for (const fn of listeners) { try { fn(); } catch (e) { log('error', 'rendu', e); } }
  });
  saveCache();
}
let cacheTimer;
function saveCache() {
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(() => {
    const { online, ...rest } = store;
    LS.set('cache', rest);
  }, 400);
}

const eventHandlers = new Set();
export const onEvent = (fn) => eventHandlers.add(fn);
function maybeNotify(seq, op) {
  if (!NOTIFY_TYPES.has(op.type) || seq <= lastNotified) return;
  lastNotified = seq; LS.set('lastNotified', seq);
  const d = op.data;
  if (d.by === store.me || (op.type === 'sos.add' && d.user === store.me)) return;
  for (const fn of eventHandlers) { try { fn(op); } catch (e) { log('error', 'notif', e); } }
}

export const serverNow = () => Date.now() + (store.offset || 0);
export const nameOf = (id) => store.users.find((u) => u.id === id)?.name || id;
export const userOf = (id) => store.users.find((u) => u.id === id);

export async function req(path, { method = 'GET', body, raw, headers = {} } = {}) {
  const h = { 'X-App-Version': `${__APP_VERSION__}-${isNative ? 'android' : 'web'}`, ...headers };
  if (session?.token) h.Authorization = 'Bearer ' + session.token;
  if (body !== undefined && !raw) h['Content-Type'] = 'application/json';
  const r = await fetch(BASE + path, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && session) { log('warn', 'session expirée'); logout(); }
  if (!r.ok) throw Object.assign(new Error(j.error || 'HTTP ' + r.status), { status: r.status });
  return j;
}

export async function login(user, code) {
  const j = await req('/api/login', { method: 'POST', body: { user, code } });
  LS.set('session', { token: j.token, user: j.user });
  LS.set('lastNotified', 1e12); // pas de rafale de vieilles notifs au premier lancement
  location.reload();
}
export function logout() {
  localStorage.removeItem('genepi.session');
  localStorage.removeItem('genepi.cache');
  location.reload();
}

// ---------- Ops ----------
export function dispatch(type, data) {
  const op = { opId: uid(), type, data };
  apply(store.state, op);
  queue.push(op); LS.set('queue', queue);
  changed();
  flush();
  return op;
}
export const pendingCount = () => queue.length;

let flushing = false;
export async function flush() {
  if (flushing || !queue.length || !session) return;
  flushing = true;
  try {
    const batch = queue.slice(0, 50);
    await req('/api/ops', { method: 'POST', body: { ops: batch } });
    const sent = new Set(batch.map((o) => o.opId));
    queue = queue.filter((o) => !sent.has(o.opId)); LS.set('queue', queue);
    changed();
    if (queue.length) setTimeout(flush, 100);
  } catch (e) {
    log('warn', 'file hors ligne, on réessaiera', e.message);
  } finally { flushing = false; }
}

// ---------- Synchro complète ----------
export async function refresh() {
  if (!session) return;
  const j = await req('/api/state');
  const state = Object.assign(emptyState(), j.state);
  for (const op of queue) apply(state, op); // ce qui n'est pas encore parti reste visible
  if (lastNotified > j.state.seq) { lastNotified = j.state.seq; LS.set('lastNotified', lastNotified); }
  Object.assign(store, { state, positions: j.positions, users: j.users, settings: j.settings, me: j.me, bulletin: j.bulletin, vapidPublicKey: j.vapidPublicKey, serverVersion: j.version });
  if (!store.offset) store.offset = j.serverTime - Date.now();
  changed();
}

// ---------- WebSocket ----------
let ws, wsRetry = 1000;
export function connect() {
  if (!session) return;
  const url = (BASE || location.origin).replace(/^http/, 'ws') + '/ws?t=' + encodeURIComponent(session.token) + '&v=' + encodeURIComponent(`${__APP_VERSION__}-${isNative ? 'android' : 'web'}`);
  try { ws = new WebSocket(url); } catch (e) { log('warn', 'ws', e); return retry(); }
  ws.onopen = async () => {
    wsRetry = 1000; store.online = true; changed();
    syncClock();
    try { await refresh(); } catch (e) { log('warn', 'refresh', e.message); }
    flush();
  };
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.type === 'op') {
      apply(store.state, m.op);
      store.state.seq = Math.max(store.state.seq, m.seq);
      maybeNotify(m.seq, m.op);
      changed();
    } else if (m.type === 'pos') {
      store.positions[m.user] = m.p; changed();
    } else if (m.type === 'bulletin') {
      store.bulletin = m.bulletin; changed();
    } else if (m.type === 'time') {
      clockSamples.push({ rtt: Date.now() - m.t0, off: m.ts - (m.t0 + (Date.now() - m.t0) / 2) });
    }
  };
  ws.onclose = () => { store.online = false; changed(); retry(); };
  ws.onerror = () => {};
}
function retry() {
  setTimeout(connect, wsRetry);
  wsRetry = Math.min(wsRetry * 2, 30000);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (!ws || ws.readyState > 1)) { wsRetry = 500; connect(); }
});
window.addEventListener('online', () => { flush(); if (!ws || ws.readyState > 1) connect(); });

// Horloge alignée sur le serveur (pour le compte à rebours des tournées) : on garde la mesure au plus petit aller-retour.
let clockSamples = [];
function syncClock() {
  clockSamples = [];
  let n = 0;
  const tick = () => {
    if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'time', t0: Date.now() }));
    if (++n < 6) setTimeout(tick, 300);
    else setTimeout(() => {
      if (!clockSamples.length) return;
      const best = clockSamples.sort((a, b) => a.rtt - b.rtt)[0];
      store.offset = best.off;
      log('info', `horloge : décalage ${Math.round(best.off)} ms, aller-retour ${best.rtt} ms`);
    }, 1000);
  };
  tick();
}

// ---------- Position ----------
export async function sendPosition(p) {
  try {
    const body = { ...p, since: lastNotified };
    let j;
    if (isNative) {
      // HTTP natif : continue de marcher quand l'appli est en arrière-plan (le WebView, lui, est bridé).
      const r = await CapacitorHttp.post({ url: BASE + '/api/pos', headers: { Authorization: 'Bearer ' + session.token, 'Content-Type': 'application/json', 'X-App-Version': `${__APP_VERSION__}-android` }, data: body });
      if (r.status >= 400) throw new Error('HTTP ' + r.status);
      j = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
    } else j = await req('/api/pos', { method: 'POST', body });
    store.positions[store.me] = { lat: p.lat, lon: p.lon, acc: p.acc, ts: p.ts };
    for (const e of j.events || []) { apply(store.state, e.op); maybeNotify(e.seq, e.op); }
    changed();
    return true;
  } catch (e) {
    log('warn', 'position non envoyée', e.message);
    return false;
  }
}

export async function uploadPhoto(tourneeId, blob) {
  for (let i = 0; i < 5; i++) {
    try {
      return await req('/api/photo?tournee=' + encodeURIComponent(tourneeId), { method: 'POST', raw: blob, headers: { 'Content-Type': 'image/jpeg' } });
    } catch (e) {
      log('warn', 'photo, essai ' + (i + 1), e.message);
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  throw new Error('photo non envoyée');
}

export const photoUrl = (file) => `${BASE}/api/photos/${file}?t=${encodeURIComponent(session?.token || '')}`;
export { LS };

// Connexion au serveur, cache local, file d'attente hors ligne, WebSocket.
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { emptyState, apply, NOTIFY_TYPES } from '../shared/reducer.js';
import { log } from './log.js';
import { uid } from './ui.js';

export const isNative = Capacitor.isNativePlatform();
export const PLATFORM = isNative ? Capacitor.getPlatform() : 'web'; // android | ios | web
// La même personne a aussi l'appli native (iPhone : native pour le GPS + web app pour les push) :
// la web app ne fait alors pas de GPS en doublon.
// Nom de l'appareil où tourne l'appli native de ce compte (pour les messages).
export const nativeName = () => ({ android: 'ton appli Android', ios: 'ton appli iPhone' })[store.nativePlat?.[store.me]] || "l'appli de ton téléphone";
export const nativeActive = () => !isNative && (store.nativeSeen?.[store.me] || 0) > Date.now() - 36 * 3600e3;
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
store.lastSync = LS.get('lastSync', 0);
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
// Cache local : écrit au plus toutes les 1,5 s (les positions arrivent en continu), et tout de suite quand l'appli passe en fond.
let cacheTimer = null;
function writeCache() {
  clearTimeout(cacheTimer); cacheTimer = null;
  const { online, ...rest } = store;
  LS.set('cache', rest);
}
function saveCache() {
  if (!cacheTimer) cacheTimer = setTimeout(writeCache, 1500);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && cacheTimer) writeCache(); });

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
// Les vraies personnes (le serveur marque la voiture, l'appart… avec device) : comptes, Génépi, classements, Loto.
export const people = () => (store.users || []).filter((u) => !u.device);
export const nameOf = (id) => store.users.find((u) => u.id === id)?.name || id;
export const userOf = (id) => store.users.find((u) => u.id === id);

export async function req(path, { method = 'GET', body, raw, headers = {} } = {}) {
  const h = { 'X-App-Version': `${__APP_VERSION__}-${PLATFORM}`, ...headers };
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
let onLogout = null;
export const beforeLogout = (fn) => { onLogout = fn; };
export async function logout() {
  try { await onLogout?.(); } catch (e) { log('warn', 'déconnexion', e.message); }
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
// Dernier échange réussi avec le serveur (affiché sur le radar).
export function markSync() { store.lastSync = Date.now(); LS.set('lastSync', store.lastSync); }

let flushing = false;
export async function flush() {
  if (flushing || !queue.length || !session) return;
  flushing = true;
  try {
    const batch = queue.slice(0, 50);
    await req('/api/ops', { method: 'POST', body: { ops: batch } });
    const sent = new Set(batch.map((o) => o.opId));
    queue = queue.filter((o) => !sent.has(o.opId)); LS.set('queue', queue);
    markSync();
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
  Object.assign(store, { state, positions: j.positions, users: j.users, settings: j.settings, me: j.me, pushOn: !!j.pushOn, nativeSeen: j.nativeSeen || {}, nativePlat: j.nativePlat || {}, bulletin: j.bulletin, vapidPublicKey: j.vapidPublicKey, serverVersion: j.version, tricount: j.tricount || null });
  if (!store.offset) store.offset = j.serverTime - Date.now();
  markSync();
  changed();
}

// ---------- WebSocket ----------
let ws, wsRetry = 1000;
export function connect() {
  if (!session) return;
  const url = (BASE || location.origin).replace(/^http/, 'ws') + '/ws';
  try { ws = new WebSocket(url); } catch (e) { log('warn', 'ws', e); return retry(); }
  ws.onopen = async () => {
    ws.send(JSON.stringify({ type: 'auth', t: session.token, v: `${__APP_VERSION__}-${PLATFORM}` }));
    wsRetry = 1000; store.online = true; changed();
    syncClock();
    try { await refresh(); } catch (e) { log('warn', 'refresh', e.message); }
    flush();
    setTimeout(flushPhotos, 1500); // après les ops : la tournée doit exister côté serveur
  };
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    markSync();
    if (m.type === 'op') {
      apply(store.state, m.op);
      store.state.seq = Math.max(store.state.seq, m.seq);
      maybeNotify(m.seq, m.op);
      changed();
    } else if (m.type === 'pos') {
      store.positions[m.user] = m.p; changed();
    } else if (m.type === 'positions.reset') {
      store.positions = {}; changed();
    } else if (m.type === 'tricount') {
      store.tricount = m.tricount; changed();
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
      const r = await CapacitorHttp.post({ url: BASE + '/api/pos', headers: { Authorization: 'Bearer ' + session.token, 'Content-Type': 'application/json', 'X-App-Version': `${__APP_VERSION__}-${PLATFORM}` }, data: body });
      if (r.status >= 400) throw new Error('HTTP ' + r.status);
      j = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
    } else j = await req('/api/pos', { method: 'POST', body });
    store.positions[store.me] = { lat: p.lat, lon: p.lon, acc: p.acc, ts: p.ts };
    for (const e of j.events || []) { apply(store.state, e.op); maybeNotify(e.seq, e.op); }
    markSync();
    changed();
    return true;
  } catch (e) {
    log('warn', 'position non envoyée', e.message);
    return false;
  }
}

// ---------- Photos de tournée : file d'attente persistante (IndexedDB) jusqu'à l'envoi réussi ----------
const idb = () => new Promise((res, rej) => {
  const r = indexedDB.open('genepi', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'key' });
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function photoStore(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction('photos', mode);
    const out = fn(tx.objectStore('photos'));
    tx.oncomplete = () => res(out?.result);
    tx.onerror = () => rej(tx.error);
  });
}
let photoPending = 0;
export const pendingPhotos = () => photoPending;
async function countPhotos() {
  const before = photoPending;
  try { photoPending = await photoStore('readonly', (st) => st.count()); } catch { photoPending = 0; }
  if (photoPending !== before) changed(); // sinon on redessinait tout l'écran toutes les 30 s
}
export async function uploadPhoto(tourneeId, blob) {
  const key = `${tourneeId}_${session?.user}`;
  try { await photoStore('readwrite', (st) => st.put({ key, tourneeId, blob, ts: Date.now() })); }
  catch (e) { log('warn', 'photo : stockage local impossible', e.message); return sendPhoto(tourneeId, blob); }
  await countPhotos();
  flushPhotos();
}
const sendPhoto = (tourneeId, blob) => req('/api/photo?tournee=' + encodeURIComponent(tourneeId), { method: 'POST', raw: blob, headers: { 'Content-Type': 'image/jpeg' } });
let photoFlushing = false;
export async function flushPhotos() {
  if (photoFlushing || !session || !('indexedDB' in window)) return;
  photoFlushing = true;
  try {
    const all = (await photoStore('readonly', (st) => st.getAll())) || [];
    for (const p of all) {
      // Tournée supprimée entre-temps : la photo n'a plus de raison d'attendre.
      if (!store.state.tournees.some((t) => t.id === p.tourneeId) && Date.now() - p.ts > 10 * 60e3) {
        await photoStore('readwrite', (st) => st.delete(p.key));
        continue;
      }
      try {
        await sendPhoto(p.tourneeId, p.blob);
        await photoStore('readwrite', (st) => st.delete(p.key));
        log('info', 'photo envoyée', p.key);
      } catch (e) {
        log('warn', 'photo en attente', e.message);
        break; // pas de réseau (ou tournée pas encore arrivée sur le serveur) : on retentera
      }
    }
  } catch (e) { log('warn', 'file photos', e.message); }
  finally { photoFlushing = false; await countPhotos(); }
}
setInterval(() => { if (photoPending) flushPhotos(); }, 30e3); // seulement s'il reste des photos à envoyer
window.addEventListener('online', () => flushPhotos());
setTimeout(flushPhotos, 3000);

// Images protégées : chargées avec le jeton dans l'en-tête (jamais dans l'adresse, qui finit dans les logs),
// puis servies à la page en URL locale (blob:). Gardées en mémoire pour ne pas les retélécharger.
const blobCache = new Map();
export function authedUrl(path) {
  if (!blobCache.has(path)) {
    const p = fetch(BASE + path, { headers: { Authorization: 'Bearer ' + (session?.token || '') } })
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
      .then((b) => URL.createObjectURL(b));
    p.catch(() => blobCache.delete(path)); // réessaiera plus tard
    blobCache.set(path, p);
  }
  return blobCache.get(path);
}
export const photoUrl = (file) => authedUrl(`/api/photos/${encodeURIComponent(file)}`);
export { LS };

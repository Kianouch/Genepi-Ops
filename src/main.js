import './log.js';
import './style.css';
import { h, sheet, toast, ago } from './ui.js';
import { session, store, subscribe, connect, refresh, flush, login, req, onEvent, dispatch, pendingCount, nameOf, isNative, serverNow } from './api.js';
import { setupNotifications, notifyOp, checkUpdate, scheduleMorning, scheduleLoto, onResume, APP_VERSION, enableWebPush } from './native.js';
import { log } from './log.js';
import * as radar from './views/radar.js';
import * as comptes from './views/comptes.js';
import * as genepi from './views/genepi.js';
import * as bulletin from './views/bulletin.js';
import * as plus from './views/plus.js';
import { watchAchievements } from './achievements-ui.js';

log('info', `démarrage v${APP_VERSION} ${isNative ? 'android' : 'web'}`);
const app = document.getElementById('app');

if (!isNative && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch((e) => log('warn', 'sw', e));

async function showLogin() {
  const box = h('div', { class: 'login' }, h('h1', {}, '🥃 Génépi Ops'), h('p', {}, 'Chargement…'));
  app.replaceChildren(box);
  let users = [];
  try { users = (await req('/api/config')).users; }
  catch (e) { box.replaceChildren(h('h1', {}, '🥃 Génépi Ops'), h('p', {}, 'Serveur injoignable : ' + e.message), h('button', { class: 'btn', onclick: () => location.reload() }, 'Réessayer')); return; }
  let who = null;
  const code = h('input', { placeholder: 'Ton code perso', type: 'password', autocapitalize: 'off', autocomplete: 'off' });
  const btns = h('div', { class: 'who' }, ...users.map((u) => h('button', { class: 'btn big', onclick: (e) => { who = u.id; btns.querySelectorAll('button').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); } }, `${u.emoji} ${u.name}`)));
  box.replaceChildren(
    h('h1', {}, '🥃 Génépi Ops'),
    h('p', {}, 'Qui es-tu ?'), btns, code,
    h('button', { class: 'btn huge', onclick: async () => {
      if (!who) return toast('Choisis qui tu es');
      try { await login(who, code.value.trim()); } catch (e) { toast(e.message); }
    } }, "C'est parti"),
    h('small', { class: 'muted' }, `v${APP_VERSION}`));
}

const TABS = [
  { id: 'radar', label: 'Radar', emoji: '🗺️', view: radar },
  { id: 'comptes', label: 'Comptes', emoji: '💶', view: comptes },
  { id: 'genepi', label: 'Génépi', emoji: '🥃', view: genepi },
  { id: 'bulletin', label: 'Bulletin', emoji: '☀️', view: bulletin },
  { id: 'plus', label: 'Plus', emoji: '⋯', view: plus }
];
let current = localStorage.getItem('genepi.tab') || 'radar';
// Mode plein soleil : fond clair très contrasté, gros textes et gros boutons (utilisables avec des gants).
if (localStorage.getItem('genepi.sun') === '1') document.body.classList.add('sun');
function toggleSun() {
  const on = document.body.classList.toggle('sun');
  localStorage.setItem('genepi.sun', on ? '1' : '0');
  toast(on ? '☀️ Mode plein soleil' : '🌙 Mode normal');
}
const panes = {};
// Seul l'onglet affiché est redessiné ; les autres le seront quand on les ouvre.
const dirty = new Set();
function render(id) { dirty.delete(id); TABS.find((t) => t.id === id).view.update(); }

function start() {
  const banner = h('div', { class: 'banners' });
  const status = h('span', { class: 'status' });
  const header = h('header', {},
    h('div', { class: 'title' }, '🥃 Génépi Ops', status),
    h('div', { class: 'row', style: { gap: '8px' } },
      h('button', { class: 'sun-btn', title: 'Mode plein soleil', onclick: toggleSun }, '☀️'),
      h('button', { class: 'sos', onclick: () => plus.openSOS() }, 'SOS')));
  const main = h('main', {});
  const nav = h('nav', {}, ...TABS.map((t) => h('button', { 'data-tab': t.id, onclick: () => select(t.id) }, h('span', {}, t.emoji), h('small', {}, t.label))));
  app.replaceChildren(header, banner, main, nav);

  for (const t of TABS) {
    panes[t.id] = h('section', { class: 'pane', hidden: true });
    main.append(panes[t.id]);
  }
  radar.mount(panes.radar);
  comptes.mount(panes.comptes);
  genepi.mount(panes.genepi);
  bulletin.mount(panes.bulletin);
  plus.mount(panes.plus, { onShowOnMap: (lat, lon) => { select('radar'); radar.focus(lat, lon); } });
  for (const t of TABS) dirty.add(t.id); // premier rendu depuis le cache local
  select(current);

  let lastLoto = null;
  let lastBulletin = null;
  let lastState = null, lastSeq = -1, lastPending = -1;
  subscribe(() => {
    for (const t of TABS) dirty.add(t.id);
    render(current);
    genepi.watchTournees();
    // Les achievements ne bougent qu'avec l'état partagé (pas à chaque position GPS reçue).
    if (store.state !== lastState || store.state.seq !== lastSeq || pendingCount() !== lastPending) {
      lastState = store.state; lastSeq = store.state.seq; lastPending = pendingCount();
      watchAchievements();
    }
    status.textContent = store.online ? '' : ' · hors ligne';
    renderBanners(banner);
    if (store.bulletin && store.bulletin.updated !== lastBulletin) { lastBulletin = store.bulletin.updated; scheduleMorning(store.bulletin); }
    const lk = JSON.stringify([store.settings.loto, store.pushOn]);
    if (store.settings.loto && lk !== lastLoto) { lastLoto = lk; scheduleLoto(); }
  });
  genepi.watchTournees(); // marque les vieilles tournées comme vues
  onEvent(notifyOp);

  setupNotifications();
  connect();
  refresh().catch((e) => log('warn', 'premier chargement', e.message));
  flush();
  checkUpdate();
  setTimeout(iphoneWebOnboarding, 2500);
  onResume(() => { refresh().catch(() => {}); flush(); });
  setInterval(() => { if (current === 'radar') radar.update(); else dirty.add('radar'); }, 60e3); // rafraîchit les "il y a X min"
}

function select(id) {
  current = id;
  localStorage.setItem('genepi.tab', id);
  for (const t of TABS) panes[t.id].hidden = t.id !== id;
  if (dirty.has(id)) render(id);
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === id));
  if (id === 'radar') radar.show();
  window.scrollTo(0, 0);
}

function renderBanners(el) {
  const now = serverNow();
  const active = [
    ...store.state.sos.filter((s) => !s.ack && now - s.ts < 6 * 3600e3).map((s) => ({ ...s, kind: 'sos', text: `🆘 SOS de ${nameOf(s.user)} (${ago(s.ts, now)})`, op: 'sos.ack' })),
    ...store.state.alerts.filter((a) => !a.ack && now - a.ts < 3 * 3600e3).map((a) => ({ ...a, kind: 'alert', text: `⚠️ ${nameOf(a.user)} ne bouge plus depuis 20 min (${ago(a.ts, now)})`, op: 'alert.ack' }))
  ];
  el.replaceChildren(...active.map((a) => h('div', { class: 'banner ' + a.kind },
    h('span', { class: 'grow', onclick: () => { if (a.lat) { select('radar'); radar.focus(a.lat, a.lon); } } }, a.text),
    h('button', { class: 'btn small', onclick: () => dispatch(a.op, { id: a.id, by: store.me }) }, 'OK, je gère'))));
}

if (!session) showLogin();
else start();

// iPhone (web app) : guider l'ajout à l'écran d'accueil puis l'activation des notifs.
// Sur l'iPhone du Poulain, la web app sert surtout à recevoir les push ; le GPS vient de l'appli native.
function iphoneWebOnboarding() {
  if (isNative || !/iPhone|iPad|iPod/.test(navigator.userAgent)) return;
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const snooze = Number(localStorage.getItem('genepi.iosSnooze') || 0);
  if (Date.now() < snooze) return;
  const later = (close) => h('button', { class: 'btn ghost', onclick: () => { localStorage.setItem('genepi.iosSnooze', String(Date.now() + 24 * 3600e3)); close(); } }, 'Plus tard');
  if (!standalone) {
    sheet('📲 Installe Génépi Ops', (close) => h('div', {},
      h('p', {}, 'Pour recevoir les alertes (SOS, RDV, tournées) même appli fermée :'),
      h('ol', {},
        h('li', {}, 'Touche le bouton Partager de Safari (le carré avec la flèche ⬆️).'),
        h('li', {}, 'Choisis « Sur l\'écran d\'accueil », puis « Ajouter ».'),
        h('li', {}, 'Ferme Safari et ouvre Génépi Ops depuis la nouvelle icône.')),
      h('small', {}, 'Il faut iOS 16.4 ou plus récent.'),
      later(close)));
    return;
  }
  if (!('Notification' in window)) return;
  if (Notification.permission === 'granted') { if (!LSget('webpush')) enableWebPush(); return; } // réabonnement silencieux
  if (Notification.permission === 'denied') return;
  sheet('🔔 Active les notifications', (close) => h('div', {},
    h('p', {}, 'Dernière étape : autorise les notifs pour être prévenu des SOS, RDV et tournées, même téléphone verrouillé.'),
    h('button', { class: 'btn big', onclick: async () => { if (await enableWebPush()) close(); } }, '🔔 Activer'),
    later(close)));
}
const LSget = (k) => { try { return JSON.parse(localStorage.getItem('genepi.' + k)); } catch { return null; } };

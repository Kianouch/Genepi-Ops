import './log.js';
import './style.css';
import { h, sheet, toast, ago } from './ui.js';
import { session, store, subscribe, connect, refresh, flush, login, req, onEvent, dispatch, pendingCount, nameOf, isNative, serverNow } from './api.js';
import { setupNotifications, onNotifTab, notifyOp, checkUpdate, whatsNew, scheduleMorning, scheduleLoto, onResume, APP_VERSION, enableWebPush, updateTracking } from './native.js';
import { log } from './log.js';
import * as radar from './views/radar.js';
import * as comptes from './views/comptes.js';
import * as genepi from './views/genepi.js';
import * as bulletin from './views/bulletin.js';
import * as webcam from './views/webcam.js';
import * as pistes from './views/pistes.js';
import * as plus from './views/plus.js';
import { resumeVoiture } from './views/voiture.js';
import { openTchat, unread } from './views/tchat.js';
import { watchAchievements } from './achievements-ui.js';
import { icon } from './icons.js';
import { initTheme } from './theme.js';

log('info', `démarrage v${APP_VERSION} ${isNative ? 'android' : 'web'}`);
initTheme();
const app = document.getElementById('app');

if (!isNative && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch((e) => log('warn', 'sw', e));

async function showLogin() {
  const body = h('div', { class: 'login-body' }, h('p', { class: 'muted' }, 'Chargement…'));
  app.replaceChildren(h('div', { class: 'login' },
    h('div', { class: 'login-hero' }, h('div', { class: 'login-logo' }, '🥃'), h('h1', {}, 'Génépi Ops'), h('p', {}, 'Radar, comptes et tournées de la bande')),
    body));
  let users = [];
  try { users = (await req('/api/config')).users; }
  catch (e) { body.replaceChildren(h('div', { class: 'card' }, h('b', {}, 'Serveur injoignable'), h('small', {}, e.message), h('button', { class: 'btn', onclick: () => location.reload() }, icon('refresh', 20), 'Réessayer'))); return; }
  let who = null;
  const code = h('input', { placeholder: 'Ton code perso', type: 'password', autocapitalize: 'off', autocomplete: 'off' });
  const btns = h('div', { class: 'who' }, ...users.map((u) => h('button', { class: 'who-btn', onclick: (e) => { who = u.id; btns.querySelectorAll('button').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); code.focus(); } }, h('span', {}, u.emoji), u.name)));
  body.replaceChildren(
    h('label', {}, 'Qui es-tu ?'), btns,
    h('label', {}, 'Code'), code,
    h('button', { class: 'btn big', onclick: async () => {
      if (!who) return toast('Choisis qui tu es');
      try { await login(who, code.value.trim()); } catch (e) { toast(e.message); }
    } }, "C'est parti"),
    h('small', { class: 'version' }, `v${APP_VERSION}`));
}

const TABS = [
  { id: 'radar', label: 'Radar', icon: 'radar', view: radar },
  { id: 'pistes', label: 'Pistes', title: 'Pistes', icon: 'lift', view: pistes },
  { id: 'comptes', label: 'Comptes', icon: 'wallet', view: comptes },
  { id: 'genepi', label: 'Génépi', title: 'Génépi', icon: 'glass', view: genepi },
  { id: 'bulletin', label: 'Météo', title: 'Bulletin', icon: 'weather', view: bulletin },
  { id: 'webcam', label: 'Webcam', title: 'Webcam', icon: 'camera', view: webcam },
  { id: 'plus', label: 'Plus', title: 'Plus', icon: 'more', view: plus }
];
// Onglet demandé par une notif (ex. bulletin du matin -> /?tab=webcam), sinon le dernier ouvert.
const askedTab = new URLSearchParams(location.search).get('tab');
let current = (askedTab !== 'tchat' && askedTab) || localStorage.getItem('genepi.tab') || 'radar';
if (askedTab) history.replaceState(null, '', location.pathname);
const panes = {};
let titleEl, subEl;
// Seul l'onglet affiché est redessiné ; les autres le seront quand on les ouvre.
const dirty = new Set();
function render(id) { dirty.delete(id); TABS.find((t) => t.id === id).view.update(); }

function start() {
  const banner = h('div', { class: 'banners' });
  titleEl = h('div', { class: 'appbar-title' });
  subEl = h('div', { class: 'appbar-sub' });
  const badge = h('span', { class: 'tchat-badge', hidden: true });
  const tchatBtn = h('button', { class: 'icon-btn tchat-btn', title: 'Tchat', 'aria-label': 'Tchat', onclick: () => openTchat() }, icon('chat'), badge);
  const drawBadge = () => { const n = unread(); badge.hidden = !n; badge.textContent = n > 9 ? '9+' : String(n); };
  subscribe(drawBadge); drawBadge();
  const header = h('header', { class: 'appbar' },
    h('div', { class: 'appbar-text' }, titleEl, subEl),
    tchatBtn,
    h('button', { class: 'icon-btn', title: 'Apparence', 'aria-label': 'Apparence', onclick: () => plus.openAppearance() }, icon('palette')),
    h('button', { class: 'sos-btn', onclick: () => plus.openSOS() }, icon('sos', 18), 'SOS'));
  const main = h('main', {});
  const nav = h('nav', { class: 'navbar' }, ...TABS.map((t) => h('button', { 'data-tab': t.id, onclick: () => select(t.id) },
    h('span', { class: 'nav-ind' }, icon(t.icon, 24)), h('small', {}, t.label))));
  app.replaceChildren(header, banner, main, nav);
  window.addEventListener('scroll', () => header.classList.toggle('scrolled', window.scrollY > 4), { passive: true });

  for (const t of TABS) {
    panes[t.id] = h('section', { class: 'pane', hidden: true });
    main.append(panes[t.id]);
  }
  radar.mount(panes.radar);
  comptes.mount(panes.comptes);
  genepi.mount(panes.genepi);
  bulletin.mount(panes.bulletin);
  webcam.mount(panes.webcam);
  pistes.mount(panes.pistes);
  plus.mount(panes.plus, { onShowOnMap: (lat, lon) => { select('radar'); radar.focus(lat, lon); } });
  for (const t of TABS) dirty.add(t.id); // premier rendu depuis le cache local
  select(current);
  resumeVoiture();

  let lastLoto = null;
  let lastBulletin = null;
  let lastState = null, lastSeq = -1, lastPending = -1;
  let lastGps = null;
  subscribe(() => {
    for (const t of TABS) dirty.add(t.id);
    // Appli en arrière-plan : on ne redessine rien (fait au retour), ça économise la batterie.
    if (document.visibilityState === 'visible') render(current);
    const gk = JSON.stringify([store.settings.gps, store.settings.skiHours]);
    if (gk !== lastGps) { lastGps = gk; updateTracking(); }
    genepi.watchTournees();
    // Les achievements ne bougent qu'avec l'état partagé (pas à chaque position GPS reçue).
    if (store.state !== lastState || store.state.seq !== lastSeq || pendingCount() !== lastPending) {
      lastState = store.state; lastSeq = store.state.seq; lastPending = pendingCount();
      watchAchievements();
    }
    renderSub();
    renderBanners(banner);
    if (store.bulletin && store.bulletin.updated !== lastBulletin) { lastBulletin = store.bulletin.updated; scheduleMorning(store.bulletin); }
    const lk = JSON.stringify([store.settings.loto, store.pushOn]);
    if (store.settings.loto && lk !== lastLoto) { lastLoto = lk; scheduleLoto(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (dirty.has(current)) render(current);
    if (current === 'pistes') pistes.show();
  });
  genepi.watchTournees(); // marque les vieilles tournées comme vues
  onEvent(notifyOp);

  setupNotifications();
  // Toucher une notif qui vise un onglet : Android (notif locale) et web app (service worker).
  const openTab = (tab) => (tab === 'tchat' ? openTchat() : TABS.some((t) => t.id === tab) && select(tab));
  onNotifTab(openTab);
  navigator.serviceWorker?.addEventListener?.('message', (e) => {
    if (e.data?.type !== 'open') return;
    const tab = new URL(e.data.url, location.origin).searchParams.get('tab');
    if (tab) openTab(tab);
  });
  connect();
  refresh().catch((e) => log('warn', 'premier chargement', e.message));
  flush();
  checkUpdate();
  setTimeout(whatsNew, 1500);
  setTimeout(iphoneWebOnboarding, 2500);
  if (askedTab === 'tchat') setTimeout(openTchat, 300);
  onResume(() => { refresh().catch(() => {}); flush(); });
  setInterval(() => { if (current === 'radar' && document.visibilityState === 'visible') radar.update(); else dirty.add('radar'); }, 60e3); // rafraîchit les "il y a X min"
}

// Sous-titre de la barre du haut : état de la connexion, et qui est connecté.
function renderSub() {
  if (!subEl) return;
  const me = store.users.find((u) => u.id === store.me);
  subEl.className = 'appbar-sub' + (store.online ? '' : ' off');
  subEl.replaceChildren(h('i', { class: 'dot' }), store.online ? `${me ? me.emoji + ' ' + me.name + ' · ' : ''}en ligne` : 'Hors ligne · tout part dès le retour du réseau');
}

function select(id) {
  if (!TABS.some((t) => t.id === id)) id = 'radar';
  current = id;
  const tab = TABS.find((t) => t.id === id);
  titleEl.textContent = tab.title || tab.label;
  renderSub();
  localStorage.setItem('genepi.tab', id);
  for (const t of TABS) panes[t.id].hidden = t.id !== id;
  if (dirty.has(id)) render(id);
  document.querySelectorAll('.navbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === id));
  if (id === 'radar') radar.show();
  if (id === 'webcam') webcam.show();
  if (id === 'pistes') pistes.show();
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

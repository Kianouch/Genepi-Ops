// Tout ce qui touche au téléphone : GPS, notifications, mises à jour, partage de fichiers.
import { tchatOpen, onTchat } from './views/tchat.js';
import { registerPlugin, Capacitor } from '@capacitor/core';
const isIOS = Capacitor.getPlatform() === 'ios';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Share } from '@capacitor/share';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { App } from '@capacitor/app';
import { isNative, store, sendPosition, req, LS, nameOf, nativeActive, PLATFORM, session, BASE, beforeLogout } from './api.js';
import { parisNow, distM } from '../shared/compute.js';
import { log } from './log.js';
import { h, sheet, toast } from './ui.js';

export const APP_VERSION = __APP_VERSION__;
export const shortVersion = (v) => v.replace(/^v/, '').replace(/^(\d+\.\d+)\.0$/, '$1');
const REPO = 'Kianouch/Genepi-Ops';

// ---------- Position ----------
const BackgroundGeolocation = registerPlugin('BackgroundGeolocation');
const ApkUpdater = registerPlugin('ApkUpdater');
const Bande = registerPlugin('Bande'); // Android : notifs reçues par un service natif, même appli fermée (BandeService)
const isAndroid = PLATFORM === 'android';
let lastFix = LS.get('lastFix', null);
let lastSent = null;
let watcherId = null;
export const sharing = { get on() { return LS.get('share', true); }, set on(v) { LS.set('share', v); updateTracking(); } };
export const getLastFix = () => lastFix;

export function shareAllowed(p, now = Date.now()) {
  const s = store.settings || {};
  const [h0, h1] = s.skiHours || [8.5, 17.5];
  const { h } = parisNow(now);
  if (!sharing.on) return 'partage coupé';
  if (h < h0 || h > h1) return 'hors heures de ski';
  if (s.appart && p && distM(p, s.appart) < (s.appart.radius || 200)) return "à l'appart";
  return null;
}

async function onFix(p) {
  lastFix = p; LS.set('lastFix', p);
  const now = Date.now();
  if (shareAllowed(p, now)) return;
  const moved = lastSent ? distM(lastSent, p) : Infinity;
  const since = lastSent ? now - lastSent.sentAt : Infinity;
  // Au plus toutes les 2 minutes ; un peu plus vite si on a vraiment bougé (150 m).
  if (since >= 120e3 || (moved > 150 && since >= 30e3)) {
    lastSent = { ...p, sentAt: now };
    if (!(await sendPosition(p))) lastSent.sentAt = now - 90e3; // on réessaie dans 30 s
  }
}

// Le GPS ne tourne que s'il sert : partage activé, pendant le séjour, aux heures de ski (+ 15 min de marge).
// Le reste du temps il est coupé (c'était la grosse conso de batterie : GPS haute précision 24 h/24).
export function gpsWanted(now = Date.now()) {
  const s = store.settings || {};
  if (!sharing.on) return false;
  const { date, h } = parisNow(now);
  const g = s.gps;
  if (g && (date < g.from || date > g.until)) return false;
  const [h0, h1] = s.skiHours || [8.5, 17.5];
  return h >= h0 - 0.25 && h <= h1 + 0.25;
}
// Mode du suivi : 'ski' (GPS précis), 'veille' (Android, entre deux journées de ski : position réseau toutes les
// 10 min, quasi gratuit ; garder ce service ouvert permet au GPS de repartir le matin sans rouvrir l'appli, Android
// interdit de le démarrer depuis l'arrière-plan), ou null (rien). Les notifs n'en dépendent plus (BandeService).
function wantedMode() {
  if (gpsWanted()) return 'ski';
  if (!isAndroid || !sharing.on) return null;
  const g = store.settings?.gps, { date } = parisNow();
  return g && (date < g.from || date > g.until) ? null : 'veille';
}
let gpsBusy = false, mode = null;
export async function updateTracking() {
  if (gpsBusy || !session) return;
  gpsBusy = true;
  try {
    const want = wantedMode();
    if (want === mode && (want === null || watcherId !== null)) return;
    // Le nouveau suivi démarre avant l'arrêt de l'ancien : le service de position ne quitte jamais le premier plan.
    const old = watcherId;
    watcherId = null; mode = null;
    if (want) await startTracking(want);
    if (old !== null) await stopWatcher(old);
  } finally { gpsBusy = false; }
}
setInterval(updateTracking, 5 * 60e3);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && updateTracking());

async function stopWatcher(id) {
  try {
    if (isNative) await BackgroundGeolocation.removeWatcher({ id });
    else navigator.geolocation.clearWatch(id);
  } catch (e) { log('warn', 'arrêt GPS', e); }
}

async function startTracking(want) {
  if (watcherId !== null) return;
  if (isNative) {
    const ski = want === 'ski';
    try {
      watcherId = await BackgroundGeolocation.addWatcher({
        backgroundTitle: ski ? 'Génépi Ops : radar actif' : 'Génépi Ops : radar en pause',
        backgroundMessage: ski ? 'Tes potes te voient sur la carte. Coupé tout seul après le ski.' : 'Hors des heures de ski : GPS coupé. Il reprend tout seul demain matin.',
        requestPermissions: true,
        stale: false,
        // ski : positions même à l'arrêt (l'alerte « immobile » du serveur en a besoin).
        // 1000 et plus = mode veille du plugin (position réseau toutes les 10 min, voir scripts/patch-gps.cjs).
        distanceFilter: ski ? 0 : 1000
      }, (loc, err) => {
        if (err) {
          log('warn', 'GPS', err.code, err.message);
          if (err.code === 'NOT_AUTHORIZED') toast('Autorise la position dans les réglages pour le radar');
          return;
        }
        if (mode !== 'ski') return; // veille : on ne partage rien
        onFix({ lat: loc.latitude, lon: loc.longitude, acc: loc.accuracy, alt: loc.altitude, ts: loc.time || Date.now() });
      });
      mode = want;
      log('info', ski ? 'GPS démarré' : 'radar en pause (GPS coupé hors des heures de ski)');
    } catch (e) { log('error', 'démarrage GPS', e); }
  } else if ('geolocation' in navigator) {
    watcherId = navigator.geolocation.watchPosition(
      (pos) => !nativeActive() && onFix({ lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy, alt: pos.coords.altitude, ts: pos.timestamp }),
      (e) => log('warn', 'GPS web', e.message),
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 60000 }
    );
    mode = want;
  }
}

// Position immédiate (Moment épique, SOS) : dernière position si récente, sinon on demande.
export async function currentPosition() {
  if (lastFix && Date.now() - lastFix.ts < 90e3) return lastFix;
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(lastFix);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy, ts: pos.timestamp }),
      () => resolve(lastFix),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  });
}

// ---------- Notifications ----------
let notifId = 1000;
// Notif touchée qui vise un onglet (extra.tab), ex. le bulletin du matin ouvre la webcam.
let tabHandler = null, pendingTab = null;
export function onNotifTab(fn) { tabHandler = fn; if (pendingTab) { fn(pendingTab); pendingTab = null; } }
if (isNative) LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
  const tab = notification?.extra?.tab;
  if (!tab) return;
  if (tabHandler) tabHandler(tab); else pendingTab = tab;
}).catch?.(() => {});

export async function setupNotifications() {
  if (isNative) {
    try {
      await LocalNotifications.requestPermissions();
      await LocalNotifications.createChannel({ id: 'alertes', name: 'Alertes (SOS, immobile)', importance: 5, vibration: true });
      await LocalNotifications.createChannel({ id: 'bande', name: 'RDV et tournées', importance: 4, vibration: true });
      await LocalNotifications.createChannel({ id: 'matin', name: 'Bulletin du matin', importance: 3 });
    } catch (e) { log('warn', 'notifications', e); }
  }
  if (isAndroid) {
    beforeLogout(() => Bande.stop());
    onTchat((open) => Bande.setTchatOpen({ open }).catch(() => {}));
    Bande.addListener('open', ({ tab }) => { if (tabHandler) tabHandler(tab); else pendingTab = tab; });
    try {
      await Bande.start({ base: BASE, token: session.token });
      setTimeout(async () => { const s = await Bande.status(); log('info', 'notifs', s); if (!s.battery || !s.allowed) askNotifSettings(s); }, 6000);
    } catch (e) { log('error', 'service de notifs', e); }
  }
}

// Android : état du service de notifs, pour les réglages.
export const notifStatus = () => (isAndroid ? Bande.status() : Promise.resolve(null));
// Il manque une autorisation : sans la dispense de batterie, Samsung finit par endormir l'appli.
function askNotifSettings(s, { force = false } = {}) {
  if (!force && (Date.now() - LS.get('askedNotif', 0) < 24 * 3600e3 || document.querySelector('.sheet-bg'))) return;
  LS.set('askedNotif', Date.now());
  sheet('🔔 Recevoir les notifs appli fermée', (close) => h('div', {},
    h('p', {}, s.allowed
      ? "Android met les applis en sommeil pour la batterie. Autorise Génépi Ops à rester connectée : SOS, RDV, messages et tournées arriveront même appli fermée."
      : 'Les notifications de Génépi Ops sont bloquées sur ce téléphone. Active-les dans les réglages Android.'),
    h('button', { class: 'btn big', onclick: async () => { close(); try { await (s.allowed ? Bande.askBattery() : Bande.openSettings()); } catch (e) { toast(e.message); } } }, s.allowed ? '🔋 Autoriser' : '⚙️ Ouvrir les réglages'),
    h('button', { class: 'btn ghost', onclick: close }, 'Plus tard')));
}
// Réglages > Notifications (Android) : répare ce qui manque, sinon envoie une notif d'essai.
export async function checkNotifs() {
  const s = await Bande.status();
  log('info', 'notifs', s);
  if (!s.allowed || !s.battery) return askNotifSettings(s, { force: true });
  try {
    await Bande.start({ base: BASE, token: session.token });
    await req('/api/notifs/test', { method: 'POST' });
    toast("Notif d'essai dans 15 s : ferme l'appli pour vérifier", 6000);
  } catch (e) { toast('Essai impossible : ' + e.message); }
}

// Android : le service natif affiche les notifs du serveur ; la notif locale ne sert que s'il est en panne.
const serviceOk = async () => { try { return isAndroid && (await Bande.status()).ok; } catch { return false; } };
// Pas de notif en double : si ce compte reçoit déjà les push du serveur (web app iPhone ajoutée à l'écran
// d'accueil), le serveur s'en charge ; ici on se contente du bandeau dans l'appli.
const serverPushes = () => (isIOS && store.pushOn) || (!isNative && LS.get('webpush', false));
export async function notify(title, body, { urgent = false, tab } = {}) {
  if (serverPushes() || await serviceOk()) {
    // rien : la notif système vient du serveur
  } else if (isNative) {
    try {
      await LocalNotifications.schedule({ notifications: [{ id: notifId++, title, body, channelId: urgent ? 'alertes' : 'bande', extra: tab ? { tab } : undefined }] });
    } catch (e) { log('warn', 'notif', e); }
  } else if ('Notification' in window && Notification.permission === 'granted') {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) reg.showNotification(title, { body, icon: '/icon-192.png', tag: 'genepi-' + notifId++ });
    else new Notification(title, { body });
  }
  if (document.visibilityState === 'visible') toast(`${title} · ${body}`, 5000);
}

export function notifyOp(op) {
  const d = op.data;
  switch (op.type) {
    case 'rdv.add': return notify(`📍 RDV ${d.place}`, `${nameOf(d.by)} : rendez-vous à ${d.time}`);
    case 'sos.add': return notify(`🆘 SOS ${nameOf(d.user)}`, 'Ouvre le radar pour voir sa position', { urgent: true });
    case 'alert.add': return notify(`⚠️ ${nameOf(d.user)} ne bouge plus`, 'Immobile depuis 20 min. Chute ou pause bar ?', { urgent: true });
    case 'loto.set': return notify('🎱 Loto Lose : le podium des losers', (d.podium || []).map((u, i) => `${['🥇', '🥈', '🥉'][i]} ${nameOf(u)}`).join('  '));
    case 'msg.add': return tchatOpen() ? undefined : notify(`💬 ${nameOf(d.by)}`, d.text || '', { tab: 'tchat' });
    case 'tournee.start': return; // géré par l'écran de tournée
  }
}

// Notif locale de 8 h (Android) avec la météo prévue, reprogrammée à chaque nouveau bulletin.
export async function scheduleMorning(bulletin) {
  if (!isNative || !bulletin?.days) return;
  if (serverPushes()) { try { await LocalNotifications.cancel({ notifications: [{ id: 800 }] }); } catch {} return; } // le push de 8 h du serveur suffit
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 0, 0);
  if (now >= target) target.setDate(target.getDate() + 1);
  const date = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
  const d = bulletin.days.find((x) => x.date === date);
  const body = d ? `${d.sky}, ${Math.round(d.tminHaut)}/${Math.round(d.tmaxHaut)}° en haut, ${d.snowfallHaut || 0} cm de fraîche, vent ${Math.round(d.wind)} km/h` : 'Ouvre le bulletin';
  try {
    await LocalNotifications.cancel({ notifications: [{ id: 800 }] });
    await LocalNotifications.schedule({ notifications: [{ id: 800, title: '☀️ Bulletin du matin', body, channelId: 'matin', extra: { tab: 'webcam' }, schedule: { at: target, allowWhileIdle: true } }] });
  } catch (e) { log('warn', 'notif 8 h', e); }
}

// Web push (iPhone, web app sur l'écran d'accueil).
export async function enableWebPush() {
  if (isNative || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    toast("Notifications : ajoute d'abord l'appli à l'écran d'accueil (Partager > Sur l'écran d'accueil)", 5000);
    return false;
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('Notifications refusées'); return false; }
  if (!store.vapidPublicKey) { toast('Serveur sans clé de notification'); return false; }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(store.vapidPublicKey) });
  await req('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
  LS.set('webpush', true);
  toast('Notifications activées 👍');
  return true;
}
function b64ToU8(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// ---------- Mises à jour ----------
export function newer(a, b) {
  const pa = a.replace(/^v/, '').split('.').map(Number), pb = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) > (pb[i] || 0)) return true; if ((pa[i] || 0) < (pb[i] || 0)) return false; }
  return false;
}

// Quoi de neuf : les entrées du Changelog du README (sur GitHub) entre la version installée et la nouvelle.
// Les entrées « Montre » sont laissées de côté (appli montre à part).
export async function changelogBetween(from, to, ref = 'main') {
  try {
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${ref}/README.md`, { cache: 'no-store' });
    if (!r.ok) return [];
    const md = (await r.text()).split(/^## Changelog\s*$/m)[1] || '';
    const out = [];
    for (const part of md.split(/^### /m).slice(1)) {
      const m = part.match(/^(\d+\.\d+(?:\.\d+)?)\b[^\n—]*—\s*([^\n]*)\n([\s\S]*)$/); // « 1.11 + montre 0.1 alpha — … » compte pour la 1.11
      if (!m) continue; // « Montre 0.3 alpha », etc.
      const [, v, when, body] = m;
      if (newer(v, from) && !newer(v, to)) out.push({ v, when: when.trim(), body: body.trim() });
    }
    return out; // de la plus récente à la plus ancienne (ordre du README)
  } catch { return []; }
}
// Rendu simple du Markdown du changelog : puces (et sous-puces), gras, code et liens réduits à leur texte.
function inlineMd(t) {
  const parts = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\([^)]+\)/g;
  let i = 0, m;
  while ((m = re.exec(t))) {
    if (m.index > i) parts.push(t.slice(i, m.index));
    parts.push(m[1] ? h('b', {}, m[1]) : m[2] ? h('code', {}, m[2]) : m[3]);
    i = re.lastIndex;
  }
  if (i < t.length) parts.push(t.slice(i));
  return parts;
}
// Plusieurs versions de retard : la plus récente est ouverte, les autres repliées (un toucher pour lire),
// et au-delà de 6 on résume le reste en une ligne.
const MAX_CL = 6;
export function changelogView(entries) {
  if (!entries.length) return null;
  const list = (e) => h('ul', {}, ...e.body.split('\n').filter((l) => /^\s*- /.test(l)).map((l) => h('li', { class: /^\s{2,}- /.test(l) ? 'sub' : '' }, ...inlineMd(l.replace(/^\s*- /, '')))));
  const shown = entries.slice(0, MAX_CL), rest = entries.length - shown.length;
  return h('div', { class: 'changelog' },
    h('h3', {}, entries.length > 1 ? `Quoi de neuf · ${entries.length} versions` : 'Quoi de neuf'),
    ...shown.map((e, i) => i === 0
      ? h('div', { class: 'cl-entry' }, h('b', {}, e.v), h('small', {}, ` · ${e.when}`), list(e))
      : h('details', { class: 'cl-entry' }, h('summary', {}, h('b', {}, e.v), h('small', {}, ` · ${e.when}`)), list(e))),
    rest > 0 ? h('small', { class: 'muted' }, `… et ${rest} version${rest > 1 ? 's' : ''} plus ancienne${rest > 1 ? 's' : ''} (détail dans le README sur GitHub).`) : null);
}

// Après une mise à jour (Android installée, web app rechargée), on montre une fois ce qui a changé.
export async function whatsNew() {
  const seen = LS.get('seenVersion', null);
  LS.set('seenVersion', APP_VERSION);
  if (!seen || !newer(APP_VERSION, seen)) return;
  const entries = await changelogBetween(seen, APP_VERSION);
  if (entries.length) sheet(`Version ${shortVersion(APP_VERSION)} installée 🎉`, (close) => h('div', {}, changelogView(entries), h('button', { class: 'btn big', onclick: close }, 'Top')));
}

// Mise à jour intégrée : téléchargement dans l'appli avec barre de progression, puis installeur Android.
function updateBox(apk, close) {
  const fillBar = h('i', { style: { width: '0%' } });
  const label = h('small', { class: 'muted' }, `${(apk.size / 1048576).toFixed(1)} Mo`);
  const bar = h('div', { class: 'bar upd-bar', style: { display: 'none' } }, fillBar);
  const box = h('div', {}, bar, label);
  let downloaded = false, busy = false, sub = null, resumeSub = null;
  const btn = h('button', { class: 'btn big', onclick: go }, '⬇️ Mettre à jour');
  const later = h('button', { class: 'btn ghost', onclick: async () => { if (busy) await ApkUpdater.cancel().catch(() => {}); cleanup(); close(); } }, 'Plus tard');
  function cleanup() { sub?.remove?.(); resumeSub?.remove?.(); }
  async function install() {
    const { value } = await ApkUpdater.canInstall();
    if (!value) {
      label.textContent = "Android doit autoriser Génépi Ops à installer des mises à jour : active l'option, puis reviens ici.";
      btn.textContent = '⚙️ Autoriser puis installer';
      resumeSub = await App.addListener('resume', async () => {
        resumeSub?.remove?.(); resumeSub = null;
        if ((await ApkUpdater.canInstall()).value) install();
      });
      await ApkUpdater.openInstallSettings();
      return;
    }
    label.textContent = "Installeur Android lancé : appuie sur « Mettre à jour ». L'appli redémarre toute seule.";
    btn.textContent = '📦 Relancer l\'installation';
    await ApkUpdater.install();
  }
  async function go() {
    if (busy) return;
    if (downloaded) return install().catch((e) => toast('Installation : ' + e.message));
    busy = true; btn.disabled = true; bar.style.display = '';
    btn.textContent = '⏳ Téléchargement…';
    try {
      sub = await ApkUpdater.addListener('progress', ({ done, total }) => {
        const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
        fillBar.style.width = pct + '%';
        label.textContent = `${pct} % · ${(done / 1048576).toFixed(1)} / ${((total || apk.size) / 1048576).toFixed(1)} Mo`;
      });
      await ApkUpdater.download({ url: apk.browser_download_url });
      downloaded = true;
      fillBar.style.width = '100%';
      log('info', 'mise à jour téléchargée', apk.name);
      await install();
    } catch (e) {
      log('warn', 'mise à jour', e.message);
      label.textContent = 'Échec : ' + e.message;
      btn.textContent = '🔁 Réessayer';
      bar.style.display = 'none';
    } finally {
      busy = false; btn.disabled = false; sub?.remove?.(); sub = null;
    }
  }
  return h('div', {}, box, btn, later);
}

export async function checkUpdate({ silent = true } = {}) {
  try {
    if (isNative) {
      const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) throw new Error('GitHub ' + r.status);
      const rel = await r.json();
      if (isIOS) { // iPhone (Sideloadly) : pas d'installation depuis l'appli, on prévient juste.
        const ipa = (rel.assets || []).find((a) => a.name.endsWith('.ipa'));
        if (ipa && newer(rel.tag_name, APP_VERSION)) {
          const notes = changelogView(await changelogBetween(APP_VERSION, rel.tag_name, rel.tag_name));
          sheet(`Nouvelle version ${rel.tag_name.replace(/^v/, '')} 🎉`, (close) => h('div', {},
            notes,
            h('p', {}, `Tu as la ${shortVersion(APP_VERSION)}. Sur iPhone, la mise à jour passe par Sideloadly : récupère le nouvel IPA sur un ordi et réinstalle-le par-dessus (tes données restent). Ça remet aussi les 7 jours à zéro.`),
            h('button', { class: 'btn ghost', onclick: close }, 'OK')));
          return true;
        }
        if (!silent) toast(`Tu es à jour (${shortVersion(APP_VERSION)}) 👌`);
        return false;
      }
      const apk = (rel.assets || []).find((a) => a.name.endsWith('.apk'));
      if (apk && newer(rel.tag_name, APP_VERSION)) {
        const notes = changelogView(await changelogBetween(APP_VERSION, rel.tag_name, rel.tag_name));
        sheet(`Nouvelle version ${rel.tag_name.replace(/^v/, '')} 🎉`, (close) => h('div', {},
          notes,
          h('p', {}, `Tu as la ${shortVersion(APP_VERSION)}. La mise à jour se télécharge ici et s'installe par-dessus : tes données restent.`),
          updateBox(apk, close)));
        return true;
      }
    } else {
      const j = await req('/api/version');
      if (j.version && j.version !== APP_VERSION) {
        toast(`Nouvelle version ${j.version}, je recharge…`);
        const reg = await navigator.serviceWorker?.getRegistration();
        await reg?.update();
        setTimeout(() => location.reload(), 1500);
        return true;
      }
    }
    if (!silent) toast(`Tu es à jour (${shortVersion(APP_VERSION)}) 👌`);
  } catch (e) {
    log('warn', 'check mise à jour', e.message);
    if (!silent) toast('Impossible de vérifier : ' + e.message);
  }
  return false;
}

// ---------- Fichiers ----------
export async function shareFile(name, blob, mime) {
  if (isNative) {
    const data = await blobToB64(blob);
    const f = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
    await Share.share({ title: name, files: [f.uri] });
    return;
  }
  const file = new File([blob], name, { type: mime });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
}
function blobToB64(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
}

export async function deviceInfo() {
  let info = navigator.userAgent;
  if (isNative) { try { const a = await App.getInfo(); info = `${a.name} ${a.version} (${a.build}) · ${navigator.userAgent}`; } catch {} }
  return info;
}

export function onResume(fn) {
  if (isNative) App.addListener('resume', fn);
  else document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && fn());
}

// Rappels locaux du Loto Lose (Android, et iPhone natif sans push web) : un par soir du séjour.
export async function scheduleLoto() {
  if (!isNative) return;
  const L = store.settings.loto;
  if (!L) return;
  const ids = Array.from({ length: 40 }, (_, i) => ({ id: 900 + i }));
  try { await LocalNotifications.cancel({ notifications: ids }); } catch {}
  if (serverPushes()) return; // le push du serveur s'en charge
  const [rh, rm] = L.remind.split(':').map(Number);
  const out = [];
  for (let d = L.from, i = 0; d <= L.until && i < 40; i++) {
    const [y, m, j] = d.split('-').map(Number);
    const at = new Date(Date.UTC(y, m - 1, j, rh, rm)); // heure de Paris : corrigée ci-dessous
    at.setTime(at.getTime() - parisOffsetMs(at));
    if (at > new Date()) out.push({ id: 900 + i, title: `🎱 Loto Lose à ${L.time.replace(':', ' h ')} au ${L.place} !`, body: 'Inratable. Qui sera le roi des losers ce soir ?', channelId: 'bande', schedule: { at, allowWhileIdle: true } });
    const nx = new Date(Date.UTC(y, m - 1, j + 1)); d = nx.toISOString().slice(0, 10);
  }
  if (out.length) { try { await LocalNotifications.schedule({ notifications: out }); } catch (e) { log('warn', 'rappels loto', e); } }
}
function parisOffsetMs(date) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(date);
  const g = Object.fromEntries(p.map((x) => [x.type, x.value]));
  const asUTC = Date.UTC(+g.year, +g.month - 1, +g.day, +g.hour % 24, +g.minute);
  return asUTC - date.getTime();
}

import { h, fill, sheet, toast, hhmm, dayLabel } from '../ui.js';
import { store, dispatch, nameOf, serverNow, isNative, PLATFORM, logout, req, pendingCount, LS, BASE } from '../api.js';
import { parisNow } from '../../shared/compute.js';
import { APP_VERSION, checkUpdate, deviceInfo, enableWebPush, sharing, checkNotifs, notifStatus, currentPosition } from '../native.js';
import { getLogs, clearLogs, errorCount } from '../log.js';
import { momentEpique } from './radar.js';
import { VENUES } from './genepi.js';
import { uid } from '../ui.js';
import { openAdmin, isAdmin } from './admin.js';
import { startPlanCalibration, planPoints } from './radar.js';
import { icon } from '../icons.js';
import { filmCard } from './film.js';
import { openVoiture } from './voiture.js';
import { THEMES, themePref, setTheme, sunMode, setSun } from '../theme.js';

let root, goRadar;
export function mount(el, { onShowOnMap }) { root = el; goRadar = onShowOnMap; update(); }

// Ligne de menu : pastille d'icône, titre, sous-titre, chevron (ou élément à droite).
function rowLink({ ic, tone = '', title, sub, onclick, href, right, cls = '' }) {
  return h(href ? 'a' : 'button', { class: 'row-link ' + cls, onclick, href },
    h('span', { class: 'row-ic ' + tone }, icon(ic, 20)),
    h('span', { class: 'row-text' }, h('b', {}, title), sub ? h('small', {}, sub) : null),
    right !== undefined ? right : h('span', { class: 'chev' }, icon('chevron', 18)));
}
function switchEl(checked, onchange) {
  return h('label', { class: 'switch', onclick: (e) => e.stopPropagation() }, h('input', { type: 'checkbox', checked, onchange: (e) => onchange(e.target.checked) }), h('i'));
}

export function update() {
  if (!root) return;
  const phones = store.settings.phones || [{ label: 'Urgences', number: '112' }];
  const me = store.users.find((u) => u.id === store.me);
  const moments = [...store.state.moments].sort((a, b) => b.ts - a.ts);
  const byDate = {};
  for (const m of moments) (byDate[m.date] ||= []).push(m);

  fill(root,
    filmCard(update),
    h('h3', {}, 'Sécurité'),
    h('div', { class: 'group' },
      rowLink({ ic: 'sos', tone: 'danger', title: 'Envoyer un SOS', sub: 'Ta position part tout de suite aux potes', onclick: openSOS, cls: 'danger-text' }),
      ...phones.map((p) => rowLink({ ic: 'phone', tone: 'neutral', title: p.label, sub: p.number, href: 'tel:' + p.number.replace(/\s/g, '') }))),

    h('h3', {}, 'Voiture'),
    h('div', { class: 'group' },
      rowLink({ ic: 'car', title: 'Mode voiture', sub: 'Route restante, conso et part en électrique', onclick: openVoiture })),

    h('h3', {}, 'Moments épiques'),
    h('div', { class: 'card' },
      h('button', { class: 'btn gold', onclick: momentEpique }, icon('star', 20), 'Noter un moment'),
      h('small', {}, 'Pour retrouver les bons rushs GoPro au montage.'),
      moments.length ? null : h('p', { class: 'muted' }, "Rien encore. Faites quelque chose d'épique."),
      ...Object.entries(byDate).map(([date, list]) => h('div', {},
        h('div', { class: 'day' }, dayLabel(date)),
        ...list.map((m) => h('div', { class: 'item' },
          h('b', {}, hhmm(m.ts)),
          h('div', { class: 'grow' }, nameOf(m.user), m.note ? h('small', {}, m.note) : null),
          m.lat ? h('button', { class: 'btn small ghost', title: 'Voir sur la carte', onclick: () => goRadar(m.lat, m.lon) }, icon('pin', 18)) : null,
          h('button', { class: 'btn small ghost', title: 'Supprimer', onclick: () => dispatch('moment.del', { id: m.id }) }, icon('close', 16))))))),

    h('h3', {}, 'Réglages'),
    h('div', { class: 'group' },
      rowLink({ ic: 'tools', tone: 'neutral', title: 'Réglages', sub: 'Apparence, position, notifications, mises à jour, compte', onclick: openSettings }),
      isAdmin() ? rowLink({ ic: 'shield', title: 'Admin', sub: 'Journal, téléphones, calage du plan, bars', onclick: openAdminMenu }) : null),
    h('small', { class: 'muted', style: { textAlign: 'center', margin: '14px 0 0' } }, `${me ? me.emoji + ' ' + me.name + ' · ' : ''}Génépi Ops ${APP_VERSION}`)
  );
}

// ---------- Réglages (page à part) ----------
function openSettings() {
  sheet('Réglages', (close) => {
    const wrap = h('div');
    let notifSub = 'Vérifier et envoyer une notif d\'essai';
    const render = () => {
      const me = store.users.find((u) => u.id === store.me);
      const why = sharing.on ? 'Les potes te voient sur le radar' : 'Tu es invisible sur le radar';
      fill(wrap,
        h('h3', {}, 'Affichage et position'),
        h('div', { class: 'group' },
          rowLink({ ic: 'palette', title: 'Apparence', sub: appearanceLabel(), onclick: () => openAppearance(render) }),
          rowLink({ ic: 'share', tone: 'success', title: 'Partager ma position', sub: why, onclick: () => { sharing.on = !sharing.on; render(); update(); }, right: switchEl(sharing.on, (v) => { sharing.on = v; render(); update(); }) }),
          !isNative ? rowLink({ ic: 'bell', tone: 'accent', title: 'Notifications', sub: LS.get('webpush', false) ? 'Actives (toucher pour réactiver)' : 'À activer pour les SOS, RDV et tournées', onclick: enableWebPush }) : null,
          PLATFORM === 'android' ? rowLink({ ic: 'bell', tone: 'accent', title: 'Notifications', sub: notifSub, onclick: checkNotifs }) : null,
          !isAdmin() ? rowLink({ ic: 'bar', tone: 'accent', title: 'Bars', sub: 'Détection auto des tournées de bière', onclick: openVenues }) : null),
        h('h3', {}, 'Appli'),
        h('div', { class: 'group' },
          rowLink({ ic: 'refresh', tone: 'neutral', title: 'Mises à jour', sub: `Version ${APP_VERSION}${store.serverVersion ? ' · serveur ' + store.serverVersion : ''}`, onclick: () => checkUpdate({ silent: false }) }),
          rowLink({ ic: 'bug', tone: 'neutral', title: 'Envoyer les logs', sub: errorCount() ? `${errorCount()} erreur(s) depuis le dernier envoi` : 'En cas de bug', onclick: sendLogs }),
          isNative ? rowLink({ ic: 'server', tone: 'neutral', title: 'Serveur', sub: BASE, onclick: changeServer }) : null),
        h('h3', {}, 'Compte'),
        h('div', { class: 'group' },
          rowLink({ ic: 'user', tone: 'neutral', title: me ? `${me.emoji} ${me.name}` : nameOf(store.me), sub: `${store.online ? 'En ligne' : 'Hors ligne'} · ${pendingCount()} modif(s) en attente d'envoi`, right: null }),
          rowLink({ ic: 'logout', tone: 'danger', title: 'Se déconnecter', onclick: () => { close(); logout(); }, cls: 'danger-text', right: null })));
    };
    render();
    notifStatus().then((s) => {
      if (!s) return;
      notifSub = !s.allowed ? '⚠️ Bloquées par Android (toucher pour réparer)' : !s.battery ? '⚠️ Coupées quand le téléphone dort (toucher pour réparer)' : s.ok ? 'Actives, même appli fermée (toucher pour tester)' : 'Connexion au serveur en cours…';
      render();
    }).catch(() => {});
    return wrap;
  });
}

// ---------- Admin (page à part) ----------
function openAdminMenu() {
  sheet('Admin', (close) => h('div', {},
    h('div', { class: 'group' },
      rowLink({ ic: 'tools', title: 'Écran admin', sub: 'Journal, téléphones, stockage, blocages', onclick: () => { close(); openAdmin(); } }),
      store.settings.plan?.available ? rowLink({ ic: 'mountain', title: 'Calage du plan des pistes', sub: `${planPoints().length} point(s) calé(s)`, onclick: () => { close(); openPlanCalib(); } }) : null,
      rowLink({ ic: 'bar', tone: 'accent', title: 'Bars', sub: 'Calibrer le Fart et le Celtic', onclick: () => { close(); openVenues(); } }))));
}

// ---------- Apparence : thème jour / nuit / système + plein soleil ----------
function appearanceLabel() {
  if (sunMode()) return 'Plein soleil';
  return THEMES.find((t) => t.id === themePref())?.label || 'Comme le téléphone';
}
export function openAppearance(onChange) {
  sheet('Apparence', () => {
    const wrap = h('div');
    const render = () => fill(wrap,
      h('label', {}, 'Thème'),
      h('div', { class: 'seg' }, ...THEMES.map((t) => h('button', { class: themePref() === t.id && !sunMode() ? 'on' : '', onclick: () => { setSun(false); setTheme(t.id); render(); update(); onChange?.(); } }, icon(t.icon, 22), t.label))),
      h('small', { style: { margin: '6px 2px 0' } }, '« Comme le téléphone » suit le mode sombre d\'Android ou de l\'iPhone.'),
      h('div', { class: 'group', style: { marginTop: '16px' } },
        rowLink({ ic: 'sun', tone: 'accent', title: 'Plein soleil', sub: 'Contraste maximal, gros boutons (avec des gants)', onclick: () => {}, right: switchEl(sunMode(), (v) => { setSun(v); render(); update(); onChange?.(); }) })));
    render();
    return wrap;
  });
}

// ---------- Bars ----------
function openVenues() {
  sheet('Bars', () => {
    const wrap = h('div');
    const admin = (store.settings.admins || []).includes(store.me);
    const render = () => fill(wrap,
      h('p', { class: 'muted' }, 'Une tournée de bière lancée près d\'un bar calibré est rattachée à ce bar toute seule.'),
      h('div', { class: 'list' }, ...VENUES.map((v) => {
        const c = store.state.venues?.[v];
        return h('div', { class: 'item' },
          h('span', { class: 'emoji' }, '🍻'),
          h('div', { class: 'grow' }, h('b', {}, v), h('small', {}, c ? `calibré par ${nameOf(c.by)}` : 'pas encore calibré')),
          admin ? h('button', { class: 'btn small', onclick: async () => { await calibrate(v); render(); } }, 'Je suis ici') : null);
      })),
      admin ? null : h('small', { style: { marginTop: '8px' } }, "Seul l'admin calibre les bars."));
    render();
    return wrap;
  });
}

export function openSOS() {
  sheet('Envoyer un SOS ?', (close) => h('div', {},
    h('p', {}, 'Ta position part tout de suite aux deux autres, avec une alerte. En cas de blessé : appelle le 112 d\'abord.'),
    holdButton('MAINTIENS 2 S POUR ENVOYER', 2000, async () => {
      const p = await currentPosition();
      const ts = serverNow();
      dispatch('sos.add', { id: 'sos-' + ts, user: store.me, ts, lat: p?.lat ?? null, lon: p?.lon ?? null });
      toast('SOS envoyé');
      close();
    }),
    h('a', { class: 'btn big ghost', href: 'tel:112' }, icon('phone', 20), 'Appeler le 112')), { danger: true });
}

async function sendLogs() {
  sheet('Envoyer les logs', (close) => {
    const note = h('textarea', { placeholder: 'Ce qui a planté (facultatif)', rows: 3 });
    return h('div', {},
      h('p', { class: 'muted' }, 'Les logs partent dans une issue GitHub (dépôt public). Les positions GPS et le jeton sont masqués.'),
      note,
      h('button', { class: 'btn big', onclick: async () => {
        try {
          const r = await req('/api/logs', { method: 'POST', body: { text: getLogs(), version: APP_VERSION, device: await deviceInfo(), note: note.value } });
          toast(r.number ? `Logs envoyés (issue #${r.number}) 👍` : 'Logs reçus par le serveur 👍 (gardés sur SuperNAS, GitHub les a refusés)');
          clearLogs();
          close();
        } catch (e) { toast('Envoi raté : ' + e.message); }
      } }, 'Envoyer'));
  });
}

function changeServer() {
  sheet('Adresse du serveur', (close) => {
    const inp = h('input', { value: BASE });
    return h('div', {}, inp, h('button', { class: 'btn', onclick: () => { localStorage.setItem('genepi.server', inp.value.trim().replace(/\/$/, '')); location.reload(); } }, 'Enregistrer'));
  });
}

async function calibrate(v) {
  toast('📡 Je prends ta position…');
  const p = await currentPosition();
  if (!p) return toast('Pas de position GPS, réessaie dehors ou près de la fenêtre');
  if (p.acc > 60) toast(`Précision moyenne (${Math.round(p.acc)} m), mais j'enregistre`);
  dispatch('venue.set', { name: v, lat: p.lat, lon: p.lon, by: store.me, ts: serverNow() });
  toast(`📍 ${v} enregistré ici`);
}

// ---------- Calage du plan des pistes (admin) ----------
function openPlanCalib() {
  sheet('Calage du plan', (close) => {
    const wrap = h('div');
    const render = () => {
      const pts = planPoints();
      fill(wrap,
        h('p', { class: 'muted' }, pts.length >= 3
          ? `${pts.length} points calés. Plus il y en a, partout sur le domaine, plus c'est juste.`
          : `${pts.length}/3 points calés : en attendant, le plan utilise des repères approximatifs. Cale au moins 3 points éloignés (bas de la télécabine, Plateau d'Arrondaz, Punta Bagna, Roc d'Arrondaz, Pas du Roc, Lavoir…).`),
        pts.length ? h('div', { class: 'list' }, ...pts.map((p) => h('div', { class: 'item' },
          h('div', { class: 'grow' }, h('b', {}, p.label || 'Point'), h('small', {}, `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)} → pixel ${p.x}, ${p.y}`)),
          h('button', { class: 'btn small ghost', title: 'Supprimer', onclick: () => { dispatch('plan.del', { id: p.id }); render(); } }, icon('close', 16))))) : null,
        h('div', { class: 'actions-2' },
          h('button', { class: 'btn', onclick: () => { close(); planCalib(true); } }, icon('locate', 20), 'Je suis ici'),
          h('button', { class: 'btn ghost', onclick: () => { close(); planCalib(false); } }, 'Coordonnées')));
    };
    render();
    return wrap;
  });
}
function planCalib(gps) {
  sheet(gps ? '📍 Caler le plan sur ma position' : '⌨️ Caler un point connu', (close) => {
    const label = h('input', { placeholder: 'Nom du point (ex. arrivée télécabine)' });
    const coords = gps ? null : h('input', { placeholder: 'Coordonnées, ex. 45.15734, 6.66012 (copiées de Google Maps)' });
    return h('div', {},
      h('p', {}, gps
        ? 'Ta position GPS va être prise, puis tu touches sur le plan l\'endroit exact où tu es.'
        : 'Dans Google Maps, appui long sur l\'endroit : copie les coordonnées et colle-les ici. Ensuite tu touches ce même endroit sur le plan.'),
      label, coords,
      h('button', { class: 'btn big', onclick: async () => {
        let lat, lon;
        if (gps) {
          const p = await currentPosition();
          if (!p) return toast('Pas de position GPS');
          if (p.acc && p.acc > 50) toast(`GPS imprécis (±${Math.round(p.acc)} m), patiente un peu si tu peux`);
          ({ lat, lon } = p);
        } else {
          const m = coords.value.match(/(-?\d+(?:[.,]\d+)?)\s*[,; ]\s*(-?\d+(?:[.,]\d+)?)/);
          if (!m) return toast('Format attendu : 45.15734, 6.66012');
          lat = Number(m[1].replace(',', '.')); lon = Number(m[2].replace(',', '.'));
          if (!(lat > 44 && lat < 47 && lon > 5 && lon < 8)) return toast('Coordonnées hors des Alpes ?');
        }
        close();
        goRadar(lat, lon);
        setTimeout(() => startPlanCalibration({ lat, lon, label: label.value.trim() }), 300);
      } }, 'Ensuite, toucher le plan'));
  });
}

// Bouton à maintenir appuyé (anti-SOS de poche) : la jauge se remplit, relâcher avant annule.
function holdButton(label, ms, action) {
  const fillEl = h('i', { class: 'hold-fill' });
  const txt = h('span', {}, label);
  const btn = h('button', { class: 'btn danger huge hold' }, fillEl, txt);
  let timer = null, done = false;
  const start = (e) => {
    e.preventDefault();
    if (done || timer) return;
    btn.classList.add('holding');
    fillEl.style.transitionDuration = ms + 'ms';
    if (navigator.vibrate) navigator.vibrate(30);
    timer = setTimeout(() => { timer = null; done = true; txt.textContent = 'ENVOYÉ'; if (navigator.vibrate) navigator.vibrate([80, 40, 80]); action(); }, ms);
  };
  const stop = () => {
    if (!timer) return;
    clearTimeout(timer); timer = null;
    btn.classList.remove('holding');
    fillEl.style.transitionDuration = '200ms';
    toast('Maintiens le bouton 2 secondes');
  };
  btn.addEventListener('pointerdown', start);
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, stop);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  return btn;
}

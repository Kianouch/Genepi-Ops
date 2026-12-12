import { h, fill, sheet, toast, hhmm, dayLabel } from '../ui.js';
import { store, dispatch, nameOf, serverNow, isNative, logout, req, pendingCount, LS, BASE } from '../api.js';
import { CHECK_ITEMS } from '../../shared/reducer.js';
import { parisNow } from '../../shared/compute.js';
import { APP_VERSION, checkUpdate, deviceInfo, enableWebPush, sharing, currentPosition } from '../native.js';
import { getLogs, clearLogs, errorCount } from '../log.js';
import { momentEpique } from './radar.js';
import { VENUES } from './genepi.js';
import { uid } from '../ui.js';
import { openAdmin, isAdmin } from './admin.js';

let root, goRadar;
export function mount(el, { onShowOnMap }) { root = el; goRadar = onShowOnMap; update(); }

export function update() {
  if (!root) return;
  const today = parisNow(serverNow()).date;
  const day = store.state.checklist[today] || {};
  const mine = day[store.me] || {};
  const phones = store.settings.phones || [{ label: 'Urgences', number: '112' }];

  const moments = [...store.state.moments].sort((a, b) => b.ts - a.ts);
  const byDate = {};
  for (const m of moments) (byDate[m.date] ||= []).push(m);

  fill(root, 
    h('div', { class: 'card' },
      h('h3', {}, "🏔️ Checklist hors-piste d'aujourd'hui"),
      ...CHECK_ITEMS.map((it) => h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: !!mine[it.id], onchange: (e) => dispatch('check.set', { date: today, user: store.me, item: it.id, value: e.target.checked }) }),
        h('span', {}, it.label))),
      h('div', { class: 'muted' }, ...store.users.filter((u) => u.id !== store.me).map((u) => {
        const n = CHECK_ITEMS.filter((it) => day[u.id]?.[it.id]).length;
        return h('div', {}, `${u.emoji} ${u.name} : ${n}/${CHECK_ITEMS.length}${n === CHECK_ITEMS.length ? ' ✅' : ''}`);
      })),
      h('button', { class: 'btn danger big', onclick: openSOS }, '🆘 SOS'),
      h('div', { class: 'phones' }, ...phones.map((p) => h('a', { class: 'btn ghost', href: 'tel:' + p.number.replace(/\s/g, '') }, `📞 ${p.label} · ${p.number}`)))),

    h('div', { class: 'card' },
      h('h3', {}, '⭐ Moments épiques (pour le montage)'),
      h('button', { class: 'btn gold', onclick: momentEpique }, '⭐ Noter un moment'),
      moments.length ? null : h('p', { class: 'muted' }, 'Rien encore. Faites quelque chose d\'épique.'),
      ...Object.entries(byDate).map(([date, list]) => h('div', {},
        h('div', { class: 'day' }, dayLabel(date)),
        ...list.map((m) => h('div', { class: 'item' },
          h('b', {}, hhmm(m.ts)),
          h('div', { class: 'grow' }, nameOf(m.user), m.note ? h('small', {}, m.note) : null),
          m.lat ? h('button', { class: 'btn small ghost', onclick: () => goRadar(m.lat, m.lon) }, '🗺️') : null,
          h('button', { class: 'btn small ghost', onclick: () => dispatch('moment.del', { id: m.id }) }, '✕')))))),

    h('div', { class: 'card' },
      h('h3', {}, '⚙️ Réglages'),
      h('p', {}, `Connecté : ${nameOf(store.me)} · version ${APP_VERSION}${store.serverVersion ? ' · serveur ' + store.serverVersion : ''}`),
      h('p', { class: 'muted' }, `${store.online ? '🟢 En ligne' : '🔴 Hors ligne'} · ${pendingCount()} modif(s) en attente d'envoi`),
      h('button', { class: 'btn', onclick: () => checkUpdate({ silent: false }) }, '🔄 Vérifier les mises à jour'),
      h('button', { class: 'btn', onclick: sendLogs }, `🐞 Envoyer les logs${errorCount() ? ` (${errorCount()} erreurs)` : ''}`),
      !isNative ? h('button', { class: 'btn', onclick: enableWebPush }, LS.get('webpush', false) ? '🔔 Notifications actives (réactiver)' : '🔔 Activer les notifications') : null,
      isAdmin() ? h('button', { class: 'btn gold', onclick: openAdmin }, '🛠️ Admin') : null,
      h('h3', {}, '🍻 Bars (détection auto des tournées de bière)'),
      ...VENUES.map((v) => {
        const c = store.state.venues?.[v];
        const admin = (store.settings.admins || []).includes(store.me);
        return h('div', { class: 'item' },
          h('div', { class: 'grow' }, h('b', {}, v), h('small', {}, c ? `calibré par ${nameOf(c.by)}` : 'pas encore calibré')),
          admin ? h('button', { class: 'btn small', onclick: () => calibrate(v) }, `Je suis au ${v}`) : null);
      }),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: sharing.on, onchange: (e) => { sharing.on = e.target.checked; } }), h('span', {}, 'Partager ma position sur le radar')),
      isNative ? h('button', { class: 'btn ghost small', onclick: changeServer }, `Serveur : ${BASE}`) : null,
      h('button', { class: 'btn ghost', onclick: logout }, 'Se déconnecter'))
  );
}

export function openSOS() {
  sheet('🆘 Envoyer un SOS ?', (close) => h('div', {},
    h('p', {}, 'Ta position part tout de suite aux deux autres, avec une alerte. En cas de blessé : appelle le 112 d\'abord.'),
    h('button', { class: 'btn danger huge', onclick: async () => {
      const p = await currentPosition();
      const ts = serverNow();
      dispatch('sos.add', { id: 'sos-' + ts, user: store.me, ts, lat: p?.lat ?? null, lon: p?.lon ?? null });
      toast('SOS envoyé');
      close();
    } }, 'ENVOYER LE SOS'),
    h('a', { class: 'btn big', href: 'tel:112' }, '📞 Appeler le 112')), { danger: true });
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
          toast(`Logs envoyés (issue #${r.number}) 👍`);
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

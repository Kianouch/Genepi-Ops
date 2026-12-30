// Écran d'admin : réservé aux comptes listés dans settings.admins (vérifié aussi côté serveur).
import { h, fill, sheet, toast, hhmm } from '../ui.js';
import { req, store, nameOf } from '../api.js';

const KINDS = [['all', 'Tout'], ['op', 'Actions'], ['login', 'Connexions'], ['admin', 'Admin']];
const ago = (ts) => {
  if (!ts) return 'jamais';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return `il y a ${s} s`;
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  return `il y a ${Math.round(s / 86400)} j`;
};
const dur = (ms) => { const m = Math.floor(ms / 60000); return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} j ${Math.floor((m % 1440) / 60)} h`; };
const mo = (b) => `${(b / 1048576).toFixed(1)} Mo`;
const when = (ts) => new Date(ts).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const device = (ua = '') => /Android/.test(ua) ? (ua.match(/Android [\d.]+; ([^;)]+)/)?.[1] || 'Android') : /iPhone/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'PC Windows' : /Mac/.test(ua) ? 'Mac' : ua ? ua.slice(0, 30) : '?';

export const isAdmin = () => (store.settings.admins || []).includes(store.me);

export function openAdmin() {
  let kind = 'all', who = 'all', data = null;
  const body = h('div', { class: 'admin' }, h('p', { class: 'muted' }, 'Chargement…'));
  async function load() {
    try { data = await req('/api/admin'); render(); } catch (e) { fill(body, h('p', {}, '❌ ' + e.message)); }
  }
  function render() {
    const d = data, s = d.server;
    const filtered = d.audit.filter((e) => (kind === 'all' || e.kind === kind) && (who === 'all' || e.user === who));
    fill(body,
      h('button', { class: 'btn small', onclick: load }, '🔄 Rafraîchir'),
      h('h3', {}, 'Serveur'),
      h('p', {}, `v${s.version} · Node ${s.node} · en route depuis ${dur(s.uptime)} · ${mo(s.rss)} de RAM`),
      h('p', {}, d.autoupdate ? `🤖 Mise à jour auto : ${d.autoupdate}` : '🤖 Mise à jour auto : pas encore servi (webhook GitHub)'),
      h('p', {}, d.export ? `💾 Export des comptes : ${d.export.date} à ${hhmm(d.export.at)} (${d.export.dir})` : '💾 Export des comptes : pas encore fait (tous les jours à 6 h)'),
      h('button', { class: 'btn small', onclick: async () => { try { const r = await req('/api/admin/export', { method: 'POST', body: {} }); toast('Exporté dans ' + r.dir); load(); } catch (e) { toast('❌ ' + e.message); } } }, '💾 Exporter maintenant'),
      d.logsKept ? h('p', {}, `🪵 ${d.logsKept.count} envoi(s) de logs gardé(s) sur le serveur (data/logs), dernier ${ago(d.logsKept.at)} : ${d.logsKept.why}`) : null,
      tricountBlock(d.tricount, load),
      d.pistes && h('p', {}, d.pistes.error && !d.pistes.updated ? `⛷️ État des pistes : ⚠️ ${d.pistes.error}` : d.pistes.updated ? `⛷️ État des pistes : ${d.pistes.lifts} remontées, ${d.pistes.trails} pistes (${d.pistes.source === 'lumiplay' ? 'carte interactive' : 'bulletin'}, ${hhmm(d.pistes.updated)})${d.pistes.error ? ` · ⚠️ ${d.pistes.error}` : ''}` : '⛷️ État des pistes : pas encore récupéré'),
      s.storage && h('p', {}, s.storage === 'mariadb' ? `🗄️ MariaDB · séjour « ${s.sejour} »${s.pendingWrites ? ` · ⚠️ ${s.pendingWrites} écriture(s) en attente (base injoignable ?)` : ''}` : '🗄️ Fichier state.json (pas de base configurée)'),
      h('p', { class: 'muted' }, `${s.wsTotal} connexion(s) temps réel · op n°${s.seq} · photos ${d.data.photos.files} (${mo(d.data.photos.bytes)}) · données ${mo(d.data.data.bytes)}`),
      h('p', { class: 'muted' }, `${d.counts.expenses} dépenses · ${d.counts.tournees} tournées · ${d.counts.moments} moments · ${d.counts.rdvs} RDV · ${d.counts.sos} SOS`),
      h('h3', {}, 'Téléphones'),
      ...d.users.map((u) => h('div', { class: 'item' },
        h('span', { class: 'emoji' }, u.emoji || '👤'),
        h('div', { class: 'grow' },
          h('b', {}, `${u.name} ${u.ws ? '🟢' : '⚪'}`),
          h('small', {}, `vu ${ago(u.seen)} · app ${u.app || '?'} · ${device(u.ua)}`),
          h('small', {}, `position ${ago(u.lastPos)} (${u.points} pts) · push ${u.push ? '✓' : '✗'}${u.ip ? ' · IP ' + u.ip : ''}`)))),
      h('h3', {}, 'Connexions bloquées'),
      d.globalLockUntil ? h('p', {}, `⛔ Blocage GLOBAL jusqu'à ${when(d.globalLockUntil)}`) : null,
      d.lockouts.length ? null : h('p', { class: 'muted' }, 'Aucun essai suspect en cours.'),
      ...d.lockouts.map((l) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', {}, l.ip), h('small', {}, l.until ? `bloquée jusqu'à ${when(l.until)}` : `${l.fails} code(s) faux, dernier ${ago(l.last)}`)))),
      d.lockouts.length || d.globalLockUntil ? h('button', { class: 'btn small', onclick: async () => { await req('/api/admin/unlock', { method: 'POST', body: {} }); toast('Blocages levés'); load(); } }, '🔓 Lever les blocages') : null,
      h('h3', {}, 'Avant le départ'),
      h('button', { class: 'btn danger', onclick: () => openReset(load) }, '🧹 Remettre à zéro les données de test'),
      h('h3', {}, 'Journal'),
      h('div', { class: 'chips' }, ...KINDS.map(([k, l]) => h('button', { class: 'chip' + (kind === k ? ' on' : ''), onclick: () => { kind = k; render(); } }, l))),
      h('div', { class: 'chips' }, ...[['all', 'Tous'], ...d.users.map((u) => [u.id, u.emoji + ' ' + u.name])].map(([k, l]) => h('button', { class: 'chip' + (who === k ? ' on' : ''), onclick: () => { who = k; render(); } }, l))),
      filtered.length ? null : h('p', { class: 'muted' }, 'Rien pour ce filtre.'),
      ...filtered.slice(0, 200).map((e) => h('div', { class: 'item log-' + e.kind },
        h('small', { class: 'mono' }, when(e.ts)),
        h('div', { class: 'grow' }, h('b', {}, e.user ? nameOf(e.user) : (e.ip || '—')), h('small', {}, e.text + (e.ip && e.user ? ` · ${e.ip}` : ''))))));
  }
  sheet('🛠️ Admin', body);
  load();
}

// Synchro Tricount (1.14) : état, contrôle d'intégrité, suppressions en masse à valider.
function tricountBlock(t, reload) {
  if (!t || !t.configured) return h('p', { class: 'muted' }, '🧾 Tricount : pas branché (tricount.link dans la config du serveur)');
  const r = t.report || {};
  const act = (action, msg) => async () => {
    try { await req('/api/admin/tricount', { method: 'POST', body: { action } }); toast(msg); reload(); } catch (e) { toast('❌ ' + e.message); }
  };
  const P = t.pendingDeletes;
  return h('div', { class: 'card' },
    h('b', {}, `🧾 Tricount${r.group ? ` · « ${r.group.title} »` : ''}`),
    h('p', {}, t.error ? `❌ ${t.error}` : t.lastRun ? `${t.ok ? '✅' : '⚠️'} Dernière synchro ${ago(t.lastRun)} · ${t.links} ligne(s) liée(s) · soldes ${r.integrity === 'ok' ? 'identiques au centime' : r.integrity === 'écart' ? 'DIFFÉRENTS' : '?'}` : 'Pas encore synchronisé'),
    r.at && h('small', { style: { display: 'block' } }, `Dernier passage : ${r.imported || 0} importée(s), ${r.created || 0} envoyée(s), ${(r.updatedLocal || 0) + (r.updatedRemote || 0)} modifiée(s), ${(r.deletedLocal || 0) + (r.deletedRemote || 0)} supprimée(s)`),
    t.forgotten ? h('small', { style: { display: 'block' } }, `${t.forgotten} entrée(s) Tricount laissées de côté depuis la remise à zéro`) : null,
    t.ignored ? h('small', { style: { display: 'block' } }, `${t.ignored} ligne(s) de l'appli gardées hors Tricount`) : null,
    r.unknownMembers?.length ? h('small', { style: { display: 'block' } }, `Membres Tricount sans compte appli : ${r.unknownMembers.join(', ')}`) : null,
    ...(r.duplicates || []).map((x) => h('small', { style: { display: 'block' } }, `👯 Doublon possible dans Tricount : ${x}`)),
    ...(r.skipped || []).map((x) => h('small', { style: { display: 'block' } }, `⏭️ Ignorée : ${x}`)),
    ...(r.warnings || []).map((x) => h('small', { style: { display: 'block' } }, `⚠️ ${x}`)),
    P && h('div', {},
      h('p', {}, `🛑 ${P.local.length + P.remote.length} suppressions bloquées par sécurité :`),
      P.remote.length ? h('small', { style: { display: 'block' } }, `À supprimer dans Tricount (effacées de l'appli) : ${P.remote.join(', ')}`) : null,
      P.local.length ? h('small', { style: { display: 'block' } }, `À supprimer dans l'appli (effacées de Tricount) : ${P.local.join(', ')}`) : null,
      h('div', { class: 'row' },
        h('button', { class: 'btn small danger', onclick: act('confirm', 'Suppressions faites') }, 'Valider'),
        h('button', { class: 'btn small', onclick: act('dismiss', 'Rien supprimé, tout est gardé') }, 'Tout garder'))),
    h('button', { class: 'btn small', onclick: act('sync', 'Synchro faite') }, '🔄 Synchroniser maintenant'));
}

// Remise à zéro avant le vrai séjour : on choisit quoi vider, puis on confirme en touchant deux fois.
const RESET_PARTS = [
  ['ski', 'Stats de ski et positions', 'Classements, distances, vitesses, traces du radar'],
  ['genepi', 'Génépi', 'Toutes les tournées (et donc leurs lignes dans les comptes)'],
  ['comptes', 'Comptes', 'Toutes les dépenses, sauf celles de départ de la config (les 50 € de Génépi)'],
  ['moments', 'Moments, RDV, SOS, alertes, Loto, risque avalanche', '']
];
function openReset(after) {
  sheet('🧹 Remise à zéro', (close) => {
    const boxes = RESET_PARTS.map(([id]) => h('input', { type: 'checkbox', checked: true, 'data-id': id }));
    let armed = false;
    const go = h('button', { class: 'btn danger big', onclick: async () => {
      const parts = boxes.filter((b) => b.checked).map((b) => b.dataset.id);
      if (!parts.length) return toast('Coche au moins une case');
      if (!armed) { armed = true; go.textContent = '⚠️ Sûr ? Touche encore pour tout effacer'; setTimeout(() => { armed = false; go.textContent = 'Remettre à zéro'; }, 5000); return; }
      try { await req('/api/admin/reset', { method: 'POST', body: { parts } }); toast('Remis à zéro, bon séjour 🎿'); close(); after?.(); }
      catch (e) { toast('❌ ' + e.message); }
    } }, 'Remettre à zéro');
    return h('div', {},
      h('p', {}, 'À faire le jour du départ, une fois les tests finis. Ça vaut pour les 3 téléphones et ça ne se défait pas.'),
      ...RESET_PARTS.map(([id, t, sub], i) => h('label', { class: 'reset-opt' }, boxes[i], h('div', {}, h('b', {}, t), sub ? h('small', { style: { display: 'block' } }, sub) : null))),
      store.tricount ? h('p', { class: 'muted' }, "Tricount est branché : rien n'est effacé dans Tricount. Les lignes déjà envoyées y restent (efface-les à la main dans Tricount si besoin) et ne reviennent pas dans l'appli.") : null,
      h('p', { class: 'muted' }, 'Restent : les comptes et codes, le calage du plan et des bars, les achievements perso (ils repartent de zéro avec les données).'),
      go);
  });
}

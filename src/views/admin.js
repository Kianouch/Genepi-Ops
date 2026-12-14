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

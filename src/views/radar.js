import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { h, fill, sheet, toast, ago, hhmm, uid, chips } from '../ui.js';
import { store, dispatch, nameOf, userOf, serverNow, req } from '../api.js';
import { addDays } from '../../shared/compute.js';
import { log } from '../log.js';
import { distM, parisNow } from '../../shared/compute.js';
import { sharing, shareAllowed, getLastFix, currentPosition, startTracking } from '../native.js';

let map, layer, root, listEl, rdvEl, shareBtn, statsEl;
let statsDay = 0, statsData = null;
const fmtDist = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);

export function mount(el) {
  root = el;
  const mapEl = h('div', { class: 'map' });
  listEl = h('div', { class: 'list' });
  rdvEl = h('div');
  shareBtn = h('button', { class: 'btn small ghost', onclick: () => { sharing.on = !sharing.on; update(); toast(sharing.on ? 'Partage de position activé' : 'Partage coupé, tu es invisible 🥷'); } });
  el.append(
    mapEl,
    h('div', { class: 'row gap' },
      h('button', { class: 'btn big', onclick: openRdv }, '📍 RDV'),
      h('button', { class: 'btn big gold', onclick: momentEpique }, '⭐ Moment épique')),
    rdvEl,
    h('h3', {}, 'La bande'),
    listEl,
    h('div', { class: 'row' }, shareBtn),
    statsEl = h('div', { class: 'card' })
  );
  loadStats();
  setInterval(loadStats, 5 * 60e3);
  const s = store.settings || {};
  map = L.map(mapEl, { zoomControl: false, attributionControl: true }).setView(s.mapCenter || [45.19, 6.65], 14);
  L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, subdomains: 'abc', attribution: '© OpenStreetMap, SRTM · © OpenTopoMap (CC-BY-SA)' }).addTo(map);
  L.tileLayer('https://tiles.opensnowmap.org/pistes/{z}/{x}/{y}.png', { maxZoom: 18, attribution: 'Pistes © OpenSnowMap' }).addTo(map);
  layer = L.layerGroup().addTo(map);
  startTracking();
  update();
}

export function show() { setTimeout(() => map?.invalidateSize(), 50); loadStats(); }

export function focus(lat, lon) { map?.setView([lat, lon], 16); }

export function update() {
  if (!root) return;
  const now = serverNow();
  layer.clearLayers();
  const me = store.me;
  const myFix = getLastFix() || store.positions[me];
  for (const u of store.users) {
    const p = u.id === me ? myFix : store.positions[u.id];
    if (!p) continue;
    const old = now - p.ts > 15 * 60e3;
    L.marker([p.lat, p.lon], {
      icon: L.divIcon({ className: 'pin' + (u.id === me ? ' me' : '') + (old ? ' old' : ''), html: `<span>${u.emoji || '⛷️'}</span><b>${u.name}</b>`, iconSize: [60, 44], iconAnchor: [30, 40] })
    }).addTo(layer);
  }
  for (const a of [...store.state.sos, ...store.state.alerts].filter((x) => !x.ack && x.lat)) {
    L.circleMarker([a.lat, a.lon], { radius: 18, color: '#d32f2f', weight: 4, fillOpacity: 0.2 }).addTo(layer);
  }

  listEl.replaceChildren(...store.users.map((u) => {
    const p = u.id === me ? myFix : store.positions[u.id];
    const d = p && myFix && u.id !== me ? distM(p, myFix) : null;
    return h('div', { class: 'item', onclick: () => p && focus(p.lat, p.lon) },
      h('span', { class: 'emoji' }, u.emoji || '⛷️'),
      h('div', { class: 'grow' }, h('b', {}, u.name + (u.id === me ? ' (toi)' : '')), h('small', {}, p ? `vu ${ago(p.ts, now)}` + (p.alt ? ` · ${Math.round(p.alt)} m` : '') : 'pas encore de position')),
      d !== null ? h('span', { class: 'tag' }, fmtDist(d)) : null);
  }));

  const today = parisNow(now).date;
  const rdvs = store.state.rdvs.filter((r) => r.date === today && r.until > now - 30 * 60e3).sort((a, b) => a.until - b.until);
  rdvEl.replaceChildren(...rdvs.map((r) => h('div', { class: 'card rdv' },
    h('div', { class: 'grow' }, h('b', {}, `📍 ${r.place} à ${r.time}`), h('small', {}, `par ${nameOf(r.by)}`)),
    h('button', { class: 'btn small ghost', onclick: () => dispatch('rdv.del', { id: r.id }) }, '✕'))));

  renderStats();
  const why = shareAllowed(myFix);
  shareBtn.textContent = sharing.on ? `🟢 Position partagée${why ? ' (en pause : ' + why + ')' : ''} · couper` : '🔴 Partage coupé · réactiver';
}

function openRdv() {
  const places = (store.settings.places || ['Appart']).map((p) => ({ id: p, label: p }));
  const plus = [15, 30, 45, 60].map((m) => ({ id: m, label: `+${m} min` }));
  sheet('Rendez-vous', (close) => {
    const pl = chips(places, places[0].id);
    const custom = h('input', { placeholder: 'Ou tape un lieu (ex. télésiège du Jeu)' });
    const when = chips(plus, 30);
    return h('div', {}, h('label', {}, 'Où'), pl, custom, h('label', {}, 'Quand'), when,
      h('button', { class: 'btn big', onclick: () => {
        const at = serverNow() + when.value() * 60e3;
        const id = uid();
        dispatch('rdv.add', { id, by: store.me, place: custom.value.trim() || pl.value(), time: hhmm(at), until: at, date: parisNow(at).date, ts: serverNow() });
        toast('RDV envoyé aux potes');
        close();
      } }, 'Envoyer'));
  });
}

async function momentEpique() {
  const p = await currentPosition();
  const ts = serverNow();
  dispatch('moment.add', { id: uid(), user: store.me, ts, date: parisNow(ts).date, lat: p?.lat ?? null, lon: p?.lon ?? null });
  toast(`⭐ Moment épique noté à ${hhmm(ts)}. Pense au rush GoPro !`);
}
export { momentEpique };

// ---------- Stats de ski (gros grain) ----------
async function loadStats() {
  const date = addDays(parisNow(serverNow()).date, -statsDay);
  try { statsData = await req('/api/stats?date=' + date); } catch (e) { log('warn', 'stats', e.message); }
  renderStats();
}

const AWARDS = [
  { key: 'descent', emoji: '👑', label: 'Roi du dénivelé', fmt: (v) => `${v} m` },
  { key: 'km', emoji: '🚀', label: 'Bouffeur de km', fmt: (v) => `${String(v).replace('.', ',')} km` },
  { key: 'altMax', emoji: '🦅', label: 'Le plus haut', fmt: (v) => `${Math.round(v)} m` },
  { key: 'minutes', emoji: '⏱️', label: 'Stakhanov', fmt: (v) => `${Math.floor(v / 60)} h ${String(v % 60).padStart(2, '0')}` }
];

function renderStats() {
  if (!statsEl) return;
  const day = chips([{ id: 0, label: "Aujourd'hui" }, { id: 1, label: 'Hier' }, { id: 2, label: 'Avant-hier' }], statsDay, { onChange: (v) => { statsDay = v; loadStats(); } });
  const st = statsData?.stats || {};
  const users = store.users.filter((u) => st[u.id]?.points > 1);
  const best = (k) => { const vals = users.map((u) => st[u.id][k] ?? -1); const m = Math.max(...vals); return m > 0 ? users.filter((u, i) => vals[i] === m) : []; };
  const hm = (v) => `${Math.floor(v / 60)}h${String(v % 60).padStart(2, '0')}`;
  fill(statsEl,
    h('h3', {}, '🏆 Classement du jour'),
    day,
    users.length ? null : h('p', { class: 'muted' }, 'Pas encore de données : ça se remplit tout seul avec le radar pendant le ski.'),
    users.length ? h('div', { class: 'badges' }, ...AWARDS.slice(0, 3).map((a) => {
      const w = best(a.key);
      return h('div', { class: 'badge' }, h('div', { class: 'big-emoji' }, a.emoji), h('b', {}, a.label), h('div', {}, w.length ? w.map((u) => u.name).join(', ') : '—'), h('small', {}, w.length ? a.fmt(st[w[0].id][a.key]) : ''));
    })) : null,
    users.length ? h('table', { class: 'tbl' },
      h('tr', {}, h('th', {}, ''), h('th', {}, 'km*'), h('th', {}, 'D-'), h('th', {}, 'Alt. max'), h('th', {}, 'Ski')),
      ...users.map((u) => { const x = st[u.id]; return h('tr', {}, h('td', {}, `${u.emoji} ${u.name}`), h('td', {}, String(x.km).replace('.', ',')), h('td', {}, x.descent ? `${x.descent} m` : '—'), h('td', {}, x.altMax != null ? `${Math.round(x.altMax)} m` : '—'), h('td', {}, hm(x.minutes))); })) : null,
    h('small', { class: 'muted' }, 'Estimé à partir des points du radar (un toutes les 2 min) : ordre de grandeur, pas du Slopes. *km remontées comprises.')
  );
}

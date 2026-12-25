import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { h, fill, sheet, toast, ago, hhmm, uid, chips, dayLabel } from '../ui.js';
import { people, store, dispatch, nameOf, userOf, serverNow, req, authedUrl, LS, nativeActive, nativeName, pendingCount, pendingPhotos, flush, flushPhotos } from '../api.js';
import { makeWarp, activePoints } from '../../shared/planwarp.js';
import { addDays } from '../../shared/compute.js';
import { log } from '../log.js';
import { distM, parisNow } from '../../shared/compute.js';
import { icon } from '../icons.js';
import { sharing, shareAllowed, getLastFix, currentPosition, updateTracking } from '../native.js';

let map, layer, plan = null, planEl, planNote, syncEl, root, mapWrap, toggleBtn, mode = 'topo', wanted = LS.get('mapMode', 'plan'), listEl, rdvEl, shareBtn, statsEl;
let statsDay = 0, statsData = null;
const fmtDist = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);

export function mount(el) {
  root = el;
  const mapEl = h('div', { class: 'map-layer' });
  planEl = h('div', { class: 'map-layer plan-layer' });
  toggleBtn = h('button', { class: 'map-fab map-toggle', onclick: () => { wanted = mode === 'plan' ? 'topo' : 'plan'; LS.set('mapMode', wanted); setMode(wanted); } });
  const locBtn = h('button', { class: 'map-fab map-locate', title: 'Me localiser', 'aria-label': 'Me localiser', onclick: locateMe }, icon('locate', 24));
  planNote = h('div', { class: 'plan-note' });
  mapWrap = h('div', { class: 'map' }, mapEl, planEl, planNote, toggleBtn, locBtn);
  listEl = h('div', { class: 'list' });
  rdvEl = h('div');
  shareBtn = h('button', { class: 'btn ghost', onclick: () => { sharing.on = !sharing.on; update(); toast(sharing.on ? 'Partage de position activé' : 'Partage coupé, tu es invisible 🥷'); } });
  el.append(
    mapWrap,
    syncEl = h('div', { class: 'sync-line', onclick: () => { flush(); flushPhotos(); toast('Envoi en cours…'); } }),
    h('div', { class: 'actions-2' },
      h('button', { class: 'btn big', onclick: openRdv }, icon('pin', 20), 'Rendez-vous'),
      h('button', { class: 'btn big gold', onclick: momentEpique }, icon('star', 20), 'Moment épique')),
    rdvEl,
    h('h3', {}, 'La bande'),
    listEl,
    h('div', { style: { margin: '10px 0' } }, shareBtn),
    h('h3', {}, 'Classement du jour'),
    statsEl = h('div', { class: 'card' })
  );
  loadStats();
  setInterval(() => { if (document.visibilityState === 'visible') loadStats(); }, 5 * 60e3);
  const s = store.settings || {};
  map = L.map(mapEl, { zoomControl: false, attributionControl: true }).setView(s.mapCenter || [45.19, 6.65], 14);
  L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, subdomains: 'abc', attribution: '© OpenStreetMap, SRTM · © OpenTopoMap (CC-BY-SA)' }).addTo(map);
  L.tileLayer('https://tiles.opensnowmap.org/pistes/{z}/{x}/{y}.png', { maxZoom: 18, attribution: 'Pistes © OpenSnowMap' }).addTo(map);
  layer = L.layerGroup().addTo(map);
  initPlan(planEl);
  updateTracking();
  update();
}

function renderSync() {
  if (!syncEl) return;
  const n = pendingCount(), ph = pendingPhotos();
  const wait = [n ? `${n} modif${n > 1 ? 's' : ''}` : '', ph ? `${ph} photo${ph > 1 ? 's' : ''}` : ''].filter(Boolean).join(' + ');
  const last = store.lastSync ? ago(store.lastSync, Date.now()) : 'jamais';
  syncEl.className = 'sync-line ' + (store.online ? (wait ? 'wait' : 'ok') : 'off');
  syncEl.replaceChildren(icon(store.online ? (wait ? 'refresh' : 'check') : 'wifiOff', 16), `Synchro ${last}${wait ? ` · ${wait} en attente` : ' · tout est parti'}`);
}
setInterval(() => { if (document.visibilityState === 'visible') renderSync(); }, 15e3);

export function show() { setTimeout(() => { map?.invalidateSize(); plan?.map.invalidateSize(); }, 50); loadStats(); }

export function focus(lat, lon) {
  if (mode === 'plan' && plan?.warp) { const q = plan.warp(lat, lon); plan.map.setView([-q.y, q.x], 1); return; }
  map?.setView([lat, lon], 16);
}

// ---------- Plan des pistes (image recalée sur le GPS) ----------
function planAvailable() { return !!store.settings.plan?.available; }
function initPlan(el) {
  if (plan || !planAvailable() || el.dataset.init) { setMode(wanted); return; }
  el.dataset.init = 1;
  const img = new Image();
  img.onload = () => {
    const W = img.naturalWidth, H = img.naturalHeight;
    const m = L.map(el, { crs: L.CRS.Simple, minZoom: -2, maxZoom: 2, zoomSnap: 0.25, zoomControl: false, attributionControl: true, maxBoundsViscosity: 0.8 });
    const bounds = [[-H, 0], [0, W]];
    L.imageOverlay(img.src, bounds, { attribution: 'Plan © Valfréjus / Kaliblue' }).addTo(m);
    m.setMaxBounds([[-H - 200, -200], [200, W + 200]]);
    m.fitBounds(bounds);
    plan = { map: m, W, H, layer: L.layerGroup().addTo(m), warp: null, key: '' };
    m.on('click', (e) => onPlanClick(e));
    setMode(wanted);
    update();
  };
  img.onerror = () => { log('warn', 'plan des pistes introuvable'); delete el.dataset.init; };
  authedUrl(`/api/plan.jpg?v=${store.settings.plan.v || 0}`).then((u) => { img.src = u; }, () => img.onerror());
}
function setMode(m) {
  mode = m === 'plan' && plan ? 'plan' : 'topo';
  if (!mapWrap) return;
  mapWrap.classList.toggle('show-plan', mode === 'plan' && !!plan);
  toggleBtn.style.display = planAvailable() ? '' : 'none';
  toggleBtn.replaceChildren(icon('layers', 20), mode === 'plan' ? 'Carte' : 'Plan des pistes');
  setTimeout(() => { map?.invalidateSize(); plan?.map.invalidateSize(); }, 30);
}
const PLAN_RADIUS = 3000; // au-delà de 3 km du point de calage le plus proche : hors du plan, on n'extrapole pas
function planDist(lat, lon) {
  const pts = activePoints(store.settings.plan?.seeds, store.state.planPoints);
  return Math.min(...pts.map((p) => distM({ lat, lon }, p)));
}
const onPlan = (lat, lon) => planDist(lat, lon) <= PLAN_RADIUS;
async function locateMe() {
  let p = getLastFix() || store.positions[store.me];
  if (!p || serverNow() - p.ts > 60e3) p = (await currentPosition()) || p;
  if (!p) return toast('Pas de position GPS pour l\'instant');
  if (mode === 'plan' && plan) {
    if (!onPlan(p.lat, p.lon)) {
      const d = planDist(p.lat, p.lon);
      return toast(`Tu es hors du domaine, à ${fmtDist(d)} de la station. Passe sur la carte pour te voir.`, 4000);
    }
    const q = planWarp()(p.lat, p.lon);
    plan.map.setView([-q.y, q.x], Math.max(plan.map.getZoom(), 0.5));
  } else {
    map.setView([p.lat, p.lon], Math.max(map.getZoom(), 15));
  }
}
function planWarp() {
  const pts = activePoints(store.settings.plan?.seeds, store.state.planPoints);
  const key = JSON.stringify(pts);
  if (plan.key !== key) { plan.key = key; plan.warp = makeWarp(pts); }
  return plan.warp;
}
let calib = null; // { lat, lon, label } en attente du tap sur le plan
function onPlanClick(e) {
  if (!calib) return;
  const x = Math.round(e.latlng.lng), y = Math.round(-e.latlng.lat);
  const c = calib; calib = null;
  mapWrap.classList.remove('calibrating');
  dispatch('plan.point', { id: uid(), x, y, lat: c.lat, lon: c.lon, label: c.label, by: store.me, ts: serverNow() });
  toast(`📌 Point calé : ${c.label || 'sans nom'}`);
}
export function startPlanCalibration({ lat, lon, label }) {
  if (!plan) { toast('Le plan n\'est pas chargé'); return; }
  calib = { lat, lon, label };
  wanted = 'plan'; setMode('plan');
  mapWrap.classList.add('calibrating');
  toast('Touche le plan à l\'endroit exact de ce point', 4000);
}
export const planPoints = () => Object.entries(store.state.planPoints || {}).map(([id, p]) => ({ id, ...p }));
function drawPlan(now, me, myFix) {
  if (!plan) return;
  plan.layer.clearLayers();
  const warp = planWarp();
  if (!warp) return;
  const admin = (store.settings.admins || []).includes(me);
  if (admin) for (const p of planPoints()) L.circleMarker([-p.y, p.x], { radius: 5, color: '#ffd166', weight: 2, fillOpacity: 0.6 }).bindTooltip(p.label || 'calage').addTo(plan.layer);
  const away = [];
  for (const u of store.users) {
    const p = u.id === me ? myFix : store.positions[u.id];
    if (!p) continue;
    if (!onPlan(p.lat, p.lon)) { away.push(u); continue; }
    const q = warp(p.lat, p.lon);
    const old = now - p.ts > 15 * 60e3;
    L.marker([-q.y, q.x], {
      icon: L.divIcon({ className: 'pin' + (u.id === me ? ' me' : '') + (old ? ' old' : ''), html: `<span>${u.emoji || '⛷️'}</span><b>${u.name}</b>`, iconSize: [60, 44], iconAnchor: [30, 40] })
    }).addTo(plan.layer);
  }
  planNote.textContent = away.length ? `🏙️ Hors station : ${away.map((u) => u.emoji + ' ' + u.name).join(', ')}` : '';
  planNote.style.display = away.length ? '' : 'none';
}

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
  if (!plan && planEl) initPlan(planEl);
  drawPlan(now, me, myFix);
  if (plan) for (const a of [...store.state.sos, ...store.state.alerts].filter((x) => !x.ack && x.lat)) {
    const q = plan.warp?.(a.lat, a.lon);
    if (q && onPlan(a.lat, a.lon)) L.circleMarker([-q.y, q.x], { radius: 18, color: '#d32f2f', weight: 4, fillOpacity: 0.2 }).addTo(plan.layer);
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
    icon('pin', 22), h('div', { class: 'grow' }, h('b', {}, `${r.place} à ${r.time}`), h('small', {}, `par ${nameOf(r.by)}`)),
    h('button', { class: 'btn small ghost', onclick: () => dispatch('rdv.del', { id: r.id }), title: 'Annuler' }, icon('close', 16)))));

  renderStats();
  renderSync();
  const why = shareAllowed(myFix);
  if (nativeActive()) { shareBtn.replaceChildren(icon('phone', 18), `Ta position vient de ${nativeName()}`); return; }
  shareBtn.replaceChildren(icon('share', 18), sharing.on ? `Position partagée${why ? ' (en pause : ' + why + ')' : ''} · couper` : 'Partage coupé · réactiver');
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
  const users = people().filter((u) => st[u.id]?.points > 1);
  const best = (k) => { const vals = users.map((u) => st[u.id][k] ?? -1); const m = Math.max(...vals); return m > 0 ? users.filter((u, i) => vals[i] === m) : []; };
  const hm = (v) => `${Math.floor(v / 60)}h${String(v % 60).padStart(2, '0')}`;
  fill(statsEl,
    day,
    users.length ? null : h('p', { class: 'muted' }, 'Pas encore de données : ça se remplit tout seul avec le radar pendant le ski.'),
    users.length ? h('div', { class: 'badges' }, ...AWARDS.slice(0, 3).map((a) => {
      const w = best(a.key);
      return h('div', { class: 'badge' }, h('div', { class: 'big-emoji' }, a.emoji), h('b', {}, a.label), h('div', {}, w.length ? w.map((u) => u.name).join(', ') : '—'), h('small', {}, w.length ? a.fmt(st[w[0].id][a.key]) : ''));
    })) : null,
    users.length ? h('table', { class: 'tbl' },
      h('tr', {}, h('th', {}, ''), h('th', {}, 'km*'), h('th', {}, 'D-'), h('th', {}, 'Alt. max'), h('th', {}, 'Ski')),
      ...users.map((u) => { const x = st[u.id]; return h('tr', {}, h('td', {}, `${u.emoji} ${u.name}`, x.source ? h('small', { style: { display: 'block' } }, `📥 ${x.source}`) : null), h('td', {}, String(x.km).replace('.', ',')), h('td', {}, x.descent ? `${x.descent} m` : '—'), h('td', {}, x.altMax != null ? `${Math.round(x.altMax)} m` : '—'), h('td', {}, hm(x.minutes))); })) : null,
    h('small', { class: 'muted' }, 'Estimé à partir des points du radar, ou d\'une trace importée (📥) quand elle en dit plus. Ordre de grandeur, pas du Slopes. *km remontées comprises.'),
    h('button', { class: 'btn ghost small', onclick: openImport }, '📥 Importer une trace (Strava, Garmin, Google Maps…)')
  );
}

// ---------- Import d'une trace d'une autre appli (1.16) ----------
const IMPORT_HELP = [
  ['Strava', "Sur strava.com (navigateur, version ordinateur) : ouvre l'activité, menu « … », « Exporter au format GPX » (pas possible depuis l'appli mobile)."],
  ['Garmin, Coros, Suunto, Polar', "Garmin Connect : l'activité, roue dentée, « Exporter au format GPX » (ou « Exporter l'original », puis décompresse le .zip pour garder le .fit). Les autres : export GPX ou FIT depuis leur site."],
  ['Google Maps', "Appli Maps : ta photo, « Vos données dans Maps » (ou Paramètres › Contenu personnel), « Exporter les données de Timeline ». Ça donne un fichier Timeline.json : seuls les jours du séjour sont gardés. Moins précis (un point toutes les quelques minutes)."],
  ['Applis de ski et autres', "Toute appli qui exporte un fichier GPX, TCX, FIT ou KML (Slopes, Ski Tracks, Komoot, OsmAnd…)."]
];
function openImport() {
  sheet('📥 Importer une trace', (close) => {
    const out = h('div', {});
    const input = h('input', { type: 'file', accept: '.gpx,.tcx,.fit,.kml,.json,.gz,application/gpx+xml,application/json', style: { display: 'none' }, onchange: async () => {
      const f = input.files?.[0];
      if (!f) return;
      fill(out, h('p', { class: 'muted' }, `Lecture de ${f.name}…`));
      try {
        const r = await req('/api/import?name=' + encodeURIComponent(f.name), { method: 'POST', raw: f, headers: { 'Content-Type': 'application/octet-stream' } });
        fill(out, h('p', {}, '✅ Importé :'), ...r.days.map((d) => h('div', { class: 'item' }, h('div', { class: 'grow' },
          h('b', {}, `${dayLabel(d.date)} · ${d.source}`),
          h('small', {}, `${String(d.km).replace('.', ',')} km · D- ${d.descent} m${d.altMax != null ? ` · alt. max ${Math.round(d.altMax)} m` : ''}${d.onDomain ? '' : ' · hors du domaine skiable'}`)))));
        toast('Trace importée');
        loadStats();
      } catch (e) { fill(out, h('p', {}, '❌ ' + e.message)); }
      input.value = '';
    } });
    return h('div', {},
      h('p', {}, 'Ta journée a été mieux enregistrée par une autre appli ? Envoie son fichier : tes stats du jour (km, dénivelé, altitude max, temps de ski) seront calculées à partir de lui. Ça ne touche que tes stats, pas celles des potes.'),
      h('button', { class: 'btn big', onclick: () => input.click() }, 'Choisir un fichier'), input, out,
      h('h3', {}, 'Récupérer le fichier'),
      ...IMPORT_HELP.map(([t, d]) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', {}, t), h('small', {}, d)))),
      h('p', { class: 'muted' }, "Pourquoi pas de connexion directe à Strava ? Depuis fin 2024, Strava interdit aux applis de montrer tes données à d'autres que toi : impossible pour un classement entre potes. Le fichier, lui, c'est toi qui le donnes."));
  });
}

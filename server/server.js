// Serveur Génépi Ops : API + WebSocket + fichiers statiques. Natif, sans Docker.
// Config : server/config.json (jamais dans le dépôt). Voir deploy/config.example.json.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import * as webpush from 'web-push';
import { emptyState, apply, NOTIFY_TYPES } from '../shared/reducer.js';
import { parisNow, distM, toCSV, skiStats, balances, settlements, ledger, isPerson } from '../shared/compute.js';
import { unlockedMap, allAchievements } from '../shared/achievements.js';
import { openStore, KEEP_MS, participantsOf } from './store.js';
import { createWebcams } from './webcam.js';
import { createPistes } from './pistes.js';
import { createTricount } from './tricount.js';
import { parseTrack, thin } from './imports.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CONFIG_PATH = process.env.GENEPI_CONFIG || path.join(HERE, 'config.json');
const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
const PORT = Number(process.env.PORT || cfg.port || 8787);
const DATA = path.resolve(HERE, cfg.dataDir || '../data');
const PHOTOS = path.join(DATA, 'photos');
const FILM = path.join(DATA, 'film'); // film du séjour d'avant : voiture.mp4, tel.mp4 et leurs .jpg, déposés à la main (jamais dans le dépôt)
const DIST = path.join(ROOT, 'dist');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version.replace(/^(\d+\.\d+)\.0$/, '$1'); // 1.0.0 -> 1.0
fs.mkdirSync(PHOTOS, { recursive: true });

const users = participantsOf(cfg); // participants du séjour courant : [{id,name,emoji,code,from,until}]
// Les vraies personnes (sans la voiture, l'appart…) : comptes, Génépi, classements, Loto, Tricount, alertes.
const people = users.filter(isPerson);
const settings = {
  appart: cfg.appart || { lat: 45.2065, lon: 6.6528, radius: 200 },
  skiHours: cfg.skiHours || [8.5, 17.5],
  domain: cfg.domain || { minLat: 45.15, maxLat: 45.23, minLon: 6.6, maxLon: 6.7 },
  mapCenter: cfg.mapCenter || [45.19, 6.65],
  phones: cfg.phones || [{ label: 'Urgences', number: '112' }],
  places: cfg.places || ['Appart', 'Bas des pistes', 'Sommet Punta Bagna', 'Télésiège'],
  githubRepo: cfg.githubRepo || 'Kianouch/Genepi-Ops',
  achievementNames: cfg.achievementNames || {}, // renommages perso (id -> nom), hors dépôt
  customAchievements: cfg.customAchievements || [], // achievements perso (règles), hors dépôt
  admins: cfg.admins || [people[0]?.id || users[0]?.id],
  sejour: { slug: cfg.sejour?.slug || null, name: cfg.sejour?.name || null }, // séjour courant (pour une future appli multi-séjours)
  // Loto Lose : tous les soirs vers 19 h au Celtic pendant le séjour (rappel à 18 h 45).
  loto: {
    from: cfg.lotoFrom || '2027-01-02',
    until: cfg.lotoUntil || people.map((u) => u.until).filter(Boolean).sort().at(-1) || '2027-01-12',
    time: cfg.lotoTime || '19:00',
    remind: cfg.lotoRemind || '18:45',
    place: cfg.lotoPlace || 'Celtic'
  }, // seuls eux calibrent les bars
  // GPS des téléphones : uniquement pendant le séjour (et aux heures de ski), pour épargner la batterie le reste du temps.
  gps: {
    from: cfg.gpsFrom || people.map((u) => u.from).filter(Boolean).sort()[0] || cfg.lotoFrom || '2027-01-02',
    until: cfg.gpsUntil || people.map((u) => u.until).filter(Boolean).sort().at(-1) || '2027-01-12'
  },
  // Plan des pistes (image hors dépôt, déposée dans data/plan.jpg) et points de départ approximatifs du calage.
  plan: {
    seeds: cfg.planSeeds || [
      { x: 350, y: 1140, lat: 45.1740, lon: 6.6534, label: 'Valfréjus 1550 (télécabine)' },
      { x: 835, y: 632, lat: 45.1575, lon: 6.6600, label: 'Plateau d\'Arrondaz 2222 (estimé)' },
      { x: 752, y: 128, lat: 45.1450, lon: 6.7113, label: 'Cime du Grand Vallon 3129' }
    ]
  }
};

const planVersion = () => { try { return Math.round(fs.statSync(PLAN_IMG).mtimeMs); } catch { return 0; } };

// ---------- État ----------
// Stockage : MariaDB si la config a un bloc "db", sinon data/state.json (voir store.js).
const PLAN_IMG = path.resolve(HERE, cfg.planImage || path.join(DATA, 'plan.jpg'));
const store = await openStore(cfg, { dataDir: DATA, log });
let state = emptyState();
let positions = {}; // user -> [{lat,lon,acc,ts}] (48 h en mémoire)
let pushSubs = {}; // user -> [subscription]
let recent = []; // [{seq, op}] pour le rattrapage en arrière-plan
let meta = { bulletinSent: null, alerted: {} };
let auditLog = [];
{
  const saved = await store.load();
  if (saved.snapshot || saved.replay.length) {
    state = Object.assign(emptyState(), saved.snapshot);
    for (const { seq, op } of saved.replay) { apply(state, op); state.seq = seq; } // actions depuis la dernière photo
    positions = saved.positions;
    if (saved.meta?.resetAt) for (const u in positions) positions[u] = positions[u].filter((x) => x.ts > saved.meta.resetAt);
    pushSubs = saved.pushSubs || {};
    meta = Object.assign(meta, saved.meta);
    recent = saved.recent;
    if (saved.replay.length) log(`état rechargé : ${saved.replay.length} action(s) rejouée(s), seq ${state.seq}`);
  } else {
    for (const op of cfg.seed || []) if (apply(state, op)) { state.seq++; store.appendOp(state.seq, op, null); }
    pushSubs = saved.pushSubs || {};
  }
  auditLog = saved.audit;
}
let saveTimer = null;
function saveNow(opts) {
  clearTimeout(saveTimer); saveTimer = null;
  store.save({ state, positions, pushSubs, meta, recent }, opts);
}
// Écriture groupée : 0,5 s après une action, 5 s après une simple position GPS (en mode fichier, le fichier pèse
// surtout par les positions, inutile de le réécrire avec fsync à chaque point). Un arrêt propre écrit ce qui attend.
let saveDue = 0;
function save(ms = 500) {
  const due = Date.now() + ms;
  if (saveTimer && saveDue <= due) return;
  clearTimeout(saveTimer);
  saveDue = due;
  saveTimer = setTimeout(saveNow, ms);
}
// Arrêt propre (genepi-update, redémarrage, reboot) : on écrit ce qui est en attente avant de partir.
let stopping = false;
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
  process.on(sig, async () => {
    if (stopping) return;
    stopping = true;
    console.log(new Date().toISOString(), `arrêt (${sig}) : sauvegarde…`);
    try { if (typeof server !== 'undefined') server.close(); } catch {}
    try { saveNow({ force: true }); await store.close(); } catch (e) { console.error('sauvegarde à l\'arrêt', e); }
    process.exit(0);
  });
}
save();
log(store.kind === 'mariadb' ? `stockage : MariaDB, séjour « ${store.sejour.name} » (${store.sejour.slug}, n°${store.sejour.id})` : 'stockage : fichier data/state.json');

// ---------- Auth ----------
// Code perso par pote (users[].code) ; à défaut, le code d'invitation commun.
// Le jeton dépend du code : changer un code déconnecte l'appareil qui l'utilisait.
const codeOf = (user) => users.find((u) => u.id === user)?.code || cfg.inviteCode;
const sign = (user) => user + '.' + crypto.createHmac('sha256', cfg.secret).update(user + ':' + codeOf(user)).digest('base64url').slice(0, 32);
const sameText = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function auth(req, url) {
  const raw = (req.headers.authorization || '').replace(/^Bearer /, '') || url.searchParams.get('t') || '';
  const user = raw.split('.')[0];
  if (!users.find((u) => u.id === user)) return null;
  const a = Buffer.from(sign(user)), b = Buffer.from(raw);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? user : null;
}

// ---------- Web push (iPhone en web app) ----------
if (cfg.vapid) webpush.setVapidDetails('mailto:' + (cfg.vapid.contact || 'genepi@example.com'), cfg.vapid.publicKey, cfg.vapid.privateKey);
async function pushTo(exceptUser, payload, { android = true, only } = {}) {
  if (android) logNotif(exceptUser, payload, only);
  if (!cfg.vapid) return;
  const body = JSON.stringify(payload);
  // Tous les téléphones en parallèle : un service de push lent ne retarde plus les autres.
  await Promise.all(Object.entries(pushSubs).filter(([user]) => user !== exceptUser).flatMap(([user, subs]) => subs.map(async (sub) => {
    try { await webpush.sendNotification(sub, body); }
    catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) { pushSubs[user] = (pushSubs[user] || []).filter((s) => s.endpoint !== sub.endpoint); save(); }
      else log('push', e.statusCode || e.message);
    }
  })));
}

// ---------- Notifs Android (service BandeService de l'appli, sans Firebase) ----------
// Le téléphone garde une requête GET /api/notifs ouverte ; on y répond dès qu'il y a une notif pour lui, sinon au
// bout de `wait` secondes. Les dernières notifs sont gardées (meta) : un téléphone hors réseau rattrape au retour.
const notifWaiters = new Set();
function logNotif(except, { title, body, urgent, url }, only) {
  const now = Date.now();
  const n = Math.max(now, (meta.notifN || 0) + 1); // numéro croissant, même après une perte d'état
  meta.notifN = n;
  const tab = url ? new URL(url, 'http://x').searchParams.get('tab') : null;
  meta.notifs = [...(meta.notifs || []), { n, ts: now, except: except || null, only: only || null, title, body, urgent: !!urgent, tab }].slice(-60);
  save();
  for (const w of [...notifWaiters]) w();
}
const notifsFor = (me, since) => (meta.notifs || []).filter((x) => x.n > since && x.except !== me && (!x.only || x.only.includes(me)))
  .map(({ n, ts, title, body, urgent, tab }) => ({ n, ts, title, body, urgent, tab }));
function waitNotifs(req, res, me, url) {
  const last = meta.notifN || 0;
  const asked = Number(url.searchParams.get('since') ?? -1);
  // Premier appel (-1), ou numéro plus grand que le nôtre (base repartie de zéro) : on part de maintenant.
  const since = Number.isFinite(asked) && asked >= 0 && asked <= last ? asked : null;
  const wait = Math.min(Math.max(Number(url.searchParams.get('wait')) || 0, 0), 300) * 1000;
  // En-têtes envoyés tout de suite : le téléphone sait que la ligne est ouverte et peut dormir.
  res.writeHead(200, { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  const answer = (notifs) => res.end(JSON.stringify({ now: Date.now(), last: meta.notifN || 0, notifs }));
  const ready = since === null ? [] : notifsFor(me, since);
  if (since === null || ready.length || !wait) return answer(ready);
  const stop = () => { clearTimeout(timer); notifWaiters.delete(wake); };
  const wake = () => { const l = notifsFor(me, since); if (l.length) { stop(); answer(l); } };
  const timer = setTimeout(() => { stop(); answer([]); }, wait);
  notifWaiters.add(wake);
  res.on('close', stop);
}

const nameOf = (id) => users.find((u) => u.id === id)?.name || id;
function notifText(op) {
  const d = op.data;
  switch (op.type) {
    case 'rdv.add': return { title: `📍 RDV ${d.place}`, body: `${nameOf(d.by)} : rendez-vous à ${d.time}` };
    case 'sos.add': return { title: `🆘 SOS ${nameOf(d.user)}`, body: 'Ouvre l\'appli pour voir sa position', urgent: true };
    case 'alert.add': return { title: `⚠️ ${nameOf(d.user)} ne bouge plus`, body: 'Immobile depuis 20 min sur le domaine. Chute ou pause bar ?', urgent: true };
    case 'loto.set': return { title: '🎱 Loto Lose : le podium des losers', body: (d.podium || []).map((u, i) => `${['🥇', '🥈', '🥉'][i]} ${nameOf(u)}`).join('  ') };
    case 'msg.add': return { title: `💬 ${nameOf(d.by)}`, body: String(d.text || ''), url: '/?tab=tchat' };
    case 'tournee.start': return { title: d.kind === 'fat' ? '🍺 Tournée de Fart !' : d.kind === 'biere' ? `🍻 Tournée de bière${d.venue ? ' au ' + d.venue : ''} !` : '🥃 Tournée !', body: `${nameOf(d.by)} lance une tournée, sortez les verres` };
  }
  return null;
}

// ---------- Ops ----------
function commit(op, fromUser) {
  if (!apply(state, op)) return false;
  state.seq++;
  const entry = { seq: state.seq, op };
  recent.push(entry);
  if (recent.length > 300) recent = recent.slice(-300);
  store.appendOp(state.seq, op, fromUser);
  save();
  broadcast({ type: 'op', ...entry });
  if (fromUser !== undefined) audit('op', fromUser || 'serveur', opSummary(op));
  if (/^(expense|tournee)\./.test(op.type)) { writeComptes(); if (fromUser !== undefined) tricountSoon(); }
  scheduleAchievements(); // les achievements perso portent aussi sur dépenses, moments, RDV, SOS
  if (NOTIFY_TYPES.has(op.type)) {
    const n = notifText(op);
    if (n) pushTo(op.type === 'alert.add' ? null : fromUser, { ...n, seq: state.seq }, { only: op.type === 'tournee.start' ? op.data.for : undefined });
  }
  return true;
}

// ---------- Remise à zéro (admin, avant le vrai départ) ----------
// Une op « admin.reset » vide la partie partagée (rejouable, propagée à tous les téléphones) ; le serveur oublie en
// plus les positions et les stats de ski d'avant (resetAt filtre aussi les positions relues en base au démarrage).
function resetData(parts, by) {
  const ts = Date.now();
  commit({ opId: `reset-${ts}`, type: 'admin.reset', data: { parts, by, ts } }, by);
  if (tricount.enabled) { const n = tricount.forgetMissing(meta, new Set(ledger(state).map((r) => r.id))); if (n) log(`Tricount : ${n} ligne(s) oubliée(s) par la remise à zéro (rien d'effacé dans Tricount)`); }
  if (parts.includes('ski')) {
    positions = {};
    meta.statsArchive = {};
    meta.imports = {};
    meta.alerted = {};
    broadcast({ type: 'positions.reset' });
  }
  if (parts.includes('moments')) meta.lotoSent = null;
  if (parts.includes('ski')) meta.resetAt = ts;
  meta.ach = achNow(); // pas de rafale de notifs : les achievements repartent de zéro sans bruit
  saveNow({ force: true });
  audit('admin', by, `remise à zéro : ${parts.join(', ')}`);
}

// ---------- Achievements : push web (iPhone) à chaque déblocage ----------
const achNow = () => Object.fromEntries(Object.entries(unlockedMap(state, people, settings.customAchievements)).map(([u, set]) => [u, [...set]]));
if (!meta.ach) { meta.ach = achNow(); save(); }
// Un lot de 50 ops hors ligne = un seul recalcul, juste après le lot.
let achPending = false;
function scheduleAchievements() {
  if (achPending) return;
  achPending = true;
  setImmediate(() => { achPending = false; checkAchievements(); });
}
function checkAchievements() {
  const now = achNow();
  let defs = null;
  let changed = false;
  for (const [u, ids] of Object.entries(now)) {
    const before = new Set(meta.ach[u] || []);
    if (before.size !== ids.length) changed = true;
    for (const id of ids) {
      if (before.has(id)) continue;
      changed = true;
      const a0 = (defs ||= allAchievements(settings.customAchievements)).find((x) => x.id === id);
      if (!a0) continue;
      const a = { ...a0, name: settings.achievementNames[id] || a0.name };
      log('achievement', u, id);
      pushTo(null, { title: `${a.emoji} ${a.name} !`, body: `${nameOf(u)} débloque « ${a.name} » : ${a.desc.toLowerCase()}` });
    }
  }
  if (changed) { meta.ach = now; save(); }
}

// ---------- Tableur des comptes (sur le serveur, ouvrable dans Excel / LibreOffice) ----------
const CSV_PATH = path.resolve(HERE, cfg.comptesCsv || path.join(DATA, 'comptes.csv'));
let csvTimer = null;
function writeComptes() {
  clearTimeout(csvTimer);
  csvTimer = setTimeout(() => {
    try {
      const tmp = CSV_PATH + '.tmp';
      fs.writeFileSync(tmp, '\ufeff' + toCSV(state, people).replace(/\n/g, '\r\n') + '\r\n');
      fs.renameSync(tmp, CSV_PATH);
    } catch (e) { log('csv', e.message); }
  }, 300);
}
writeComptes();

// ---------- Synchro Tricount (1.14, API non officielle : voir server/tricount.js et le README) ----------
const tricount = createTricount({ cfg, dataDir: DATA, log });
const tricountPublic = () => tricount.enabled ? { lastRun: meta.tricount?.lastRun || null, ok: meta.tricount?.ok ?? null, linked: Object.keys(meta.tricount?.links || {}) } : null;
async function tricountSync(opts) {
  const r = await tricount.sync({ getState: () => state, users: people, ledger, meta: () => meta, commit: (op) => { if (commit(op)) audit('op', 'tricount', opSummary(op)); }, save }, opts);
  broadcast({ type: 'tricount', tricount: tricountPublic() });
  return r;
}
let tricountTimer = null;
function tricountSoon() { // une dépense saisie part dans Tricount ~10 s plus tard (le temps de grouper une rafale)
  if (!tricount.enabled) return;
  clearTimeout(tricountTimer);
  tricountTimer = setTimeout(tricountSync, 10e3);
}
if (tricount.enabled) {
  setTimeout(tricountSync, 15e3);
  setInterval(tricountSync, tricount.pollMs);
  log(`Tricount : synchro toutes les ${tricount.pollMs / 60e3} min`);
}

// ---------- Admin : journal des actions et activité des téléphones ----------
const STARTED = Date.now();
function audit(kind, user, text, extra = {}) {
  const e = { ts: Date.now(), kind, user: user || null, text, ...extra };
  auditLog.push(e);
  if (auditLog.length > 1000) auditLog = auditLog.slice(-1000);
  store.appendAudit(e);
}
const eur = (n) => (n != null ? `${n} €` : '');
function opSummary(op) {
  const d = op.data || {};
  switch (op.type) {
    case 'expense.add': return `dépense ${eur(d.amount)} « ${d.label || d.cat} » payée par ${nameOf(d.payer)}`;
    case 'expense.del': return 'dépense supprimée';
    case 'admin.reset': return `remise à zéro (${(d.parts || []).join(', ')})`;
    case 'tournee.start': return `tournée ${d.kind || 'genepi'}${d.venue ? ' au ' + d.venue : ''} lancée`;
    case 'tournee.update': return `tournée modifiée${d.payer ? ' (payeur ' + nameOf(d.payer) + ')' : ''}${d.price != null ? ' prix ' + eur(d.price) : ''}`;
    case 'tournee.photo': return 'photo de tournée';
    case 'tournee.del': return 'tournée supprimée';
    case 'moment.add': return 'Moment épique';
    case 'moment.del': return 'Moment épique supprimé';
    case 'rdv.add': return `RDV ${d.place} à ${d.time}`;
    case 'rdv.del': return 'RDV annulé';
    case 'sos.add': return '🆘 SOS';
    case 'sos.ack': return 'SOS vu';
    case 'alert.add': return `alerte : ${d.text || d.kind || ''}`;
    case 'alert.ack': return 'alerte vue';
    case 'check.set': return `checklist : ${d.item} ${d.value ? '✓' : '✗'}`;
    case 'venue.set': return `bar calibré : ${d.name}`;
    case 'loto.set': return `Loto Lose du ${d.date} : ${(d.podium || []).map(nameOf).join(' > ')}`;
    case 'loto.del': return `Loto Lose du ${d.date} effacé`;
    case 'plan.point': return `plan calé : ${d.label || 'point'} (${d.lat?.toFixed?.(5)}, ${d.lon?.toFixed?.(5)})`;
    case 'plan.del': return 'point de calage du plan supprimé';
    case 'msg.add': return `message rapide : ${d.text}`;
    case 'risk.set': return `risque avalanche ${d.date} : ${d.value}`;
    default: return op.type;
  }
}
const activity = {}; // user -> { seen, ip, ua, app, pos }
function touch(user, req, url) {
  const a = (activity[user] ||= {});
  a.seen = Date.now();
  a.ip = clientIp(req);
  a.ua = String(req.headers['user-agent'] || '').slice(0, 200);
  const v = req.headers['x-app-version'] || url?.searchParams.get('v');
  if (v) a.app = String(v).slice(0, 40);
  // Appli native vue récemment (sert à couper le GPS de la web app sur le même compte).
  const plat = /-(android|ios)$/.exec(v || '')?.[1];
  if (plat && (Date.now() - ((meta.nativeSeen ||= {})[user] || 0) > 10 * 60e3 || (meta.nativePlat ||= {})[user] !== plat)) {
    meta.nativeSeen[user] = Date.now();
    (meta.nativePlat ||= {})[user] = plat; // android | ios : pour dire « ton appli Android » et pas « iPhone » à tout le monde
    save();
  }
}
function dirSize(dir) {
  let n = 0, files = 0;
  try { for (const f of fs.readdirSync(dir)) { const st = fs.statSync(path.join(dir, f)); if (st.isFile()) { n += st.size; files++; } } } catch {}
  return { bytes: n, files };
}
// Dernière mise à jour automatique (journal écrit par genepi-autoupdate, lisible par tous).
function lastAutoUpdate() {
  try {
    const lines = fs.readFileSync(cfg.autoupdateLog || '/var/log/genepi-autoupdate.log', 'utf8').split('\n').filter((l) => l.startsWith('=== '));
    return lines.at(-1)?.slice(4) || null;
  } catch { return null; }
}
function adminInfo() {
  const now = Date.now();
  const ws = {};
  for (const c of clients) ws[c.user] = (ws[c.user] || 0) + 1;
  return {
    server: { version: VERSION, storage: store.kind, sejour: store.sejour?.name || null, pendingWrites: store.pendingWrites(), node: process.version, startedAt: STARTED, uptime: now - STARTED, rss: process.memoryUsage().rss, seq: state.seq, wsTotal: clients.size },
    data: { photos: dirSize(PHOTOS), data: dirSize(DATA) },
    counts: { expenses: state.expenses.length, tournees: state.tournees.length, moments: state.moments.length, rdvs: state.rdvs.length, sos: state.sos.length },
    users: users.map((u) => ({ id: u.id, name: u.name, emoji: u.emoji, ...activity[u.id], ws: ws[u.id] || 0, push: (pushSubs[u.id] || []).length, lastPos: (positions[u.id] || []).at(-1)?.ts || null, points: (positions[u.id] || []).length })),
    lockouts: [...fails.entries()].map(([ip, f]) => ({ ip, fails: f.n, until: f.until > now ? f.until : null, last: f.last })).filter((x) => x.until || now - x.last < LOCK_MS),
    globalLockUntil: globalUntil > now ? globalUntil : null,
    autoupdate: lastAutoUpdate(),
    export: meta.exportLast || null,
    logsKept: meta.logsKept || null,
    tricount: tricount.status(meta),
    pistes: (({ source, updated, error, lifts, trails }) => ({ source, updated, error, lifts: lifts.length, trails: trails.length }))(pistes.info(parisNow().date)),
    audit: auditLog.slice(-400).reverse()
  };
}

// ---------- WebSocket ----------
const clients = new Set();
function broadcast(msg) {
  const s = JSON.stringify(msg);
  for (const c of clients) if (c.readyState === 1) c.send(s);
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.txt': 'text/plain' };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-App-Version', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
function send(res, code, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  res.writeHead(code, { ...CORS, 'Content-Type': isBuf ? 'application/octet-stream' : 'application/json', ...headers });
  res.end(isBuf || typeof body === 'string' ? body : JSON.stringify(body));
}
function readBody(req, limit = 1e6) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > limit) { reject(new Error('trop gros')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
// Image envoyée en flux (sans bloquer le serveur pendant la lecture d'un gros fichier).
function sendFile(res, fp, cache, missing) {
  fs.stat(fp, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, { error: missing });
    res.writeHead(200, { ...CORS, 'Content-Type': 'image/jpeg', 'Content-Length': st.size, 'Cache-Control': cache });
    fs.createReadStream(fp).on('error', () => res.destroy()).pipe(res);
  });
}
// Film : adresse signée et valable 12 h (une balise <video> ne peut pas envoyer le jeton dans l'en-tête).
const FILMS = ['voiture', 'tel'];
const filmKey = (name, exp) => crypto.createHmac('sha256', cfg.secret).update(`film:${name}:${exp}`).digest('base64url');
function filmInfo() {
  const exp = Date.now() + 12 * 3600e3, out = {};
  for (const id of FILMS) {
    if (!fs.existsSync(path.join(FILM, id + '.mp4'))) continue;
    const link = (name) => `/api/film/${name}?e=${exp}&k=${filmKey(name, exp)}`;
    out[id] = { video: link(id + '.mp4'), poster: link(id + '.jpg') };
  }
  return out;
}
// Lecture par morceaux (Range) : sans elle, pas d'avance rapide, et l'iPhone refuse la vidéo.
function sendFilm(req, res, url) {
  const name = path.basename(url.pathname), exp = Number(url.searchParams.get('e'));
  if (!FILMS.some((id) => name === id + '.mp4' || name === id + '.jpg')) return send(res, 404, { error: 'film inconnu' });
  if (!(exp > Date.now()) || !sameText(url.searchParams.get('k') || '', filmKey(name, exp))) return send(res, 403, { error: 'lien expiré' });
  const fp = path.join(FILM, name);
  if (name.endsWith('.jpg')) return sendFile(res, fp, 'private, max-age=43200', 'absente');
  fs.stat(fp, (err, st) => {
    if (err) return send(res, 404, { error: 'absent' });
    const h = { ...CORS, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store' };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let from = 0, to = st.size - 1;
    if (m && (m[1] || m[2])) {
      if (m[1]) { from = Number(m[1]); if (m[2]) to = Math.min(to, Number(m[2])); } else from = Math.max(0, st.size - Number(m[2]));
      if (from > to) { res.writeHead(416, { ...h, 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      h['Content-Range'] = `bytes ${from}-${to}/${st.size}`;
    }
    res.writeHead(h['Content-Range'] ? 206 : 200, { ...h, 'Content-Length': to - from + 1 });
    if (req.method === 'HEAD') return res.end();
    const f = fs.createReadStream(fp, { start: from, end: to });
    f.on('error', () => res.destroy()).pipe(res);
    res.on('close', () => f.destroy()); // lecture arrêtée ou avance rapide : le fichier est refermé
  });
}
const json = async (req) => JSON.parse((await readBody(req)).toString('utf8') || '{}');

function publicState() {
  const { seen, ...rest } = state;
  return rest;
}

// ---------- Anti-bruteforce : 3 codes faux => 15 min de blocage par IP ----------
const MAX_FAILS = Number(process.env.LOGIN_MAX_FAILS || 3);
const LOCK_MS = Number(process.env.LOGIN_LOCK_MS || 15 * 60000);
const GLOBAL_MAX = 20; // filet global : au-delà, plus aucun login pendant LOCK_MS (les téléphones déjà connectés ne sont pas touchés)
const fails = new Map(); // ip -> { n, until }
let globalFails = [];
let globalUntil = 0;
function clientIp(req) {
  const h = req.headers;
  const xff = String(h['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
  return String(h['cf-connecting-ip'] || xff[0] || req.socket.remoteAddress || '?');
}
function lockedFor(ip) {
  const now = Date.now();
  if (globalUntil > now) return globalUntil - now;
  const f = fails.get(ip);
  return f && f.until > now ? f.until - now : 0;
}
function loginFailed(ip) {
  const now = Date.now();
  globalFails = globalFails.filter((t) => now - t < LOCK_MS);
  globalFails.push(now);
  if (globalFails.length >= GLOBAL_MAX) { globalUntil = now + LOCK_MS; log('login : blocage global'); }
  const f = fails.get(ip) || { n: 0, until: 0, last: 0 };
  if ((f.until && f.until <= now) || now - f.last > LOCK_MS) { f.n = 0; f.until = 0; }
  f.n += 1;
  f.last = now;
  if (f.n >= MAX_FAILS) { f.until = now + LOCK_MS; f.n = 0; }
  fails.set(ip, f);
  return f.until > now ? 0 : MAX_FAILS - f.n;
}
setInterval(() => { const now = Date.now(); for (const [ip, f] of fails) if (f.until <= now && now - f.last > LOCK_MS) fails.delete(ip); }, 3600000).unref();

// ---------- Mise à jour automatique : webhook GitHub (événement « Releases ») ----------
// GitHub signe chaque envoi avec le secret partagé (config "webhookSecret") : HMAC-SHA256 du corps brut.
// Le serveur (utilisateur genepi) ne lance rien lui-même : il dépose un fichier « demande de mise à jour »,
// que l'unité systemd genepi-autoupdate.path (root) surveille et qui lance genepi-autoupdate
// (genepi-update, puis retour arrière tout seul si le serveur ne repart pas).
const UPDATE_TRIGGER = cfg.updateTrigger || '/var/lib/genepi-ops/trigger/update';
function rawBody(req, max = 2 << 20) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > max) { reject(new Error('trop gros')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function githubSignatureOk(secret, body, header) {
  if (!secret || !header || !header.startsWith('sha256=')) return false;
  const want = Buffer.from('sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex'));
  const got = Buffer.from(String(header));
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
async function githubHook(req, res) {
  const ip = clientIp(req);
  if (!cfg.webhookSecret) return send(res, 404, { error: 'webhook non configuré' });
  let body;
  try { body = await rawBody(req); } catch { return send(res, 413, { error: 'trop gros' }); }
  if (!githubSignatureOk(cfg.webhookSecret, body, req.headers['x-hub-signature-256'])) {
    audit('admin', null, 'webhook GitHub : signature refusée', { ip });
    return send(res, 401, { error: 'signature invalide' });
  }
  const event = req.headers['x-github-event'];
  let j = {};
  try { j = JSON.parse(body.toString('utf8')); } catch {}
  if (event === 'ping') return send(res, 200, { ok: true, pong: true });
  if (event !== 'release' || !['published', 'released'].includes(j.action)) return send(res, 202, { ok: true, ignored: `${event}/${j.action || ''}` });
  const tag = String(j.release?.tag_name || '').slice(0, 40);
  // Les releases de l'appli montre (montre-v0.1…, préversions) ne touchent pas au serveur.
  if (j.release?.prerelease || tag.startsWith('montre-')) return send(res, 202, { ok: true, ignored: 'montre ' + tag });
  try {
    fs.mkdirSync(path.dirname(UPDATE_TRIGGER), { recursive: true });
    fs.writeFileSync(UPDATE_TRIGGER, JSON.stringify({ tag, ts: Date.now() }) + '\n');
  } catch (e) {
    log('webhook : impossible de déposer la demande', e.message);
    return send(res, 500, { error: 'demande non déposée : ' + e.message });
  }
  log('webhook GitHub : nouvelle version', tag, '→ mise à jour demandée');
  audit('admin', null, `webhook GitHub : version ${tag} publiée, mise à jour automatique lancée`, { ip });
  return send(res, 202, { ok: true, update: tag });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (req.method === 'OPTIONS') return send(res, 204, '');
    if (p === '/api/version') return send(res, 200, { version: VERSION });
    if (p === '/api/hooks/github' && req.method === 'POST') return githubHook(req, res);
    if (p === '/api/config') return send(res, 200, { users: users.map(({ id, name, emoji }) => ({ id, name, emoji, device: !isPerson({ ...users.find((x) => x.id === id) }) })), version: VERSION });
    if (p.startsWith('/api/film/')) return sendFilm(req, res, url);
    if (p === '/api/login' && req.method === 'POST') {
      const ip = clientIp(req);
      const wait = lockedFor(ip);
      if (wait) {
        log('login bloqué', ip);
        audit('login', null, 'connexion refusée : IP bloquée', { ip });
        return send(res, 429, { error: `Trop de codes faux. Réessaie dans ${Math.ceil(wait / 60000)} min.` });
      }
      const { code, user } = await json(req);
      if (lockedFor(ip)) return send(res, 429, { error: 'Trop de codes faux. Réessaie plus tard.' }); // rafale parallèle
      if (!users.find((u) => u.id === user) || !sameText(code, codeOf(user))) {
        const left = loginFailed(ip);
        log('login refusé', user, ip);
        audit('login', null, `code faux pour ${nameOf(user)}${left ? '' : ' → IP bloquée ' + LOCK_MS / 60000 + ' min'}`, { ip, ua: String(req.headers['user-agent'] || '').slice(0, 120) });
        await new Promise((r) => setTimeout(r, 1000)); // freine les essais en rafale
        if (!left) return send(res, 429, { error: `Trop de codes faux. Bloqué ${LOCK_MS / 60000} min.` });
        return send(res, 403, { error: `Code faux. Pas de Génépi pour toi. (${left} essai${left > 1 ? 's' : ''} restant${left > 1 ? 's' : ''})` });
      }
      fails.delete(ip);
      log('login', user);
      audit('login', user, 'connexion réussie', { ip, ua: String(req.headers['user-agent'] || '').slice(0, 120) });
      return send(res, 200, { token: sign(user), user });
    }

    if (p.startsWith('/api/')) {
      const me = auth(req, url);
      if (!me) return send(res, 401, { error: 'non connecté' });
      touch(me, req, url);

      if (p === '/api/admin' || p.startsWith('/api/admin/')) {
        if (!settings.admins.includes(me)) { audit('admin', me, 'accès admin refusé'); return send(res, 403, { error: 'réservé à l\'admin' }); }
        if (p === '/api/admin') return send(res, 200, adminInfo());
        if (p === '/api/admin/unlock' && req.method === 'POST') {
          fails.clear(); globalUntil = 0; globalFails = [];
          audit('admin', me, 'blocages de connexion levés');
          return send(res, 200, { ok: true });
        }
        if (p === '/api/admin/export' && req.method === 'POST') {
          const dir = dailyExport(true);
          return dir ? send(res, 200, { ok: true, dir }) : send(res, 500, { error: 'export raté, voir les logs' });
        }
        if (p === '/api/admin/tricount' && req.method === 'POST') {
          if (!tricount.enabled) return send(res, 400, { error: 'Tricount pas configuré' });
          const { action = 'sync' } = await json(req);
          if (action === 'dismiss') { tricount.dismissDeletes(meta); save(); audit('admin', me, 'Tricount : suppressions en masse refusées'); }
          if (action === 'confirm') audit('admin', me, 'Tricount : suppressions en masse validées');
          await tricountSync({ confirmDeletes: action === 'confirm' });
          return send(res, 200, { ok: true, tricount: tricount.status(meta) });
        }
        if (p === '/api/admin/reset' && req.method === 'POST') {
          const { parts = [] } = await json(req);
          const ok = parts.filter((x) => ['ski', 'genepi', 'comptes', 'moments'].includes(x));
          if (!ok.length) return send(res, 400, { error: 'rien à remettre à zéro' });
          resetData(ok, me);
          return send(res, 200, { ok: true, parts: ok });
        }
        return send(res, 404, { error: 'inconnu' });
      }

      if (p === '/api/state') {
        return send(res, 200, { state: publicState(), positions: lastPositions(), users: users.map(({ code, ...u }) => ({ ...u, device: !isPerson(u) })), settings: { ...settings, plan: { ...settings.plan, available: fs.existsSync(PLAN_IMG), v: planVersion() } }, me, pushOn: (pushSubs[me] || []).some((x) => /push\.apple\.com/.test(x.endpoint)) /* web app iPhone abonnée : l'appli native se tait */, nativeSeen: meta.nativeSeen || {}, nativePlat: meta.nativePlat || {}, version: VERSION, vapidPublicKey: cfg.vapid?.publicKey || null, bulletin, serverTime: Date.now(), tricount: tricountPublic() });
      }
      if (p === '/api/montre') return send(res, 200, montreInfo(me));
      if (p === '/api/ops' && req.method === 'POST') {
        const { ops = [] } = await json(req);
        for (const op of ops) {
          if (op.type === 'alert.add' || op.type === 'admin.reset') continue; // réservés au serveur
          if ((op.type === 'venue.set' || op.type.startsWith('plan.')) && !settings.admins.includes(me)) { log('calibrage refusé', me); audit('admin', me, 'calibrage de bar refusé'); continue; }
          commit(op, me);
        }
        return send(res, 200, { ok: true, seq: state.seq });
      }
      if (p === '/api/pos' && req.method === 'POST') {
        const b = await json(req);
        if (typeof b.lat === 'number' && typeof b.lon === 'number') {
          const pt = { lat: b.lat, lon: b.lon, acc: b.acc || null, alt: b.alt || null, ts: Math.min(b.ts || Date.now(), Date.now()) };
          (positions[me] ||= []).push(pt);
          prunePositions(me);
          store.appendPos(me, pt);
          if (store.kind === 'json') save(5000); // en base, chaque point est déjà écrit
          broadcast({ type: 'pos', user: me, p: pt });
        }
        const since = Number(b.since || 0);
        const events = recent.filter((e) => e.seq > since && NOTIFY_TYPES.has(e.op.type) && e.op.data.by !== me && e.op.data.user !== me);
        return send(res, 200, { ok: true, seq: state.seq, events });
      }
      if (p === '/api/photo' && req.method === 'POST') {
        const id = url.searchParams.get('tournee');
        if (!state.tournees.find((t) => t.id === id)) return send(res, 404, { error: 'tournée inconnue' });
        const buf = await readBody(req, 8e6);
        const file = `${id.replace(/[^a-zA-Z0-9_-]/g, '')}_${me}.jpg`;
        await fs.promises.writeFile(path.join(PHOTOS, file), buf);
        commit({ opId: 'photo-' + file + '-' + Date.now(), type: 'tournee.photo', data: { id, user: me, file } }, me);
        return send(res, 200, { ok: true, file });
      }
      if (p === '/api/film') return send(res, 200, filmInfo());
      if (p === '/api/plan.jpg') return sendFile(res, PLAN_IMG, 'private, max-age=86400', 'pas de plan');
      if (p.startsWith('/api/photos/')) return sendFile(res, path.join(PHOTOS, path.basename(p)), 'private, max-age=31536000', 'absente');
      if (p === '/api/push/subscribe' && req.method === 'POST') {
        const { subscription } = await json(req);
        if (subscription?.endpoint) {
          pushSubs[me] = (pushSubs[me] || []).filter((s) => s.endpoint !== subscription.endpoint);
          pushSubs[me].push(subscription);
          save();
        }
        return send(res, 200, { ok: true });
      }
      if (p === '/api/notifs') return waitNotifs(req, res, me, url);
      // Notif d'essai, à soi-même, 15 s plus tard : le temps de fermer l'appli.
      if (p === '/api/notifs/test' && req.method === 'POST') {
        setTimeout(() => logNotif(null, { title: '🔔 Notif d\'essai', body: 'Reçue même appli fermée. Santé !' }, [me]), 15e3);
        return send(res, 200, { ok: true });
      }
      if (p === '/api/logs' && req.method === 'POST') {
        const b = await json(req);
        const r = await sendLogs(me, b);
        return send(res, r.ok ? 200 : 500, r);
      }
      if (p === '/api/bulletin') return send(res, 200, bulletin || {});
      if (p === '/api/webcams') return send(res, 200, webcams.info());
      if (p === '/api/pistes') {
        const { hour } = parisNow();
        if (hour >= 7 && hour < 19) await pistes.ensureFresh().catch(() => {});
        return send(res, 200, pistes.info(parisNow().date));
      }
      if (p.startsWith('/api/webcam/')) {
        const id = path.basename(p, '.jpg');
        const date = url.searchParams.get('date'), time = url.searchParams.get('time');
        if (!date) await webcams.ensureFresh(id);
        const fp = webcams.file(id, date, time);
        if (!fp) return send(res, 404, { error: 'webcam inconnue' });
        return sendFile(res, fp, date ? 'private, max-age=604800' : 'private, no-cache', 'pas encore de photo');
      }
      if (p === '/api/import' && req.method === 'POST') {
        try {
          const buf = await readBody(req, 60e6);
          return send(res, 200, { ok: true, days: importTrack(me, buf, url.searchParams.get('name') || '') });
        } catch (e) { return send(res, 400, { error: e.message }); }
      }
      if (p === '/api/import' && req.method === 'DELETE') {
        const date = url.searchParams.get('date');
        if (meta.imports?.[date]?.[me]) { delete meta.imports[date][me]; save(); audit('op', me, `trace importée retirée (${date})`); }
        return send(res, 200, { ok: true });
      }
      if (p === '/api/stats') {
        const date = url.searchParams.get('date') || parisNow().date;
        return send(res, 200, { date, stats: statsFor(date) });
      }
      if (p === '/api/comptes.csv') {
        const name = `genepi-ops-comptes-${parisNow().date}.csv`;
        return send(res, 200, '\ufeff' + toCSV(state, people).replace(/\n/g, '\r\n'), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` });
      }
      return send(res, 404, { error: 'inconnu' });
    }

    // Fichiers statiques (web app).
    let fp = path.join(DIST, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (!fp.startsWith(DIST) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) fp = path.join(DIST, 'index.html');
    if (!fs.existsSync(fp)) return send(res, 503, 'Web app pas encore construite (npm run build).', { 'Content-Type': 'text/plain' });
    const ext = path.extname(fp);
    const cache = ext === '.html' || p === '/sw.js' ? 'no-cache' : p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache });
    fs.createReadStream(fp).pipe(res);
  } catch (e) {
    log('erreur', p, e.stack || e.message);
    if (!res.headersSent) send(res, 500, { error: e.message });
  }
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/ws') { socket.destroy(); return; }
  // Ancien mode (jeton dans l'adresse, gardé pour les vieilles versions) ou nouveau : premier message { type: 'auth', t }.
  const legacy = url.searchParams.get('t') ? auth(req, url) : null;
  if (url.searchParams.get('t') && !legacy) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.isAlive = true;
    const join = (me, v) => {
      ws.user = me;
      touch(me, req, v ? { searchParams: new URLSearchParams({ v }) } : url);
      clients.add(ws);
    };
    if (legacy) join(legacy);
    const timer = legacy ? null : setTimeout(() => ws.close(4001, 'auth'), 5000);
    ws.on('pong', () => (ws.isAlive = true));
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (!ws.user) {
        if (m.type !== 'auth') return;
        const me = auth({ headers: { authorization: 'Bearer ' + String(m.t || '') } }, { searchParams: new URLSearchParams() });
        if (!me) { ws.close(4001, 'auth'); return; }
        clearTimeout(timer);
        join(me, m.v);
        return;
      }
      if (m.type === 'time') ws.send(JSON.stringify({ type: 'time', t0: m.t0, ts: Date.now() }));
    });
    ws.on('close', () => { clearTimeout(timer); clients.delete(ws); });
  });
});
setInterval(() => {
  for (const ws of clients) {
    if (!ws.isAlive) { ws.terminate(); clients.delete(ws); continue; }
    ws.isAlive = false; ws.ping();
  }
}, 30000);

// ---------- Stats de ski (gros grain, depuis les points du radar) ----------
// Les positions ne vivent que 48 h : les journées passées sont archivées dans meta.statsArchive.
function statsFor(date) {
  return withImports(date, liveStatsFor(date));
}
function liveStatsFor(date) {
  const today = parisNow().date;
  if (date !== today && meta.statsArchive?.[date]) return meta.statsArchive[date];
  const res = {};
  for (const u of people) res[u.id] = skiStats((positions[u.id] || []).filter((x) => parisNow(x.ts).date === date), settings.domain);
  if (date < today && Object.values(res).some((x) => x.points)) { (meta.statsArchive ||= {})[date] = res; save(); }
  return res;
}
// Traces importées (1.16) : elles remplacent celles du radar pour la journée quand elles en disent plus.
function withImports(date, res) {
  const imp = meta.imports?.[date];
  if (!imp) return res;
  const out = { ...res };
  for (const [u, x] of Object.entries(imp)) {
    const live = res[u];
    if (!live || live.points < 2 || x.stats.km >= live.km) out[u] = { ...x.stats, source: x.source };
  }
  return out;
}

// ---------- Import de traces (Strava, Garmin, Google Maps…, voir imports.js) ----------
function importTrack(user, buf, name) {
  const { source, points } = parseTrack(buf, name);
  if (!points.length) throw new Error('aucun point horodaté dans ce fichier');
  const g = settings.gps;
  // Que les jours du séjour (une Timeline Google couvre des années), et sur le domaine skiable s'il y a des points
  // dessus (sinon tout, pour pouvoir tester ailleurs avant le départ).
  const days = {};
  for (const p of points) { const d = parisNow(p.ts).date; if (d >= g.from && d <= g.until) (days[d] ||= []).push(p); }
  if (!Object.keys(days).length) throw new Error(`rien entre le ${g.from} et le ${g.until} dans ce fichier (${points.length} points du ${parisNow(points[0].ts).date} au ${parisNow(points.at(-1).ts).date})`);
  const dom = settings.domain, m = 0.02;
  const onDom = (p) => p.lat > dom.minLat - m && p.lat < dom.maxLat + m && p.lon > dom.minLon - m && p.lon < dom.maxLon + m;
  const done = [];
  for (const [date, list] of Object.entries(days)) {
    const ski = list.filter(onDom);
    const pts = thin(ski.length ? ski : list);
    const stats = skiStats(pts, settings.domain);
    if (stats.points < 2) continue;
    ((meta.imports ||= {})[date] ||= {})[user] = { stats, source, file: String(name || '').slice(0, 80), at: Date.now() };
    done.push({ date, source, km: stats.km, descent: stats.descent, altMax: stats.altMax, minutes: stats.minutes, onDomain: ski.length > 0 });
  }
  if (!done.length) throw new Error('pas assez de points exploitables');
  save();
  audit('op', user, `trace importée (${source}) : ${done.map((d) => `${d.date} ${d.km} km`).join(', ')}`);
  return done;
}

function archiveYesterday() {
  const d = new Date(Date.now() - 86400e3);
  const y = parisNow(d.getTime()).date;
  if (!meta.statsArchive?.[y]) liveStatsFor(y);
}
setInterval(archiveYesterday, 30 * 60e3);
setTimeout(archiveYesterday, 5000);

// ---------- Positions ----------
function prunePositions(user) {
  const cut = Date.now() - KEEP_MS;
  positions[user] = (positions[user] || []).filter((x) => x.ts > cut).slice(-2000);
}
// Résumé léger pour l'appli montre (Wear OS) : potes, positions, RDV, SOS, météo et télécabine du jour.
function montreInfo(me) {
  const now = Date.now();
  const { date } = parisNow();
  const day = bulletin?.days?.find((x) => x.date === date) || null;
  let sched = null;
  try { sched = pistes.info(date).schedule; } catch {}
  const lifts = (() => { try { const l = pistes.info(date).lifts || []; return { open: l.filter((x) => x.status === 'open').length, total: l.length }; } catch { return null; } })();
  return {
    me, version: VERSION, serverTime: now, date,
    users: people.map(({ id, name, emoji }) => ({ id, name, emoji })),
    present: people.filter((u) => (!u.from || date >= u.from) && (!u.until || date <= u.until)).map((u) => u.id),
    positions: lastPositions(),
    places: settings.places,
    rdvs: state.rdvs.filter((r) => (r.until || 0) > now - 15 * 60e3).slice(-5),
    sos: state.sos.filter((s) => !s.ack && now - (s.ts || 0) < 6 * 3600e3),
    alerts: state.alerts.filter((a) => !a.ack && now - (a.ts || 0) < 6 * 3600e3),
    msgs: (state.msgs || []).slice(-5),
    tournees: state.tournees.length,
    meteo: bulletin ? { haut: bulletin.now?.haut || null, bas: bulletin.now?.bas || null, day, iso0: bulletin.iso0Midi } : null,
    risk: state.risk[date]?.value ?? null,
    schedule: sched, lifts
  };
}

function lastPositions() {
  const out = {};
  for (const [u, list] of Object.entries(positions)) if (list.length) out[u] = list[list.length - 1];
  return out;
}

// Alerte immobile : 20 min au même endroit, sur le domaine, pendant les heures de ski, hors appart.
function checkImmobile() {
  const now = Date.now();
  const { h } = parisNow(now);
  if (h < settings.skiHours[0] || h > settings.skiHours[1]) return;
  for (const u of people) { // la voiture garée ne déclenche pas d'alerte
    const list = (positions[u.id] || []).filter((x) => x.ts > now - 25 * 60e3).sort((a, b) => a.ts - b.ts);
    if (list.length < 3) { delete meta.alerted[u.id]; continue; }
    const last = list[list.length - 1];
    if (now - last.ts > 6 * 60e3) continue; // plus de nouvelles : téléphone éteint ou sans réseau
    const window = list.filter((x) => x.ts >= last.ts - 20 * 60e3);
    const span = last.ts - window[0].ts;
    const still = window.every((x) => distM(x, last) < 40);
    const d = settings.domain;
    const onDomain = last.lat > d.minLat && last.lat < d.maxLat && last.lon > d.minLon && last.lon < d.maxLon;
    const atHome = distM(last, settings.appart) < settings.appart.radius;
    if (still && span >= 19 * 60e3 && onDomain && !atHome) {
      if (!meta.alerted[u.id]) {
        meta.alerted[u.id] = now;
        commit({ opId: `alert-${u.id}-${now}`, type: 'alert.add', data: { id: `alert-${u.id}-${now}`, user: u.id, ts: now, lat: last.lat, lon: last.lon, kind: 'immobile' } }, null);
      }
    } else if (!still) delete meta.alerted[u.id];
  }
}
setInterval(checkImmobile, Number(process.env.IMMOBILE_CHECK_MS || 60e3));

// ---------- Bulletin du matin ----------
let bulletin = null;
const WMO = { 0: 'Grand beau', 1: 'Plutôt beau', 2: 'Nuageux', 3: 'Couvert', 45: 'Brouillard', 48: 'Brouillard givrant', 51: 'Bruine', 53: 'Bruine', 55: 'Bruine forte', 61: 'Pluie faible', 63: 'Pluie', 65: 'Grosse pluie', 71: 'Neige faible', 73: 'Neige', 75: 'Grosse neige', 77: 'Grains de neige', 80: 'Averses', 81: 'Averses', 82: 'Grosses averses', 85: 'Averses de neige', 86: 'Grosses averses de neige', 95: 'Orage', 96: 'Orage + grêle', 99: 'Orage + grêle' };
async function fetchMeteo(elevation) {
  const [lat, lon] = cfg.meteoPoint || [45.19, 6.65];
  const u = `${cfg.meteoUrl || 'https://api.open-meteo.com/v1/forecast'}?latitude=${lat}&longitude=${lon}&elevation=${elevation}` +
    '&current=temperature_2m,weather_code,wind_speed_10m,snow_depth' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,wind_speed_10m_max,wind_gusts_10m_max' +
    '&hourly=freezing_level_height,snow_depth&past_days=1&forecast_days=3&timezone=Europe%2FParis';
  const r = await fetch(u);
  if (!r.ok) throw new Error('open-meteo ' + r.status);
  return r.json();
}
async function refreshBulletin() {
  try {
    const [bas, haut] = await Promise.all([fetchMeteo(1550), fetchMeteo(2700)]);
    const days = haut.daily.time.map((date, i) => ({
      date,
      code: haut.daily.weather_code[i],
      sky: WMO[haut.daily.weather_code[i]] || '?',
      tminHaut: haut.daily.temperature_2m_min[i], tmaxHaut: haut.daily.temperature_2m_max[i],
      tminBas: bas.daily.temperature_2m_min[i], tmaxBas: bas.daily.temperature_2m_max[i],
      snowfallHaut: haut.daily.snowfall_sum[i], snowfallBas: bas.daily.snowfall_sum[i],
      wind: haut.daily.wind_speed_10m_max[i], gusts: haut.daily.wind_gusts_10m_max[i]
    }));
    const iso0 = haut.hourly.freezing_level_height;
    const today = parisNow().date;
    const idxNoon = haut.hourly.time.indexOf(today + 'T12:00');
    bulletin = {
      updated: Date.now(),
      now: {
        haut: { t: haut.current.temperature_2m, sky: WMO[haut.current.weather_code] || '?', wind: haut.current.wind_speed_10m, snowDepth: haut.current.snow_depth },
        bas: { t: bas.current.temperature_2m, sky: WMO[bas.current.weather_code] || '?', snowDepth: bas.current.snow_depth }
      },
      iso0Midi: idxNoon >= 0 ? iso0[idxNoon] : null,
      days,
      links: {
        avalanche: cfg.avalancheUrl || 'https://meteofrance.com/meteo-montagne/alpes-du-nord/risques-avalanche',
        webcam: cfg.webcamUrl || 'https://www.skaping.com/valfrejus/puntabagna',
        pistes: cfg.pistesUrl || 'https://www.valfrejus.com/info-neige-et-pistes/'
      }
    };
    broadcast({ type: 'bulletin', bulletin });
  } catch (e) { log('bulletin', e.message); }
}
refreshBulletin();
setInterval(refreshBulletin, 30 * 60e3);

// Rappel du Loto Lose (push web) ; les Android programment leur notif locale eux-mêmes.
setInterval(() => {
  const { date, hour, minute } = parisNow();
  const L = settings.loto;
  const [rh, rm] = L.remind.split(':').map(Number);
  if (date >= L.from && date <= L.until && hour === rh && minute >= rm && minute < rm + 5 && meta.lotoSent !== date) {
    meta.lotoSent = date; save();
    pushTo(null, { title: `🎱 Loto Lose à ${L.time.replace(':', ' h ')} au ${L.place} !`, body: 'Inratable. Qui sera le roi des losers ce soir ?' }, { android: false });
  }
}, 60e3);

// ---------- Export quotidien des comptes (6 h, heure de Paris) ----------
// Copie datée, lisible sans l'appli ni la base : exports/AAAA-MM-JJ/comptes-….csv (Excel) et etat-….json (tout).
// Rattrapé au démarrage si le serveur était éteint à 6 h. Gardé exportKeepDays jours (60 par défaut).
const EXPORT_DIR = path.resolve(HERE, cfg.exportDir || path.join(DATA, 'exports'));
function dailyExport(force = false) {
  const { date, hour } = parisNow();
  if (!force && (hour < 6 || meta.exportDone === date)) return null;
  try {
    const dir = path.join(EXPORT_DIR, date);
    fs.mkdirSync(dir, { recursive: true });
    const tag = `${cfg.sejour?.slug || 'sejour'}-${date}`;
    const csv = path.join(dir, `comptes-${tag}.csv`), js = path.join(dir, `etat-${tag}.json`);
    fs.writeFileSync(csv, '\ufeff' + toCSV(state, people).replace(/\n/g, '\r\n') + '\r\n');
    const bal = balances(state, people);
    fs.writeFileSync(js, JSON.stringify({
      exportedAt: new Date().toISOString(), version: VERSION, sejour: settings.sejour,
      users: people.map(({ id, name, emoji, from, until }) => ({ id, name, emoji, from, until })),
      soldes: bal, remboursements: settlements(bal), lignes: ledger(state), state: publicState()
    }, null, 1));
    meta.exportDone = date; meta.exportLast = { date, at: Date.now(), dir }; save();
    const keep = cfg.exportKeepDays || 60;
    const limit = parisNow(Date.now() - keep * 86400e3).date;
    for (const d of fs.readdirSync(EXPORT_DIR)) if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d < limit) fs.rmSync(path.join(EXPORT_DIR, d), { recursive: true, force: true });
    log('export quotidien', dir);
    return dir;
  } catch (e) { log('export quotidien', e.message); return null; }
}
setTimeout(dailyExport, 10e3);
setInterval(dailyExport, 60e3);

// Push de 8 h (iPhone). Les Android programment leur notif locale eux-mêmes.
setInterval(() => {
  const { date, hour, minute } = parisNow();
  if (hour === 8 && minute < 5 && meta.bulletinSent !== date && bulletin) {
    meta.bulletinSent = date; save();
    const d = bulletin.days.find((x) => x.date === date);
    const risk = state.risk[date]?.value;
    pushTo(null, { url: '/?tab=webcam', title: '☀️ Bulletin du matin', body: d ? `${d.sky}, ${Math.round(d.tminHaut)}/${Math.round(d.tmaxHaut)}° en haut, ${d.snowfallHaut || 0} cm de fraîche` + (risk ? `, risque ${risk}/5` : '') : 'Ouvre l\'appli' }, { android: false });
  }
}, 60e3);

// ---------- État des pistes (Lumiplan) : toutes les 10 min de 7 h à 19 h, et à la demande (5 min mini) ----------
const pistes = createPistes({ cfg: cfg.pistes || {}, log });
function pistesTick() {
  const { hour } = parisNow();
  if (hour >= 7 && hour < 19) pistes.refresh().catch((e) => log('pistes', e.message));
}
setTimeout(pistesTick, 5000);
setInterval(pistesTick, 10 * 60e3);

// ---------- Webcams (Skaping) : Punta Bagna toutes les 10 min, de 6 h à 21 h ----------
const webcams = createWebcams({ dataDir: DATA, cams: cfg.webcams, log });
function webcamTick() {
  const { hour } = parisNow();
  if (hour >= 6 && hour < 21) webcams.tick().catch((e) => log('webcam', e.message));
}
setTimeout(webcamTick, 3000);
setInterval(webcamTick, 10 * 60e3);

// ---------- Logs vers GitHub ----------
// Logs « comme d'hab » : le téléphone envoie au serveur, et c'est le serveur qui ouvre l'issue GitHub avec SON jeton
// (githubToken dans la config) : personne n'a de jeton sur son téléphone. Si GitHub refuse (jeton absent, expiré ou
// sans le droit « Issues : lecture et écriture »), les logs ne sont pas perdus : ils sont gardés sur le serveur,
// dans data/logs/, et l'écran admin le signale.
const LOGS_DIR = path.join(DATA, 'logs');
function keepLogs(user, title, body, why) {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
  const file = path.join(LOGS_DIR, `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${String(user).replace(/[^a-z0-9_-]/gi, '')}.md`);
  fs.writeFileSync(file, `# ${title}\n\n${body}`);
  meta.logsKept = { at: Date.now(), file, why, count: (meta.logsKept?.count || 0) + 1 }; save();
  audit('admin', user, `logs gardés sur le serveur (${why})`);
  return { ok: true, kept: path.basename(file), why };
}
async function sendLogs(user, { text = '', version = '?', device = '?', note = '' }) {
  const title = `[logs] ${nameOf(user)} · v${version} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  const body = `**Utilisateur** : ${nameOf(user)}\n**Version** : ${version}\n**Appareil** : ${device}\n${note ? `**Note** : ${note}\n` : ''}\n\`\`\`text\n${String(text).slice(-60000)}\n\`\`\`\n`;
  if (!cfg.githubToken) return keepLogs(user, title, body, 'pas de githubToken dans la config du serveur');
  const post = (withLabel) => fetch(`https://api.github.com/repos/${settings.githubRepo}/issues`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.githubToken}`, Accept: 'application/vnd.github+json', 'User-Agent': 'genepi-ops', 'Content-Type': 'application/json' },
    body: JSON.stringify(withLabel ? { title, body, labels: ['logs'] } : { title, body }),
    signal: AbortSignal.timeout(20000)
  });
  try {
    let r = await post(true);
    if (r.status === 403 || r.status === 422) r = await post(false); // l'étiquette demande parfois plus de droits
    const j = await r.json().catch(() => ({}));
    if (r.ok) return { ok: true, url: j.html_url, number: j.number };
    log('logs github', r.status, j.message);
    return keepLogs(user, title, body, `GitHub refuse le jeton du serveur : ${j.message || r.status}`);
  } catch (e) {
    return keepLogs(user, title, body, `GitHub injoignable : ${e.message}`);
  }
}

function log(...a) { console.log(new Date().toISOString(), ...a); }

server.listen(PORT, cfg.host || '127.0.0.1', () => log(`Génépi Ops ${VERSION} sur ${cfg.host || '127.0.0.1'}:${PORT}`));

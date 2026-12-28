// Lecture OBD par un adaptateur ELM327 : décodage des réponses et calculs de conso. Aucune dépendance (testable seul).
// Uniquement des PID standard (SAE J1979) : rien de propre à Renault, donc rien de deviné.

// Octets de données d'une réponse au mode 01 (« 410C0FA0 » -> [0x0F, 0xA0]), ou null (NO DATA, erreur, autre PID).
// Plusieurs calculateurs peuvent répondre (moteur, hybride) : `all` renvoie toutes les réponses, sinon la première.
export function parsePid(raw, pid, all = false) {
  const head = '41' + pid.toUpperCase();
  const out = [];
  for (const line of String(raw || '').toUpperCase().split(/[\r\n>]+/)) {
    const hex = line.replace(/SEARCHING\.*/, '').replace(/\s+/g, '');
    if (!hex.startsWith(head) || hex.length % 2 || !/^[0-9A-F]+$/.test(hex)) continue;
    const bytes = hex.slice(head.length).match(/../g)?.map((x) => parseInt(x, 16));
    if (bytes) out.push(bytes);
  }
  return all ? out : out[0] || null;
}

// PID annoncés par la voiture : bitmaps 00, 20, 40… de tous les calculateurs, réunis.
export function supportedFrom(raw, base) {
  const set = new Set();
  for (const b of parsePid(raw, base, true)) {
    for (let i = 0; i < 32 && i >> 3 < b.length; i++) {
      if (b[i >> 3] & (0x80 >> (i & 7))) set.add((parseInt(base, 16) + i + 1).toString(16).toUpperCase().padStart(2, '0'));
    }
  }
  return set;
}

const w = (b) => b[0] * 256 + b[1];
// full : FF est une vraie valeur (100 %). Ailleurs, que des FF veut dire « pas de donnée » : contact coupé, un Captur
// hybride répond 255 km/h et 16 383 tr/min.
export const PIDS = {
  '04': { need: 1, full: true, f: (b) => b[0] / 2.55 },          // charge moteur, %
  '05': { need: 1, f: (b) => b[0] - 40 },            // liquide de refroidissement, °C
  '0B': { need: 1, f: (b) => b[0] },                 // pression d'admission, kPa
  '0C': { need: 2, f: (b) => w(b) / 4 },             // régime moteur, tr/min
  '0D': { need: 1, f: (b) => b[0] },                 // vitesse, km/h
  '0F': { need: 1, f: (b) => b[0] - 40 },            // air d'admission, °C
  '10': { need: 2, f: (b) => w(b) / 100 },           // débit d'air, g/s
  '2F': { need: 1, full: true, f: (b) => b[0] / 2.55 },          // niveau d'essence, %
  '5B': { need: 1, full: true, f: (b) => b[0] / 2.55 },          // batterie hybride, %
  '5E': { need: 2, f: (b) => w(b) / 20 },            // débit d'essence, L/h
  '9D': { need: 2, f: (b) => w(b) / 50 }             // débit d'essence, g/s
};
export function decode(raw, pid) {
  const b = parsePid(raw, pid);
  const p = PIDS[pid];
  if (!b || !p || b.length < p.need) return null;
  if (!p.full && b.slice(0, p.need).every((x) => x === 0xFF)) return null;
  return p.f(b);
}

const ESSENCE_G_L = 745, AIR_ESSENCE = 14.7, CYLINDREE_L = 1.6; // E-Tech : 1,6 L essence
// D'où vient la conso, du plus fiable au moins fiable. `estimated` : calculée depuis l'air aspiré, pas mesurée.
export function fuelSource(sup) {
  if (sup.has('9D')) return { id: '9D', pids: ['9D'], estimated: false };
  if (sup.has('5E')) return { id: '5E', pids: ['5E'], estimated: false };
  if (sup.has('10')) return { id: '10', pids: ['10'], estimated: true };
  if (sup.has('0B') && sup.has('0F')) return { id: '0B', pids: ['0B', '0F'], estimated: true };
  return null;
}
// Débit d'essence en L/h, ou null si la donnée manque. Moteur thermique arrêté = 0, quoi que dise le capteur d'air.
export function litersPerHour(src, v) {
  if (v['0C'] != null && v['0C'] < 100) return 0;
  const air = (gps) => (gps / AIR_ESSENCE / ESSENCE_G_L) * 3600;
  if (!src || src.pids.some((p) => v[p] == null)) return null;
  if (src.id === '9D') return (v['9D'] / ESSENCE_G_L) * 3600;
  if (src.id === '5E') return v['5E'];
  if (src.id === '10') return air(v['10']);
  if (v['0C'] == null) return null;
  // Masse d'air par la pression : cylindrée x régime / 2 x remplissage (~85 %) x densité.
  const m3s = (CYLINDREE_L / 1000) * (v['0C'] / 120) * 0.85;
  return air(((v['0B'] * 1000) / (287 * (v['0F'] + 273.15))) * m3s * 1000);
}

// ---------- Cumuls du trajet ----------
// km : distance lue par l'OBD. evKm : moteur thermique arrêté, sur les rpmKm où le régime était connu.
// litres : essence, sur les fuelKm où la conso était connue.
export const emptyTrip = (now = Date.now()) => ({ start: now, km: 0, rpmKm: 0, evKm: 0, fuelKm: 0, litres: 0 });
const MAX_GAP_S = 10; // au-delà (Bluetooth coupé, appli gelée), on n'invente rien pour le trou
export function addSample(trip, prev, cur) {
  const dt = prev ? (cur.ts - prev.ts) / 1000 : 0;
  if (!(dt > 0 && dt <= MAX_GAP_S) || cur.speed == null || prev.speed == null) return trip;
  const km = ((cur.speed + prev.speed) / 2 / 3600) * dt;
  const t = { ...trip, km: trip.km + km };
  if (cur.rpm != null) { t.rpmKm += km; if (cur.rpm < 100) t.evKm += km; }
  if (cur.lph != null) { t.fuelKm += km; t.litres += (cur.lph / 3600) * dt; }
  return t;
}
export const avgL100 = (t) => (t.fuelKm >= 0.5 ? (t.litres / t.fuelKm) * 100 : null);
export const evShare = (t) => (t.rpmKm >= 0.1 ? (t.evKm / t.rpmKm) * 100 : null);

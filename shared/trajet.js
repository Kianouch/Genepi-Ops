// Trajet vers Valfréjus sans réseau ni service externe : on projette la position GPS sur l'axe A6 / A43.
// Les km cumulés sont approximatifs (à une dizaine de km près au départ, de mieux en mieux ensuite).
// Ce n'est pas un GPS : pas de bouchons, pas de déviations.
import { distM } from './compute.js';

export const AXE = [
  { name: 'Paris', lat: 48.823, lon: 2.325, km: 0 },
  { name: 'Évry', lat: 48.63, lon: 2.43, km: 28 },
  { name: 'Nemours', lat: 48.26, lon: 2.71, km: 78 },
  { name: 'Auxerre', lat: 47.83, lon: 3.65, km: 168 },
  { name: 'Avallon', lat: 47.5, lon: 4.03, km: 216 },
  { name: 'Pouilly-en-Auxois', lat: 47.26, lon: 4.57, km: 268 },
  { name: 'Beaune', lat: 47.01, lon: 4.86, km: 310 },
  { name: 'Chalon', lat: 46.79, lon: 4.83, km: 337 },
  { name: 'Mâcon', lat: 46.31, lon: 4.8, km: 393 },
  { name: 'Lyon', lat: 45.72, lon: 4.95, km: 463 },
  { name: 'Bourgoin', lat: 45.6, lon: 5.27, km: 495 },
  { name: 'Chambéry', lat: 45.57, lon: 5.9, km: 557 },
  { name: 'Aiton', lat: 45.56, lon: 6.25, km: 590 },
  { name: 'Saint-Jean-de-Maurienne', lat: 45.27, lon: 6.35, km: 627 },
  { name: 'Modane', lat: 45.195, lon: 6.66, km: 658 },
  { name: 'Valfréjus', lat: 45.174, lon: 6.6534, km: 666 }
];
const TOTAL = AXE.at(-1).km;
const CORRIDOR_M = 25e3;

// Position sur l'axe : { km, off } (off = distance à l'axe, en mètres).
export function project(p) {
  let best = null;
  for (let i = 1; i < AXE.length; i++) {
    const a = AXE[i - 1], b = AXE[i];
    const k = Math.cos((p.lat * Math.PI) / 180);
    const dx = (b.lon - a.lon) * k, dy = b.lat - a.lat;
    const t = Math.max(0, Math.min(1, ((p.lon - a.lon) * k * dx + (p.lat - a.lat) * dy) / (dx * dx + dy * dy)));
    const off = distM(p, { lat: a.lat + dy * t, lon: a.lon + (b.lon - a.lon) * t });
    if (!best || off < best.off) best = { off, km: a.km + (b.km - a.km) * t };
  }
  return best;
}

// Heures de route restantes : 110 km/h de moyenne sur autoroute, 40 entre Modane et la station.
const hours = (from, to) => {
  const col = AXE.at(-2).km;
  const slow = Math.max(0, to - Math.max(from, col));
  return (to - from - slow) / 110 + slow / 40;
};

// back = retour vers Paris. Renvoie { dest, left (km), eta (ms), next: { name, km } | null, pct }.
export function progress(p, { back = false, now = Date.now() } = {}) {
  const dest = back ? AXE[0] : AXE.at(-1);
  const at = project(p);
  if (at.off > CORRIDOR_M) { // hors de l'axe : vol d'oiseau majoré
    const left = (distM(p, dest) / 1000) * 1.3;
    return { dest: dest.name, left, eta: now + (left / 80) * 3600e3, next: null, pct: null };
  }
  const left = back ? at.km : TOTAL - at.km;
  const h = back ? hours(0, at.km) : hours(at.km, TOTAL);
  const stops = (back ? AXE.slice(1, -1).reverse() : AXE.slice(1, -1)).map((s) => ({ name: s.name, km: back ? at.km - s.km : s.km - at.km }));
  return { dest: dest.name, left, eta: now + h * 3600e3, next: stops.find((s) => s.km > 1) || null, pct: (1 - left / TOTAL) * 100 };
}

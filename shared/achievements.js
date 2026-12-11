// Achievements des tournées (shots, Fart, bières). Tous visibles, avec condition et progression :
// aucune surprise. Calculés à partir de l'état, donc identiques sur tous les téléphones et le serveur.
import { parisNow } from './compute.js';

const hourOf = (t) => parisNow(t.at || t.ts).h;
const shotsOf = (t, u) => (t.shots || {})[u] || 0;
const drank = (t, u) => shotsOf(t, u) > 0;
const count = (list, f) => list.filter(f).length;
const maxPerKey = (list, keyFn) => {
  const m = {};
  for (const x of list) { const k = keyFn(x); m[k] = (m[k] || 0) + 1; }
  return Math.max(0, ...Object.values(m));
};

// ctx = { mine: tournées où u a bu, paid: tournées payées par u, all: toutes, users }
export const ACHIEVEMENTS = [
  { id: 'bapteme', emoji: '🍼', name: 'Baptême', desc: 'Boire son premier shot', goal: 1, calc: (c, u) => c.shots },
  { id: 'dixdeder', emoji: '🔟', name: 'Dix de der', desc: 'Boire 10 shots', goal: 10, calc: (c) => c.shots },
  { id: 'titane', emoji: '🫀', name: 'Foie en titane', desc: 'Boire 30 shots', goal: 30, calc: (c) => c.shots },
  { id: 'premiersang', emoji: '💸', name: 'Premier sang', desc: 'Payer sa première tournée', goal: 1, calc: (c) => c.paid.length },
  { id: 'mecene', emoji: '👑', name: 'Mécène officiel', desc: 'Payer 5 tournées', goal: 5, calc: (c) => c.paid.length },
  { id: 'banque', emoji: '🏦', name: 'Banque de France', desc: 'Payer 10 tournées', goal: 10, calc: (c) => c.paid.length },
  { id: 'pique', emoji: '🦜', name: 'Pique-assiette pro', desc: 'Boire 10 shots sans avoir payé une seule tournée', goal: 10, calc: (c) => (c.paid.length ? 0 : c.shots) },
  { id: 'generale', emoji: '🤝', name: 'Tournée générale', desc: 'Payer une tournée où toute la bande boit', goal: 1, calc: (c, u) => count(c.paid, (t) => c.users.every((x) => drank(t, x.id))) },
  { id: 'doublette', emoji: '✌️', name: 'Doublette', desc: 'Boire 2 shots ou plus dans la même tournée', goal: 1, calc: (c, u) => count(c.mine, (t) => shotsOf(t, u) >= 2) },
  { id: 'matin', emoji: '🌅', name: 'Apéro du matin', desc: 'Trinquer avant midi', goal: 1, calc: (c) => count(c.mine, (t) => hourOf(t) >= 5 && hourOf(t) < 12) },
  { id: 'hibou', emoji: '🦉', name: 'Hibou', desc: 'Trinquer entre 1 h et 5 h du matin', goal: 1, calc: (c) => count(c.mine, (t) => hourOf(t) >= 1 && hourOf(t) < 5) },
  { id: 'triple', emoji: '🎰', name: 'Triplé', desc: '3 tournées dans la même heure', goal: 3, calc: (c) => maxPerKey(c.mine, (t) => `${t.date}-${Math.floor(hourOf(t))}`) },
  { id: 'train', emoji: '🚂', name: 'Train fou', desc: '5 tournées dans la même journée', goal: 5, calc: (c) => maxPerKey(c.mine, (t) => t.date) },
  { id: 'fartiste', emoji: '🍺', name: 'Fartiste', desc: '3 tournées de Fart', goal: 3, calc: (c) => count(c.mine, (t) => t.kind === 'fat') },
  { id: 'fidele', emoji: '🪑', name: 'Pilier du Fart', desc: '5 bières au Fart', goal: 5, calc: (c) => count(c.mine, (t) => t.kind === 'biere' && t.venue === 'Fart') },
  { id: 'irlandais', emoji: '☘️', name: "Irlandais d'adoption", desc: '5 bières au Celtic', goal: 5, calc: (c) => count(c.mine, (t) => t.kind === 'biere' && t.venue === 'Celtic') },
  { id: 'tourdesbars', emoji: '🔁', name: 'Tour des bars', desc: 'Une bière au Fart ET une au Celtic le même jour', goal: 1, calc: (c) => {
    const days = {};
    for (const t of c.mine) if (t.kind === 'biere' && t.venue) (days[t.date] ||= new Set()).add(t.venue);
    return Object.values(days).some((s) => s.size >= 2) ? 1 : 0;
  } },
  { id: 'chelem', emoji: '🌈', name: 'Grand chelem', desc: 'Un Génépi, un Fart et une bière le même jour', goal: 1, calc: (c) => {
    const days = {};
    for (const t of c.mine) (days[t.date] ||= new Set()).add(t.kind || 'genepi');
    return Object.values(days).some((s) => s.size >= 3) ? 1 : 0;
  } },
  { id: 'photogenique', emoji: '🤳', name: 'Photogénique', desc: 'Être sur 10 photos de tournée', goal: 10, calc: (c, u) => count(c.mine, (t) => t.photos?.[u]) },
  { id: 'fantome', emoji: '👻', name: 'Fantôme', desc: '3 tournées bues sans photo de toi', goal: 3, calc: (c, u) => count(c.mine, (t) => !t.photos?.[u] && Date.now() - (t.at || t.ts) > 60e3) },
  { id: 'comptable', emoji: '🧮', name: 'Comptable', desc: 'Payer une tournée en notant le prix', goal: 1, calc: (c) => count(c.paid, (t) => t.price > 0) },
  { id: 'quarantedeux', emoji: '🌌', name: 'La réponse', desc: 'Boire à la tournée n°42', goal: 42, calc: (c) => (c.mine.some((t) => t.num === 42) ? 42 : Math.min(41, c.all.length)) }
];

export function achievementsOf(state, users, u) {
  const all = state.tournees || [];
  const ctx = { all, users, mine: all.filter((t) => drank(t, u)), paid: all.filter((t) => t.payer === u) };
  ctx.shots = ctx.mine.reduce((s, t) => s + shotsOf(t, u), 0);
  return ACHIEVEMENTS.map((a) => {
    const progress = Math.min(a.goal, a.calc(ctx, u) || 0);
    return { ...a, progress, done: progress >= a.goal };
  });
}

// { user: Set(ids débloqués) }
export function unlockedMap(state, users) {
  return Object.fromEntries(users.map((x) => [x.id, new Set(achievementsOf(state, users, x.id).filter((a) => a.done).map((a) => a.id))]));
}

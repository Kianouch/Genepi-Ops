// Calculs : présence, comptes, jauges, Génépi.

export const BUDGET = { bouffe: 30, bar: 60 };

// Comptes qui ne sont pas des personnes (téléphone de la voiture, tablette de l'appart…) : ils se connectent et
// apparaissent sur le radar, mais ne comptent ni dans les comptes, ni dans le Génépi, ni dans les classements, ni au
// Loto, ni dans Tricount, ni dans l'alerte d'immobilité. Réglage `person: false` (ou `device: true`) dans la config ;
// à défaut, deviné par l'emoji (🚗, 🏠…).
const THING_EMOJI = ['🚗', '🚙', '🚐', '🛻', '🏎️', '🚘', '🏠', '🏡', '🏘️', '🏨', '🏢', '📱', '💻', '🖥️', '📺', '🤖'];
export function isPerson(u) {
  if (!u) return false;
  if (u.person === false || u.device === true) return false;
  if (u.person === true) return true;
  return !THING_EMOJI.includes(u.emoji);
}
export const peopleOf = (users) => (users || []).filter(isPerson);

export function presentOn(users, date) {
  return users.filter((u) => (!u.from || date >= u.from) && (!u.until || date <= u.until)).map((u) => u.id);
}

// Qui partage une dépense par défaut : les présents ce jour-là, sinon tout le monde (avant/après le séjour).
export function defaultFor(users, date) {
  const p = presentOn(users, date);
  return p.length ? p : users.map((u) => u.id);
}

// Toutes les lignes de comptes : dépenses + tournées payées (prix > 0).
export function ledger(state) {
  const rows = state.expenses.map((e) => ({ ...e, kind: 'expense' }));
  for (const t of state.tournees) {
    if (t.price > 0 && t.payer) {
      const drinkers = Object.entries(t.shots || {}).filter(([, n]) => n > 0).map(([u]) => u);
      rows.push({
        id: 't-' + t.id,
        kind: 'tournee',
        date: t.date,
        amount: t.price,
        cat: 'genepi',
        label: `Tournée n°${t.num}${t.kind === 'fat' ? ' (Fart)' : t.kind === 'biere' ? ` (bière${t.venue ? ' au ' + t.venue : ''})` : ''}`,
        payer: t.payer,
        for: drinkers.length ? drinkers : t.for || []
      });
    }
  }
  return rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.ts || 0) - (a.ts || 0)));
}

export function balances(state, users) {
  const bal = Object.fromEntries(users.map((u) => [u.id, { paid: 0, share: 0 }]));
  for (const r of ledger(state)) {
    const who = (r.for || []).filter((id) => bal[id]);
    if (!who.length || !bal[r.payer]) continue;
    bal[r.payer].paid += r.amount;
    for (const id of who) bal[id].share += shareOf(r, id);
  }
  for (const id in bal) bal[id].net = round2(bal[id].paid - bal[id].share);
  return bal;
}

// Part d'une personne dans une ligne : montant exact si la dépense en porte (venue de Tricount), au prorata des
// nuits (loyer), sinon à parts égales.
export function shareOf(r, id) {
  if (r.shares) return Number(r.shares[id] || 0);
  const who = r.for || [];
  if (!who.includes(id)) return 0;
  if (r.nights) {
    const total = who.reduce((s, u) => s + (r.nights[u] || 0), 0);
    if (total > 0) return (r.amount * (r.nights[id] || 0)) / total;
  }
  return r.amount / who.length;
}
// Nuits entre l'arrivée et le départ (dates AAAA-MM-JJ).
export function nightsBetween(from, until) {
  if (!from || !until) return 0;
  return Math.max(0, Math.round((Date.parse(until + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86400000));
}

// Qui rembourse qui (algorithme glouton, au centime).
export function settlements(bal) {
  const debt = [], cred = [];
  for (const [id, b] of Object.entries(bal)) {
    if (b.net < -0.005) debt.push({ id, v: -b.net });
    else if (b.net > 0.005) cred.push({ id, v: b.net });
  }
  debt.sort((a, b) => b.v - a.v);
  cred.sort((a, b) => b.v - a.v);
  const out = [];
  let i = 0, j = 0;
  while (i < debt.length && j < cred.length) {
    const v = Math.min(debt[i].v, cred[j].v);
    out.push({ from: debt[i].id, to: cred[j].id, amount: round2(v) });
    debt[i].v -= v; cred[j].v -= v;
    if (debt[i].v < 0.005) i++;
    if (cred[j].v < 0.005) j++;
  }
  return out;
}

// Jauges : ce qui a été dépensé en bouffe / bar (Génépi compris) vs budget par jour et par personne.
export function gauges(state, users, today) {
  const rows = ledger(state);
  const catOf = (c) => (c === 'genepi' ? 'bar' : c);
  const res = {};
  for (const cat of ['bouffe', 'bar']) {
    const todayRows = rows.filter((r) => r.date === today && catOf(r.cat) === cat);
    const spentToday = sum(todayRows.map((r) => r.amount));
    const presentToday = defaultFor(users, today).length;
    // Cumul sur le séjour : personnes-jours écoulés.
    const start = minDate(users.map((u) => u.from).filter(Boolean));
    let personDays = 0;
    if (start && today >= start) {
      for (let d = start; d <= today; d = addDays(d, 1)) personDays += presentOn(users, d).length;
    }
    const tripRows = rows.filter((r) => start && r.date >= start && r.date <= today && catOf(r.cat) === cat);
    res[cat] = {
      budget: BUDGET[cat],
      today: { spent: spentToday, budget: BUDGET[cat] * presentToday },
      trip: { spent: sum(tripRows.map((r) => r.amount)), budget: BUDGET[cat] * personDays }
    };
  }
  return res;
}

export function genepiStats(state, users) {
  const s = Object.fromEntries(users.map((u) => [u.id, { tournees: 0, euros: 0, shots: 0, offered: 0 }]));
  for (const t of state.tournees) {
    if (t.payer && s[t.payer]) { s[t.payer].tournees++; s[t.payer].euros += t.price || 0; s[t.payer].offered += sum(Object.values(t.shots || {})); }
    for (const [u, n] of Object.entries(t.shots || {})) if (s[u]) s[u].shots += n;
  }
  for (const e of state.expenses) if (e.cat === 'genepi' && s[e.payer]) s[e.payer].euros += e.amount;
  const ids = Object.keys(s);
  const best = (f) => {
    const vals = ids.map((id) => [id, f(s[id])]);
    const max = Math.max(...vals.map(([, v]) => v));
    return max > 0 ? vals.filter(([, v]) => v === max).map(([id]) => id) : [];
  };
  const badges = {
    mecene: best((x) => x.euros + x.tournees),
    pique: best((x) => x.shots - x.offered),
    foie: best((x) => x.shots)
  };
  // Qui est en retard : moins de tournées payées que la moyenne.
  const avg = ids.length ? sum(ids.map((id) => s[id].tournees)) / ids.length : 0;
  const late = ids.filter((id) => s[id].tournees < avg - 0.5);
  return { stats: s, badges, late };
}

export function toCSV(state, users) {
  const name = (id) => users.find((u) => u.id === id)?.name || id;
  const lines = [['Date', 'Libellé', 'Catégorie', 'Montant', 'Payé par', 'Pour'].join(';')];
  for (const r of ledger(state)) {
    lines.push([r.date, (r.label || '').replace(/;/g, ','), r.cat, r.amount.toFixed(2).replace('.', ','), name(r.payer), (r.for || []).map((id) => (r.shares ? `${name(id)} (${Number(r.shares[id] || 0).toFixed(2).replace('.', ',')})` : r.nights ? `${name(id)} (${r.nights[id] || 0} nuit${r.nights[id] > 1 ? 's' : ''})` : name(id))).join(' + ')].join(';'));
  }
  lines.push('');
  const bal = balances(state, users);
  lines.push(['Qui', 'A payé', 'Sa part', 'Solde'].join(';'));
  for (const u of users) {
    const b = bal[u.id];
    lines.push([u.name, b.paid.toFixed(2), b.share.toFixed(2), b.net.toFixed(2)].map((x) => String(x).replace('.', ',')).join(';'));
  }
  const st = settlements(bal);
  lines.push('');
  lines.push(['Qui rembourse', 'À qui', 'Montant'].join(';'));
  if (!st.length) lines.push('Tout le monde est quitte;;');
  for (const x of st) lines.push([name(x.from), name(x.to), x.amount.toFixed(2).replace('.', ',')].join(';'));
  const g = genepiStats(state, users);
  lines.push('');
  lines.push(['Génépi', 'Tournées payées', 'Euros', 'Shots bus'].join(';'));
  for (const u of users) {
    const x = g.stats[u.id];
    lines.push([u.name, x.tournees, x.euros.toFixed(2).replace('.', ','), x.shots].join(';'));
  }
  return lines.join('\n');
}

export const sum = (a) => a.reduce((x, y) => x + y, 0);
export const round2 = (x) => Math.round(x * 100) / 100;
const minDate = (a) => (a.length ? a.reduce((x, y) => (x < y ? x : y)) : null);

export function addDays(date, n) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Date du jour à Paris (YYYY-MM-DD) et heure décimale.
// Formateur créé une seule fois : en construire un à chaque appel coûte cher (stats = des milliers de points).
let parisFmt;
export function parisNow(ts = Date.now()) {
  parisFmt ||= new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const p = {};
  for (const x of parisFmt.formatToParts(new Date(ts))) p[x.type] = x.value;
  const hour = Number(p.hour === '24' ? 0 : p.hour);
  return { date: `${p.year}-${p.month}-${p.day}`, hour, minute: Number(p.minute), h: hour + Number(p.minute) / 60 };
}

export function distM(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// Stats de ski « gros grain » à partir des points du radar (un point toutes les ~2 min).
// Trous de plus de 15 min ignorés (pause, pas de réseau, partage coupé).
// Seul le ski compte : points autour du domaine et au-dessus de minAlt (ni l'autoroute, ni Modane, ni la route
// de la station), et rien du tout tant qu'on n'est pas monté plus haut que liftAlt dans la journée (village à 1 550 m).
const MIN_ALT = 1480, LIFT_ALT = 1750, AROUND = 0.02;
export const hasSkied = (altMax, domain) => altMax == null || altMax >= (domain?.liftAlt ?? LIFT_ALT);
export function skiStats(points, domain) {
  const near = (p) => !domain || (p.lat > domain.minLat - AROUND && p.lat < domain.maxLat + AROUND && p.lon > domain.minLon - AROUND && p.lon < domain.maxLon + AROUND
    && (p.alt == null || p.alt >= (domain.minAlt ?? MIN_ALT)));
  let pts = [...(points || [])].filter((p) => !(p.acc > 150) && near(p)).sort((a, b) => a.ts - b.ts);
  const alts = pts.map((p) => p.alt).filter((a) => a != null);
  if (domain && alts.length && !hasSkied(alts.reduce((a, b) => Math.max(a, b)), domain)) pts = [];
  const out = { points: pts.length, km: 0, altMax: null, altMin: null, descent: 0, ascent: 0, minutes: 0, first: pts[0]?.ts || null, last: pts[pts.length - 1]?.ts || null };
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.alt != null) {
      out.altMax = out.altMax == null ? p.alt : Math.max(out.altMax, p.alt);
      out.altMin = out.altMin == null ? p.alt : Math.min(out.altMin, p.alt);
    }
    if (!i) continue;
    const q = pts[i - 1];
    const dt = p.ts - q.ts;
    if (dt <= 0 || dt > 15 * 60e3) continue;
    const d = distM(q, p);
    if (d / (dt / 1000) > 40) continue; // > 144 km/h : point GPS aberrant
    out.km += d / 1000;
    out.minutes += dt / 60e3;
    if (p.alt != null && q.alt != null) {
      const dz = p.alt - q.alt;
      if (dz < -10) out.descent += -dz; else if (dz > 10) out.ascent += dz;
    }
  }
  out.km = Math.round(out.km * 10) / 10;
  out.descent = Math.round(out.descent);
  out.ascent = Math.round(out.ascent);
  out.minutes = Math.round(out.minutes);
  return out;
}

// ---------- Loto Lose : podium des losers du soir ----------
// 1er loser = 3 points de lose, 2e = 2, 3e = 1. Plus on a de points, plus on est loser.
export function lotoStats(state, users) {
  const days = Object.entries(state.loto || {}).sort(([a], [b]) => a.localeCompare(b));
  const s = Object.fromEntries(users.map((u) => [u.id, { places: [0, 0, 0], points: 0, streak: 0, bestStreak: 0 }]));
  for (const [, d] of days) {
    (d.podium || []).forEach((u, i) => { if (s[u]) { s[u].places[i]++; s[u].points += 3 - i; } });
    for (const u of users) {
      const first = d.podium?.[0] === u.id;
      s[u.id].streak = first ? s[u.id].streak + 1 : 0;
      s[u.id].bestStreak = Math.max(s[u.id].bestStreak, s[u.id].streak);
    }
  }
  const ranking = users.map((u) => ({ id: u.id, ...s[u.id] }))
    .sort((a, b) => b.points - a.points || b.places[0] - a.places[0] || b.places[1] - a.places[1]);
  return { days, stats: s, ranking, last: days.at(-1) || null };
}

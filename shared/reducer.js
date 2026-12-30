// État partagé entre le serveur et les téléphones.
// Chaque modification est une "op" avec un id unique : rejouer une op ne fait rien (file hors ligne).

export const CATS = [
  { id: 'bouffe', label: 'Bouffe', emoji: '🍕' },
  { id: 'bar', label: 'Bar', emoji: '🍺' },
  { id: 'genepi', label: 'Génépi', emoji: '🥃' },
  { id: 'courses', label: 'Courses', emoji: '🛒' },
  { id: 'essence', label: 'Essence / péage', emoji: '⛽' },
  { id: 'forfait', label: 'Forfait', emoji: '🎿' },
  { id: 'logement', label: 'Loyer', emoji: '🏠' },
  { id: 'autre', label: 'Autre', emoji: '🧾' }
];

export const CHECK_ITEMS = [
  { id: 'dva', label: 'DVA allumé et testé' },
  { id: 'pelle', label: 'Pelle' },
  { id: 'sonde', label: 'Sonde' },
  { id: 'risque', label: "Risque d'avalanche du jour lu" }
];

export function emptyState() {
  return {
    seq: 0,
    seen: {},
    expenses: [],
    tournees: [],
    moments: [],
    rdvs: [],
    sos: [],
    alerts: [],
    checklist: {},
    risk: {},
    loto: {}, // date -> { podium: [1er loser, 2e, 3e], note, by, ts } : Loto Lose du soir au Celtic
    planPoints: {}, // id -> { x, y, lat, lon, label, by, ts } : calage du plan des pistes
    venues: {}, // nom du bar -> { lat, lon, by, ts } (calibré depuis l'appli)
    msgs: [] // tchat (appli + messages rapides de la montre) : { id, by, text, ts }, 200 derniers
  };
}

const byId = (list, id) => list.find((x) => x.id === id);
const without = (list, id) => list.filter((x) => x.id !== id);

// Applique une op. Renvoie true si l'état a changé.
export function apply(state, op) {
  if (!op || !op.opId || !op.type) return false;
  if (state.seen[op.opId]) return false;
  state.seen[op.opId] = 1;
  const d = op.data || {};
  switch (op.type) {
    case 'expense.add':
      if (!byId(state.expenses, d.id)) state.expenses.push(d);
      break;
    case 'expense.del':
      state.expenses = without(state.expenses, d.id);
      break;
    case 'tournee.start':
      if (!byId(state.tournees, d.id)) {
        d.num = state.tournees.length + 1;
        d.photos = d.photos || {};
        state.tournees.push(d);
      }
      break;
    case 'tournee.update': {
      const t = byId(state.tournees, d.id);
      if (t) {
        if (d.payer !== undefined) t.payer = d.payer;
        if (d.price !== undefined) t.price = d.price;
        if (d.shots !== undefined) t.shots = d.shots;
      }
      break;
    }
    case 'tournee.photo': {
      const t = byId(state.tournees, d.id);
      if (t) t.photos[d.user] = d.file;
      break;
    }
    case 'tournee.del':
      state.tournees = without(state.tournees, d.id);
      break;
    case 'moment.add':
      if (!byId(state.moments, d.id)) state.moments.push(d);
      break;
    case 'moment.del':
      state.moments = without(state.moments, d.id);
      break;
    case 'rdv.add':
      if (!byId(state.rdvs, d.id)) state.rdvs.push(d);
      break;
    case 'rdv.del':
      state.rdvs = without(state.rdvs, d.id);
      break;
    case 'sos.add':
      if (!byId(state.sos, d.id)) state.sos.push(d);
      break;
    case 'sos.ack': {
      const s = byId(state.sos, d.id);
      if (s) s.ack = d.by || true;
      break;
    }
    case 'alert.add':
      if (!byId(state.alerts, d.id)) state.alerts.push(d);
      break;
    case 'alert.ack': {
      const a = byId(state.alerts, d.id);
      if (a) a.ack = d.by || true;
      break;
    }
    case 'check.set': {
      const day = (state.checklist[d.date] ||= {});
      const mine = (day[d.user] ||= {});
      mine[d.item] = !!d.value;
      break;
    }
    case 'loto.set':
      (state.loto ||= {})[d.date] = { podium: (d.podium || []).slice(0, 3), note: d.note || '', by: d.by, ts: d.ts };
      break;
    case 'loto.del':
      if (state.loto) delete state.loto[d.date];
      break;
    case 'plan.point':
      (state.planPoints ||= {})[d.id] = { x: d.x, y: d.y, lat: d.lat, lon: d.lon, label: d.label || '', by: d.by, ts: d.ts };
      break;
    case 'plan.del':
      if (state.planPoints) delete state.planPoints[d.id];
      break;
    case 'venue.set':
      (state.venues ||= {})[d.name] = { lat: d.lat, lon: d.lon, by: d.by, ts: d.ts };
      break;
    case 'msg.add': {
      const list = (state.msgs ||= []);
      if (!byId(list, d.id)) { list.push({ id: d.id, by: d.by, text: String(d.text || '').slice(0, 300), ts: d.ts }); if (list.length > 200) list.splice(0, list.length - 200); }
      break;
    }
    case 'risk.set':
      state.risk[d.date] = { value: d.value, by: d.by };
      break;
    // Remise à zéro avant le vrai séjour (admin, via le serveur). Les dépenses « seed-… » (config) sont gardées,
    // comme le calage du plan et des bars.
    case 'admin.reset': {
      const parts = new Set(d.parts || []);
      if (parts.has('genepi')) state.tournees = [];
      if (parts.has('comptes')) state.expenses = state.expenses.filter((e) => String(e.id).startsWith('seed-'));
      if (parts.has('moments')) Object.assign(state, { moments: [], rdvs: [], sos: [], alerts: [], loto: {}, risk: {} });
      state.resetAt = d.ts;
      break;
    }
    default:
      return false;
  }
  return true;
}

// Ops qui méritent une notification aux autres.
export const NOTIFY_TYPES = new Set(['rdv.add', 'sos.add', 'alert.add', 'tournee.start', 'loto.set', 'msg.add']);

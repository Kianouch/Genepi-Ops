// 🎱 Loto Lose : tous les soirs vers 19 h au Celtic. On note le podium des LOSERS (1er loser = le plus nul).
import { h, sheet, toast, chips, dayLabel } from '../ui.js';
import { store, dispatch, nameOf, userOf, serverNow } from '../api.js';
import { lotoStats, parisNow, presentOn } from '../../shared/compute.js';

const MEDALS = ['🥇', '🥈', '🥉'];
const RANKS = ['1er loser', '2e loser', '3e loser'];

// Podium inversé : de gauche à droite, du grand perdant (marche la plus basse) au presque gagnant (la plus haute).
export function lotoCard() {
  const L = store.settings.loto || { from: '2027-01-02', time: '19:00', place: 'Celtic' };
  const { days, ranking, last } = lotoStats(store.state, store.users);
  const today = parisNow(serverNow()).date;
  const tonight = store.state.loto?.[today];
  const started = today >= L.from;
  const podium = last?.[1]?.podium || [];
  const col = (i) => {
    const u = userOf(podium[i]);
    return h('div', { class: `lp lp${i + 1}` },
      h('div', { class: 'lp-who' }, u ? `${u.emoji || ''} ${u.name}` : '—'),
      h('div', { class: 'lp-step' }, h('span', {}, MEDALS[i]), h('small', {}, RANKS[i])));
  };
  return h('div', { class: 'card loto' },
    h('h3', {}, `🎱 Loto Lose · ${L.place}, vers ${L.time.replace(':', ' h ')}`),
    started ? null : h('p', { class: 'muted' }, `Premier tirage le ${dayLabel(L.from)}. Inratable.`),
    last ? h('small', { class: 'muted' }, `Podium des losers · ${dayLabel(last[0])}${last[1].note ? ' · ' + last[1].note : ''}`) : null,
    last ? h('div', { class: 'loto-podium' }, col(0), col(1), col(2)) : h('p', { class: 'muted' }, 'Pas encore de podium. Allez perdre.'),
    h('button', { class: 'btn gold', onclick: () => editSheet(today) }, tonight ? '✏️ Corriger le podium de ce soir' : '🎱 Noter le podium de ce soir'),
    days.length ? h('table', { class: 'tbl' },
      h('tr', {}, h('th', {}, ''), h('th', {}, '🥇'), h('th', {}, '🥈'), h('th', {}, '🥉'), h('th', {}, 'Lose'), h('th', {}, 'Série')),
      ...ranking.map((r, i) => h('tr', {},
        h('td', {}, `${i === 0 && r.points ? '👑 ' : ''}${userOf(r.id)?.emoji || ''} ${nameOf(r.id)}`),
        ...r.places.map((n) => h('td', {}, String(n))),
        h('td', {}, h('b', {}, String(r.points))),
        h('td', {}, r.bestStreak > 1 ? `${r.bestStreak} 🔥` : String(r.bestStreak))))) : null,
    days.length ? h('small', { class: 'muted' }, `${days.length} soirée${days.length > 1 ? 's' : ''} · 1er loser = 3 pts, 2e = 2, 3e = 1 · Série = plus longue série de 1er loser d'affilée`) : null,
    days.length ? h('details', {}, h('summary', {}, 'Historique'),
      ...[...days].reverse().map(([date, d]) => h('div', { class: 'item' },
        h('div', { class: 'grow' }, h('b', {}, dayLabel(date)), h('small', {}, d.podium.map((u, i) => `${MEDALS[i]} ${nameOf(u)}`).join('   ') + (d.note ? ` · ${d.note}` : ''))),
        h('button', { class: 'btn small ghost', onclick: () => editSheet(date) }, '✏️')))) : null);
}

function editSheet(date) {
  const cur = store.state.loto?.[date];
  const present = presentOn(store.users, date);
  const pool = store.users.filter((u) => present.includes(u.id) || cur?.podium?.includes(u.id));
  const list = pool.length ? pool : store.users;
  const opts = list.map((u) => ({ id: u.id, label: `${u.emoji || ''} ${u.name}` }));
  sheet(`🎱 Loto Lose · ${dayLabel(date)}`, (close) => {
    const picks = [0, 1, 2].slice(0, opts.length).map((i) => chips(opts, cur?.podium?.[i] ?? null));
    const note = h('input', { placeholder: 'Le commentaire du soir (facultatif)', value: cur?.note || '' });
    return h('div', {},
      h('p', { class: 'muted' }, 'Le 1er loser, c\'est le plus gros loser de la soirée.'),
      ...picks.flatMap((c, i) => [h('label', {}, `${MEDALS[i]} ${RANKS[i]}`), c]),
      note,
      h('button', { class: 'btn big', onclick: () => {
        const podium = picks.map((c) => c.value()).filter(Boolean);
        if (!podium.length) return toast('Choisis au moins le 1er loser');
        if (new Set(podium).size !== podium.length) return toast('Un loser par marche du podium');
        dispatch('loto.set', { date, podium, note: note.value.trim(), by: store.me, ts: serverNow() });
        toast('🎱 Podium des losers enregistré');
        close();
      } }, 'Valider le podium'),
      cur ? h('button', { class: 'btn ghost', onclick: () => { dispatch('loto.del', { date }); close(); } }, 'Effacer cette soirée') : null);
  });
}

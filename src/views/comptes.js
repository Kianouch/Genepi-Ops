import { h, fill, sheet, chips, euros, euros0, dayLabel, uid, toast } from '../ui.js';
import { store, dispatch, nameOf, serverNow, people } from '../api.js';
import { CATS } from '../../shared/reducer.js';
import { ledger, balances, settlements, gauges, defaultFor, parisNow, toCSV, nightsBetween, shareOf } from '../../shared/compute.js';
import { shareFile } from '../native.js';
import { icon } from '../icons.js';

let root;
export function mount(el) { root = el; update(); }

function gauge(label, g) {
  const pct = g.budget ? Math.min(100, (g.spent / g.budget) * 100) : 0;
  const over = g.spent > g.budget && g.budget > 0;
  return h('div', { class: 'gauge' },
    h('div', { class: 'gauge-head' }, h('span', {}, label), h('b', { class: over ? 'red' : '' }, `${euros0(g.spent)} / ${euros0(g.budget)}`)),
    h('div', { class: 'bar' }, h('i', { style: { width: pct + '%' }, class: over ? 'over' : pct > 80 ? 'warn' : '' })));
}

export function update() {
  if (!root) return;
  const users = people();
  const today = parisNow(serverNow()).date;
  const g = gauges(store.state, users, today);
  const bal = balances(store.state, users);
  const st = settlements(bal);
  const rows = ledger(store.state);
  const total = rows.reduce((s, r) => s + r.amount, 0);

  const byDate = {};
  for (const r of rows) (byDate[r.date] ||= []).push(r);

  fill(root, 
    h('button', { class: 'btn big', onclick: () => addExpense() }, icon('plus', 22), 'Ajouter une dépense'),
    h('div', { class: 'card' },
      h('h3', {}, "Jauges du jour"),
      gauge('🍕 Bouffe (30 €/pers.)', g.bouffe.today),
      gauge('🍺 Bar + Génépi (60 €/pers.)', g.bar.today),
      h('h3', {}, 'Depuis le début du séjour'),
      gauge('🍕 Bouffe', g.bouffe.trip),
      gauge('🍺 Bar + Génépi', g.bar.trip)),
    h('div', { class: 'card' },
      h('h3', {}, `Soldes · ${euros0(total)} dépensés`),
      ...users.map((u) => {
        const b = bal[u.id];
        return h('div', { class: 'item' }, h('span', { class: 'emoji' }, u.emoji), h('div', { class: 'grow' }, h('b', {}, u.name), h('small', {}, `a payé ${euros(b.paid)} · sa part ${euros(b.share)}`)),
          h('b', { class: b.net < -0.005 ? 'red' : 'green' }, (b.net > 0 ? '+' : '') + euros(b.net)));
      }),
      st.length ? h('div', { class: 'settle' }, ...st.map((s) => h('div', {}, `👉 ${nameOf(s.from)} doit ${euros(s.amount)} à ${nameOf(s.to)}`))) : h('small', {}, 'Tout le monde est quitte. Champagne (ou Génépi).'),
      h('button', { class: 'btn ghost', onclick: exportCSV }, icon('share', 18), 'Exporter le tableau')),
    tcLine(),
    h('h3', {}, 'Dépenses'),
    ...Object.entries(byDate).map(([date, list]) => h('div', {},
      h('div', { class: 'day' }, dayLabel(date)),
      h('div', { class: 'list' }, ...list.map((r) => {
        const cat = CATS.find((c) => c.id === r.cat);
        return h('div', { class: 'item', onclick: () => details(r) },
          h('span', { class: 'emoji' }, cat?.emoji || '🧾'),
          h('div', { class: 'grow' }, h('b', {}, r.label || cat?.label || r.cat, tcBadge(r)), h('small', {}, `${nameOf(r.payer)} ${r.transfer ? 'rembourse' : 'pour'} ${r.nights ? 'tous, au prorata des nuits' : r.for.length === users.length ? 'tous' : r.for.map(nameOf).join(', ')}`)),
          h('b', {}, euros(r.amount)));
      }))))
  );
}

export function addExpense(preset = {}) {
  const users = people();
  const today = parisNow(serverNow()).date;
  sheet('Nouvelle dépense', (close) => {
    const amount = h('input', { type: 'number', inputmode: 'decimal', step: '0.01', placeholder: '0,00 €', class: 'amount', value: preset.amount || '' });
    const date = h('input', { type: 'date', value: preset.date || today });
    const payer = chips(users.map((u) => ({ id: u.id, label: u.name })), preset.payer || (users.some((u) => u.id === store.me) ? store.me : users[0]?.id));
    let forChips = chips(users.map((u) => ({ id: u.id, label: u.name })), defaultFor(users, date.value), { multi: true });
    const forWrap = h('div', {}, h('label', {}, 'Pour'), forChips);
    date.addEventListener('change', () => { forChips = chips(users.map((u) => ({ id: u.id, label: u.name })), defaultFor(users, date.value), { multi: true }); forWrap.replaceChildren(h('label', {}, 'Pour'), forChips); });
    // Loyer : chacun paie au prorata de ses nuits. On demande l'arrivée et le départ de chacun (préremplis).
    const stay = {};
    const preview = h('div', { class: 'stay-preview' });
    const stayRows = users.map((u) => {
      const from = h('input', { type: 'date', value: u.from || '' }), until = h('input', { type: 'date', value: u.until || '' });
      stay[u.id] = { from, until };
      from.oninput = until.oninput = renderPreview;
      return h('div', { class: 'stay-row' }, h('b', {}, `${u.emoji} ${u.name}`), h('div', { class: 'stay-dates' }, h('small', {}, 'Arrivée'), from, h('small', {}, 'Départ'), until));
    });
    const nightsOf = () => Object.fromEntries(users.map((u) => [u.id, nightsBetween(stay[u.id].from.value, stay[u.id].until.value)]));
    function renderPreview() {
      const n = nightsOf(), total = Object.values(n).reduce((x, y) => x + y, 0);
      const v = parseFloat(String(amount.value).replace(',', '.')) || 0;
      preview.replaceChildren(...users.map((u) => h('div', { class: 'row' }, h('span', { class: 'grow' }, `${u.name} · ${n[u.id]} nuit${n[u.id] > 1 ? 's' : ''}`), h('b', {}, total ? euros(v * n[u.id] / total) : '–'))),
        h('small', {}, total ? `${total} nuits en tout · ${euros(total ? v / total : 0)} la nuit par personne` : 'Mets les dates de chacun'));
    }
    amount.addEventListener('input', renderPreview);
    const stayWrap = h('div', { hidden: true }, h('label', {}, 'Nuits de chacun (le loyer est partagé au prorata)'), ...stayRows, preview);
    const label = h('input', { placeholder: 'Libellé (facultatif)', value: preset.label || '' });
    const isRent = (c) => c === 'logement';
    const cat = chips(CATS.map((c) => ({ id: c.id, label: `${c.emoji} ${c.label}` })), preset.cat || 'bouffe', { onChange: (c) => {
      stayWrap.hidden = !isRent(c); forWrap.hidden = isRent(c);
      if (isRent(c)) { if (!label.value) label.value = 'Loyer'; renderPreview(); }
    } });
    setTimeout(() => amount.focus(), 100);
    return h('div', {},
      amount, cat,
      h('label', {}, 'Payé par'), payer,
      forWrap, stayWrap,
      label, date,
      h('button', { class: 'btn big', onclick: () => {
        const v = parseFloat(String(amount.value).replace(',', '.'));
        if (!(v > 0)) return toast('Mets un montant, radin');
        const op = { id: uid(), date: date.value, amount: Math.round(v * 100) / 100, cat: cat.value(), payer: payer.value(), label: label.value.trim(), by: store.me, ts: serverNow() };
        if (isRent(op.cat)) {
          const n = nightsOf();
          op.for = users.map((u) => u.id).filter((id) => n[id] > 0);
          if (!op.for.length) return toast('Mets les dates de chacun');
          op.nights = Object.fromEntries(op.for.map((id) => [id, n[id]]));
          op.stays = Object.fromEntries(op.for.map((id) => [id, [stay[id].from.value, stay[id].until.value]]));
        } else {
          op.for = forChips.value();
          if (!op.for.length) return toast('Pour qui ?');
        }
        dispatch('expense.add', op);
        toast('Dépense ajoutée');
        close();
      } }, 'Ajouter'));
  });
}

// Tricount (1.14) : petite pastille sur les lignes venues de Tricount ou déjà envoyées, et l'état de la synchro.
function tcBadge(r) {
  const t = store.tricount;
  if (!t) return null;
  if (r.source === 'tricount') return h('span', { class: 'tc-badge', title: 'Saisie dans Tricount' }, 'Tricount');
  if ((t.linked || []).includes(r.id)) return h('span', { class: 'tc-badge sent', title: 'Envoyée dans Tricount' }, '✓ Tricount');
  return null;
}
function tcLine() {
  const t = store.tricount;
  if (!t) return null;
  const min = t.lastRun ? Math.max(0, Math.round((serverNow() - t.lastRun) / 60000)) : null;
  return h('p', { class: 'muted tc-line' }, t.lastRun
    ? `${t.ok === false ? '⚠️' : '🔄'} Synchro Tricount ${min < 1 ? "à l'instant" : `il y a ${min} min`}${t.ok === false ? ' : à vérifier (admin)' : ''}`
    : '🔄 Synchro Tricount : bientôt');
}

function details(r) {
  const cat = CATS.find((c) => c.id === r.cat);
  sheet(r.label || cat?.label || 'Dépense', (close) => h('div', {},
    h('p', {}, `${euros(r.amount)} · ${cat?.emoji || ''} ${cat?.label || r.cat} · ${dayLabel(r.date)}`),
    r.source === 'tricount' ? h('p', { class: 'muted' }, 'Saisie dans Tricount : modifie-la ou supprime-la là-bas, ou ici (la synchro suit).') : null,
    r.shares
      ? h('div', {}, h('p', {}, `Payé par ${nameOf(r.payer)} :`), ...Object.entries(r.shares).filter(([, v]) => v > 0).map(([id, v]) => h('div', { class: 'row' }, h('span', { class: 'grow' }, nameOf(id)), h('b', {}, euros(v)))))
      : r.nights
      ? h('div', {}, h('p', {}, `Payé par ${nameOf(r.payer)}, au prorata des nuits :`), ...r.for.map((id) => h('div', { class: 'row' }, h('span', { class: 'grow' }, `${nameOf(id)} · ${r.nights[id]} nuit${r.nights[id] > 1 ? 's' : ''}${r.stays?.[id] ? ` (${dayLabel(r.stays[id][0])} → ${dayLabel(r.stays[id][1])})` : ''}`), h('b', {}, euros(shareOf(r, id))))))
      : h('p', {}, `Payé par ${nameOf(r.payer)}, pour ${r.for.map(nameOf).join(', ')} (${euros(r.amount / r.for.length)} chacun)`),
    r.kind === 'expense'
      ? h('button', { class: 'btn danger', onclick: () => { dispatch('expense.del', { id: r.id }); toast('Supprimée'); close(); } }, '🗑️ Supprimer')
      : h('small', {}, "C'est une tournée : modifie-la dans l'onglet Génépi.")));
}

async function exportCSV() {
  const csv = '﻿' + toCSV(store.state, people());
  await shareFile(`genepi-ops-comptes-${parisNow().date}.csv`, new Blob([csv], { type: 'text/csv' }), 'text/csv');
}

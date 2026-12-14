import { h, fill, dayLabel, hhmm, chips } from '../ui.js';
import { store, dispatch, nameOf, serverNow, isNative } from '../api.js';
import { parisNow } from '../../shared/compute.js';
import { Browser } from '@capacitor/browser';

let root;
export function mount(el) { root = el; update(); }

const RISK = ['', '1 · Faible', '2 · Limité', '3 · Marqué', '4 · Fort', '5 · Très fort'];
const open = (url) => (isNative ? Browser.open({ url }) : window.open(url, '_blank'));
const cm = (m) => (m == null ? '?' : Math.round(m * 100) + ' cm');
const deg = (x) => (x == null ? '?' : Math.round(x) + '°');

export function update() {
  if (!root) return;
  const b = store.bulletin;
  const today = parisNow(serverNow()).date;
  const risk = store.state.risk[today];
  const riskChips = chips([1, 2, 3, 4, 5].map((v) => ({ id: v, label: String(v) })), risk?.value, { onChange: (v) => dispatch('risk.set', { date: today, value: v, by: store.me }) });
  if (!b) {
    fill(root, h('div', { class: 'card', style: { textAlign: 'center', padding: '28px 18px' } }, h('div', { class: 'big-emoji' }, '🌨️'), h('b', {}, 'Bulletin pas encore reçu'), h('small', {}, 'Le serveur récupère la météo toutes les 30 min.')));
    return;
  }
  const days = b.days.filter((d) => d.date >= today).slice(0, 3);
  fill(root, 
    h('div', { class: 'card hero' },
      h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('small', {}, 'Sommet ~2 700 m'), h('div', { class: 'big' }, deg(b.now.haut.t)), h('div', {}, b.now.haut.sky), h('small', {}, `vent ${Math.round(b.now.haut.wind)} km/h · neige ${cm(b.now.haut.snowDepth)}`)),
        h('div', { class: 'grow' }, h('small', {}, 'Village 1 550 m'), h('div', { class: 'big' }, deg(b.now.bas.t)), h('div', {}, b.now.bas.sky), h('small', {}, `neige ${cm(b.now.bas.snowDepth)}`))),
      b.iso0Midi != null ? h('small', {}, `Isotherme 0° à midi : ${Math.round(b.iso0Midi)} m`) : null),
    h('div', { class: 'days' }, ...days.map((d) => h('div', { class: 'card day-card' },
      h('b', {}, d.date === today ? "Aujourd'hui" : dayLabel(d.date)),
      h('div', {}, d.sky),
      h('div', {}, `${deg(d.tminHaut)} / ${deg(d.tmaxHaut)} en haut`),
      h('div', {}, `❄️ ${d.snowfallHaut || 0} cm`),
      h('small', {}, `vent ${Math.round(d.wind)} (raf. ${Math.round(d.gusts)}) km/h`)))),
    h('div', { class: 'card' },
      h('h3', {}, "Risque d'avalanche · Haute-Maurienne"),
      h('p', {}, risk ? `Aujourd'hui : ${RISK[risk.value]} (noté par ${nameOf(risk.by)})` : "Pas encore noté aujourd'hui. Lis le bulletin et note-le pour la bande :"),
      riskChips,
      h('button', { class: 'btn', onclick: () => open(b.links.avalanche) }, 'Lire le bulletin avalanche')),
    h('div', { class: 'actions-2' },
      h('button', { class: 'btn big', onclick: () => document.querySelector('.navbar button[data-tab="webcam"]')?.click() }, '📷 Webcam'),
      h('button', { class: 'btn big ghost', onclick: () => document.querySelector('.navbar button[data-tab="pistes"]')?.click() }, '🚡 Pistes')),
    h('small', { class: 'muted' }, `Météo Open-Meteo (modèle), mise à jour à ${hhmm(b.updated)}.`)
  );
}

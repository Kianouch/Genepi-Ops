// Mini helpers DOM.
import { icon } from './icons.js';
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export function toast(msg, ms = 2500) {
  const t = h('div', { class: 'toast' }, msg);
  document.body.append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}

// Feuille modale en bas d'écran. Renvoie une fonction de fermeture.
export function sheet(title, content, { danger = false } = {}) {
  const close = () => { bg.remove(); };
  const bg = h('div', { class: 'sheet-bg', onclick: (e) => { if (e.target === bg) close(); } },
    h('div', { class: 'sheet' + (danger ? ' danger' : '') },
      h('div', { class: 'sheet-head' }, h('h2', {}, title), h('button', { class: 'x', onclick: close, 'aria-label': 'Fermer' }, icon('close', 18))),
      typeof content === 'function' ? content(close) : content));
  document.body.append(bg);
  return close;
}

// Choix parmi des "puces" (un ou plusieurs).
export function chips(options, selected, { multi = false, onChange } = {}) {
  let sel = multi ? new Set(selected) : selected;
  const wrap = h('div', { class: 'chips' });
  const render = () => {
    wrap.replaceChildren(...options.map((o) => h('button', {
      type: 'button',
      class: 'chip' + ((multi ? sel.has(o.id) : sel === o.id) ? ' on' : ''),
      onclick: () => {
        if (multi) { sel.has(o.id) ? sel.delete(o.id) : sel.add(o.id); } else sel = o.id;
        render(); onChange?.(multi ? [...sel] : sel);
      }
    }, o.label)));
  };
  render();
  wrap.value = () => (multi ? [...sel] : sel);
  return wrap;
}

export const euros = (x) => (Math.round(x * 100) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
export const euros0 = (x) => Math.round(x).toLocaleString('fr-FR') + ' €';
export const hhmm = (ts) => new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
export const dayLabel = (date) => new Date(date + 'T12:00:00Z').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
export function ago(ts, now = Date.now()) {
  const m = Math.round((now - ts) / 60000);
  if (m < 1) return "à l'instant";
  if (m < 60) return `il y a ${m} min`;
  const hrs = Math.floor(m / 60);
  return hrs < 24 ? `il y a ${hrs} h ${String(m % 60).padStart(2, '0')}` : `il y a ${Math.floor(hrs / 24)} j`;
}
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Remplace le contenu d'un élément en ignorant null/false.
export const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));

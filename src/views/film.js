// Le film du séjour d'avant : une carte dans Plus et un lecteur plein cadre.
// Deux versions sur le serveur : « voiture » (écran presque carré) et « tel » (tout en hauteur).
import { h, toast } from '../ui.js';
import { req, BASE } from '../api.js';
import { icon } from '../icons.js';
import { log } from '../log.js';

let films = null, asked = 0;
// Téléphone tenu droit : version haute. Écran de voiture, tablette, écran large : version presque carrée.
const best = () => (window.innerHeight / window.innerWidth > 1.45 ? films.tel || films.voiture : films.voiture || films.tel);

async function load(onReady) {
  if (Date.now() - asked < 60e3) return;
  asked = Date.now();
  try { films = await req('/api/film'); onReady(); } catch (e) { log('warn', 'film', e.message); }
}

export function filmCard(onReady) {
  if (!films) { load(onReady); return null; }
  const f = best();
  if (!f) return null; // rien de déposé sur le serveur
  return h('button', { class: 'film-card', onclick: openFilm, style: { backgroundImage: `url("${BASE + f.poster}")` } },
    h('span', { class: 'film-play' }, icon('play', 30)),
    h('span', { class: 'film-text' }, h('b', {}, 'Le film de mars 2026'), h('small', {}, '5 min 50 · avec le son, c\'est mieux')));
}

async function openFilm() {
  try { films = await req('/api/film'); } catch { return toast('Pas de réseau : le film se lit en ligne'); } // liens neufs, valables 12 h
  const f = best();
  if (!f) return;
  const video = h('video', { src: BASE + f.video, poster: BASE + f.poster, controls: true, autoplay: true, playsinline: true });
  const close = () => { video.pause(); video.removeAttribute('src'); video.load(); el.remove(); };
  const el = h('div', { class: 'film' }, video, h('button', { class: 'car-btn film-x', 'aria-label': 'Fermer le film', onclick: close }, icon('close', 28)));
  video.addEventListener('error', () => { if (video.getAttribute('src')) toast('Le film ne se charge pas'); });
  document.body.append(el);
}

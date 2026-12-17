// Onglet Webcam : la caméra Skaping de Punta Bagna (et les autres caméras de Valfréjus),
// photos récupérées par le serveur. Défilement des photos du jour et de la veille pour Punta Bagna.
import { Browser } from '@capacitor/browser';
import { h, fill, chips, dayLabel, toast } from '../ui.js';
import { req, authedUrl, isNative, LS, serverNow } from '../api.js';
import { parisNow } from '../../shared/compute.js';
import { icon } from '../icons.js';
import { log } from '../log.js';

const open = (url) => (isNative ? Browser.open({ url }) : window.open(url, '_blank'));
let panX = 0.5; // position horizontale dans le panorama (0 = gauche, 1 = droite), gardée d'une photo à l'autre
let root, info = null, camId = LS.get('webcam', 'puntabagna'), pos = null, loading = false, lastLoad = 0;
const fmtAlt = (n) => n.toLocaleString('fr-FR') + ' m';
const hh = (t) => t.replace(':', ' h ');

export function mount(el) { root = el; update(); }
export function show() { if (Date.now() - lastLoad > 2 * 60e3) load(); }
setInterval(() => { if (root && !root.hidden && document.visibilityState === 'visible') load(); }, 5 * 60e3);

async function load() {
  if (loading) return;
  loading = true;
  try { info = await req('/api/webcams'); lastLoad = Date.now(); pos = null; }
  catch (e) { log('warn', 'webcams', e.message); }
  finally { loading = false; update(); }
}

export function update() {
  if (!root) return;
  if (!info) {
    fill(root, h('div', { class: 'card webcam-empty' }, h('div', { class: 'big-emoji' }, '📷'), h('b', {}, 'Chargement de la webcam…')));
    if (!loading) load();
    return;
  }
  const cam = info.cams.find((c) => c.id === camId) || info.cams[0];
  if (!cam) { fill(root, h('p', { class: 'muted' }, 'Aucune webcam configurée.')); return; }
  const hist = cam.history ? (info.history || []) : [];
  if (pos === null || pos >= hist.length) pos = hist.length - 1;
  const shot = hist.length ? hist[pos] : (cam.date ? { date: cam.date, time: cam.time } : null);
  const latest = !hist.length || pos === hist.length - 1;

  const img = h('img', { class: 'webcam-img', alt: `Webcam ${cam.name}`, onclick: () => img.src && zoom(img.src, cam, shot) });
  // Panorama (Skaping : image ~5 fois plus large que haute) : pleine hauteur du cadre, on le fait défiler du doigt.
  const scroller = h('div', { class: 'webcam-scroll', onscroll: () => { const m = scroller.scrollWidth - scroller.clientWidth; if (m > 0) panX = scroller.scrollLeft / m; } }, img);
  img.onload = () => {
    const pano = img.naturalWidth / img.naturalHeight > 2;
    frame.classList.toggle('pano', pano);
    frame.classList.add('ready');
    if (pano) requestAnimationFrame(() => { scroller.scrollLeft = panX * (scroller.scrollWidth - scroller.clientWidth); });
  };
  const frame = h('div', { class: 'webcam-frame' }, scroller, h('div', { class: 'webcam-pan' }, '‹ glisse ›'), h('div', { class: 'webcam-badge' }, latest ? h('i', { class: 'live-dot' }) : null, shot ? `${shot.date === parisNow(serverNow()).date ? '' : dayLabel(shot.date) + ' · '}${hh(shot.time)}` : '…'));
  if (shot) {
    const path = latest ? `/api/webcam/${cam.id}.jpg?v=${shot.date}_${shot.time}` : `/api/webcam/${cam.id}.jpg?date=${shot.date}&time=${encodeURIComponent(shot.time)}`;
    authedUrl(path).then((u) => { img.src = u; }, () => frame.classList.add('broken'));
  } else {
    // Pas encore de photo connue : on la demande quand même, le serveur va la chercher à ce moment-là.
    authedUrl(`/api/webcam/${cam.id}.jpg?v=${Date.now()}`).then((u) => { img.src = u; lastLoad = 0; }, () => frame.classList.add('broken'));
  }

  const camChips = chips(info.cams.map((c) => ({ id: c.id, label: c.name })), cam.id, { onChange: (v) => { camId = v; LS.set('webcam', v); pos = null; update(); } });
  const slider = hist.length > 1 ? h('input', { type: 'range', class: 'webcam-range', min: 0, max: hist.length - 1, value: pos,
    oninput: (e) => { pos = Number(e.target.value); update(); } }) : null;

  fill(root,
    h('div', { class: 'webcam-head' },
      h('div', {}, h('div', { class: 'webcam-name' }, cam.name), h('small', {}, `${fmtAlt(cam.alt)} · Valfréjus`)),
      h('button', { class: 'icon-btn', title: 'Actualiser', 'aria-label': 'Actualiser', onclick: () => { toast('Actualisation…'); lastLoad = 0; load(); } }, icon('refresh'))),
    frame,
    slider ? h('div', { class: 'webcam-time' },
      h('button', { class: 'icon-btn', 'aria-label': 'Photo précédente', disabled: pos <= 0, onclick: () => { pos = Math.max(0, pos - 1); update(); } }, icon('chevron', 20)),
      slider,
      h('button', { class: 'icon-btn', 'aria-label': 'Photo suivante', disabled: latest, onclick: () => { pos = Math.min(hist.length - 1, pos + 1); update(); } }, icon('chevron', 20))) : null,
    slider ? h('small', { class: 'webcam-hint' }, latest ? 'Fais glisser pour revoir la journée (et la veille).' : h('a', { href: '#', onclick: (e) => { e.preventDefault(); pos = hist.length - 1; update(); } }, 'Revenir à la dernière photo')) : null,
    cam.error && !shot ? h('p', { class: 'red' }, `Photo indisponible : ${cam.error}`) : null,
    h('h3', {}, 'Caméras'),
    camChips,
    h('button', { class: 'btn ghost', onclick: () => open(cam.page) }, icon('share', 18), 'Voir en direct sur Skaping'),
    h('small', { class: 'muted' }, 'Photos © Skaping / Valfréjus, récupérées par le serveur toutes les 10 min environ.'));
}

// Plein écran (pincer pour zoomer : géré par le navigateur).
function zoom(src, cam, shot) {
  const bg = h('div', { class: 'webcam-zoom', onclick: () => bg.remove() },
    h('img', { src, alt: cam.name }),
    h('div', { class: 'webcam-zoom-cap' }, `${cam.name} · ${shot ? hh(shot.time) : ''}`),
    h('button', { class: 'icon-btn', 'aria-label': 'Fermer' }, icon('close')));
  document.body.append(bg);
  // Panorama (image très large, fréquent chez Skaping) : pleine hauteur et défilement de gauche à droite, centré au départ.
  const im = bg.querySelector('img');
  const fit = () => { if (im.naturalWidth / im.naturalHeight > 2) { bg.classList.add('pano'); bg.scrollLeft = (bg.scrollWidth - bg.clientWidth) / 2; } };
  if (im.complete) fit(); else im.onload = fit;
}

// Mode voiture : écran plein cadre à gros chiffres (route restante, conso, part en électrique).
import { h, fill, sheet, toast, hhmm } from '../ui.js';
import { LS } from '../api.js';
import { icon } from '../icons.js';
import { log } from '../log.js';
import { progress } from '../../shared/trajet.js';
import { avgL100, evShare } from '../../shared/elm.js';
import { obd, onObd, obdAvailable, DEMO, startObd, stopObd, listDevices, chooseDevice, endDemo, resetTrip, diagnose, keepAwake } from '../obd.js';

let el = null, top = null, body = null, watch = null, clock = null, wakeLock = null;
let pos = null, gpsError = false;
const back = () => LS.get('car.back', false);
const num = (n, d = 0) => n.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });

export function openVoiture() {
  if (el) return;
  LS.set('car.open', true); // appli relancée en route : on revient ici tout seul
  // La barre du haut reste en place : seuls les chiffres sont redessinés, sinon un bouton remplacé sous le doigt rate le clic.
  top = { clock: h('b', { class: 'car-clock' }), demo: h('span', { class: 'car-demo' }, 'DÉMO, chiffres faux') };
  body = h('div', { class: 'car-body' });
  el = h('div', { class: 'car' },
    h('div', { class: 'car-top' }, top.clock, top.demo, h('span', { class: 'grow' }),
      h('button', { class: 'car-btn', 'aria-label': 'Réglages du mode voiture', onclick: openCarSettings }, icon('tools', 28)),
      h('button', { class: 'car-btn', 'aria-label': 'Quitter le mode voiture', onclick: closeVoiture }, icon('close', 28))),
    body);
  document.body.append(el);
  onObd(render);
  awake(true);
  pos = null; gpsError = false;
  // Position gardée sur l'appareil : le mode voiture n'envoie rien au radar.
  if ('geolocation' in navigator) {
    watch = navigator.geolocation.watchPosition(
      (p) => { pos = { lat: p.coords.latitude, lon: p.coords.longitude, speed: p.coords.speed }; gpsError = false; render(); },
      (e) => { gpsError = true; log('warn', 'GPS voiture', e.message); render(); },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 60000 });
  } else gpsError = true;
  clock = setInterval(render, 5000);
  document.addEventListener('visibilitychange', onVisible);
  startObd();
  render();
}
// Reprise au démarrage de l'appli si le mode voiture n'a pas été quitté.
export const resumeVoiture = () => { if (LS.get('car.open', false)) openVoiture(); };

function closeVoiture() {
  LS.set('car.open', false);
  stopObd();
  endDemo();
  onObd(() => {});
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null;
  clearInterval(clock);
  document.removeEventListener('visibilitychange', onVisible);
  awake(false);
  el.remove(); el = null;
}
const onVisible = () => { if (document.visibilityState === 'visible') { awake(true); render(); } };
async function awake(on) {
  keepAwake(on);
  if (obdAvailable) return;
  try {
    if (on) wakeLock = await navigator.wakeLock?.request('screen');
    else { wakeLock?.release(); wakeLock = null; }
  } catch { /* refusé par le navigateur : l'écran suit ses réglages */ }
}

// ---------- Affichage ----------
function tile({ label, value, unit, bar, sub, tone = '' }) {
  return h('div', { class: 'car-tile ' + tone },
    h('div', { class: 'car-label' }, label),
    h('div', { class: 'car-num' + (value === null ? ' none' : '') }, value === null ? '–' : value, value === null ? null : h('span', {}, unit)),
    h('div', { class: 'car-bar' + (bar == null ? ' empty' : '') }, h('i', { style: { width: Math.max(0, Math.min(100, bar || 0)) + '%' } })),
    h('div', { class: 'car-sub' }, sub));
}

function obdText() {
  if (!obd.device) return obdAvailable ? 'Choisis ton adaptateur OBD' : 'OBD : appli Android seulement';
  return {
    off: 'OBD arrêté', connecting: 'Connexion à l\'OBD…', waiting: 'OBD relié, contact coupé ?', on: 'OBD connecté',
    lost: 'OBD injoignable, nouvel essai…'
  }[obd.status];
}

function render() {
  if (!el || document.visibilityState !== 'visible') return;
  const { trip, live, source, status } = obd;
  const on = status === 'on';
  const dest = back() ? 'Paris' : 'Valfréjus';
  const p = pos ? progress(pos, { back: back() }) : null;
  const avg = avgL100(trip), ev = evShare(trip);
  const electric = on && live.rpm != null ? live.rpm < 100 : null;
  const speed = live.speed ?? (pos?.speed != null ? pos.speed * 3.6 : null);

  let now = obdText();
  if (on && !source && live.rpm !== undefined) now = 'La voiture ne donne pas sa conso';
  else if (on && live.lph != null && live.speed !== null) now = live.speed > 5 ? `En ce moment ${num((live.lph / live.speed) * 100, 1)}` : `En ce moment ${num(live.lph, 1)} L/h`;

  let evSub = obdText();
  if (electric !== null) evSub = electric ? '⚡ En électrique' : '⛽ Moteur essence';
  else if (on && live.rpm === null) evSub = live.speed === null ? 'Contact coupé ?' : 'Régime moteur non fourni';

  const stat = (label, v) => (v == null ? null : h('div', { class: 'car-stat' }, h('b', {}, v), h('small', {}, label)));
  top.clock.textContent = hhmm(Date.now());
  top.demo.hidden = !obd.device?.demo;
  fill(body,
    h('div', { class: 'car-tiles' },
      tile({
        label: dest, value: p ? num(p.left) : null, unit: 'km', bar: p?.pct,
        sub: p ? [h('b', {}, `Arrivée vers ${hhmm(p.eta)}`), p.next ? h('div', {}, `${p.next.name} dans ${num(p.next.km)} km`) : null] : gpsError ? 'Pas de GPS' : 'Recherche du GPS…'
      }),
      tile({ label: source?.estimated ? 'Conso moyenne (estimée)' : 'Conso moyenne', value: avg === null ? null : num(avg, 1), unit: 'L/100', sub: now }),
      tile({ label: 'En électrique', value: ev === null ? null : num(ev), unit: '%', bar: ev, sub: evSub, tone: electric ? 'ev' : '' })),
    h('div', { class: 'car-stats' },
      stat('km/h', speed === null ? null : num(speed)),
      stat('km du trajet', trip.km >= 0.1 ? num(trip.km) : null),
      stat('litres brûlés', trip.fuelKm >= 0.1 ? num(trip.litres, 1) : null),
      stat('batterie', live.battery == null ? null : num(live.battery) + ' %'),
      stat('réservoir', live.fuel == null ? null : num(live.fuel) + ' %')));
}

// ---------- Réglages (à l'arrêt, ou par le passager) ----------
function openCarSettings() {
  sheet('Mode voiture', (close) => {
    const wrap = h('div');
    const setBack = (v) => { LS.set('car.back', v); draw(); render(); };
    const draw = () => fill(wrap,
      h('label', {}, 'Trajet'),
      h('div', { class: 'seg' },
        h('button', { class: back() ? '' : 'on', onclick: () => setBack(false) }, 'Vers Valfréjus'),
        h('button', { class: back() ? 'on' : '', onclick: () => setBack(true) }, 'Retour à Paris')),
      h('label', {}, 'Adaptateur OBD'),
      h('p', { class: 'muted' }, obd.device ? `${obd.device.name} · ${obdText()}` : 'Aucun choisi',
        obd.status === 'lost' ? h('small', {}, `Un adaptateur n'accepte souvent qu'une appli à la fois : ferme l'autre appli OBD. (${obd.error})`) : null),
      obdAvailable
        ? h('button', { class: 'btn', onclick: () => { close(); pickDevice(); } }, 'Choisir l\'adaptateur')
        : h('p', { class: 'muted' }, 'La lecture OBD demande l\'appli Android (Bluetooth).'),
      h('button', { class: 'btn ghost', onclick: () => { close(); if (obd.device?.demo) { stopObd(); endDemo(); startObd(); } else chooseDevice(DEMO); } },
        obd.device?.demo ? 'Arrêter la démo' : 'Voir une démo (chiffres inventés)'),
      h('button', { class: 'btn ghost', onclick: () => { resetTrip(); toast('Compteurs du trajet à zéro'); close(); } }, 'Remettre le trajet à zéro'),
      obd.status === 'on' && !obd.device.demo ? h('button', { class: 'btn ghost', onclick: async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        try {
          const n = await diagnose((i, total) => { b.textContent = `Relevé ${i}/${total}…`; });
          b.textContent = `${n} mesures notées dans les logs`;
          toast('Relevé fait. Envoie-le avec Plus › Réglages › Envoyer les logs', 5000);
        } catch (err) { b.disabled = false; b.textContent = 'Relevé raté, réessayer'; log('warn', 'relevé OBD', err.message); }
      } }, 'Relever tout ce que dit la voiture') : null);
    draw();
    return wrap;
  });
}

function pickDevice() {
  sheet('Adaptateur OBD', (close) => {
    const wrap = h('div');
    const search = async () => {
      fill(wrap, h('p', { class: 'muted' }, 'Recherche en cours (6 s)…'));
      try {
        const list = await listDevices();
        fill(wrap,
          list.length ? h('div', { class: 'list' }, ...list.map((d) => h('div', { class: 'item', onclick: () => { close(); chooseDevice(d); render(); } },
            h('div', { class: 'grow' }, h('b', {}, d.name), h('small', {}, d.paired ? 'Déjà associé' : 'Bluetooth LE, à portée'))))) : h('p', {}, 'Rien trouvé.'),
          h('small', { style: { margin: '10px 0' } }, 'Absent de la liste ? Mets le contact, puis associe l\'adaptateur dans les réglages Bluetooth d\'Android (code 1234 ou 0000).'),
          h('button', { class: 'btn ghost', onclick: search }, 'Chercher encore'));
      } catch (e) {
        log('warn', 'recherche OBD', e.message);
        fill(wrap, h('p', {}, e.message), h('button', { class: 'btn', onclick: search }, 'Réessayer'));
      }
    };
    search();
    return wrap;
  });
}

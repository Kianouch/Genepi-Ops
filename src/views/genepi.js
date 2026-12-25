import { h, fill, sheet, chips, euros, euros0, uid, toast, dayLabel, hhmm } from '../ui.js';
import { store, dispatch, nameOf, serverNow, uploadPhoto, photoUrl, people } from '../api.js';
import { genepiStats, presentOn, parisNow } from '../../shared/compute.js';
import { shareFile, notify, currentPosition } from '../native.js';
import { distM } from '../../shared/compute.js';
import { achievementsOf } from '../../shared/achievements.js';
import { lotoCard } from './loto.js';
import { log } from '../log.js';
import { icon } from '../icons.js';

export const KINDS = [
  { id: 'genepi', emoji: '🥃', label: 'Génépi' },
  { id: 'fat', emoji: '🍺', label: 'Fart' },
  { id: 'biere', emoji: '🍻', label: 'Bière' }
];
export const VENUES = ['Fart', 'Celtic'];
const VENUE_RADIUS = 80; // m

// Bar le plus proche parmi ceux calibrés, s'il est à moins de 80 m et sans ambiguïté.
export function detectVenue(p) {
  if (!p) return { venue: null, why: 'position inconnue' };
  const cands = VENUES.map((v) => ({ v, c: store.state.venues?.[v] })).filter((x) => x.c)
    .map((x) => ({ v: x.v, d: distM(p, x.c) })).sort((a, b) => a.d - b.d);
  if (!cands.length) return { venue: null, why: 'bars pas encore calibrés (Plus > Réglages)' };
  const near = cands.filter((x) => x.d <= VENUE_RADIUS + (p.acc || 0) / 2);
  if (!near.length) return { venue: null, why: `aucun bar à moins de ${VENUE_RADIUS} m` };
  if (near.length > 1 && near[1].d - near[0].d < 30) return { venue: null, why: 'entre les deux bars, choisis' };
  return { venue: near[0].v, why: `détecté (${Math.round(near[0].d)} m)` };
}
const kindOf = (t) => {
  const k = KINDS.find((x) => x.id === (t.kind || 'genepi')) || KINDS[0];
  return t.kind === 'biere' && t.venue ? { ...k, label: `Bière au ${t.venue}` } : k;
};

let root;
export function mount(el) { root = el; update(); }

const BADGES = [
  { id: 'mecene', emoji: '👑', label: 'Mécène', desc: 'a le plus raqué' },
  { id: 'pique', emoji: '🦜', label: 'Pique-assiette', desc: 'boit plus qu\'il ne paie' },
  { id: 'foie', emoji: '🫀', label: "Foie d'acier", desc: 'le plus de shots' }
];

export function update() {
  if (!root) return;
  const { stats, badges, late } = genepiStats(store.state, people());
  const tournees = [...store.state.tournees].sort((a, b) => b.ts - a.ts);
  fill(root, 
    h('button', { class: 'btn huge', onclick: startSheet }, '🥃 Tournée !'),
    h('div', { class: 'badges' }, ...BADGES.map((b) => h('div', { class: 'badge' },
      h('div', { class: 'big-emoji' }, b.emoji), h('b', {}, b.label),
      h('div', {}, badges[b.id].length ? badges[b.id].map(nameOf).join(', ') : '—'), h('small', {}, b.desc)))),
    lotoCard(),
    h('div', { class: 'card' },
      h('h3', {}, 'Le compteur'),
      h('table', { class: 'tbl' },
        h('tr', {}, h('th', {}, ''), h('th', {}, 'Tournées'), h('th', {}, 'Raqué'), h('th', {}, 'Shots bus')),
        ...people().map((u) => h('tr', {}, h('td', {}, `${u.emoji} ${u.name}`), h('td', {}, stats[u.id].tournees), h('td', {}, euros0(stats[u.id].euros)), h('td', {}, stats[u.id].shots)))),
      late.length ? h('p', { class: 'red' }, `⏰ En retard sur les tournées : ${late.map(nameOf).join(', ')}`) : null),
    achievementsCard(),
    h('h3', {}, 'Les tournées'),
    tournees.length ? null : h('p', { class: 'muted' }, 'Aucune tournée. Inadmissible.'),
    tournees.length ? h('div', { class: 'list' }, ...tournees.map((t) => h('div', { class: 'item', onclick: () => details(t) },
      h('div', { class: 'thumbs' }, ...(t.for || []).map((u) => t.photos?.[u] ? authImg(t.photos[u]) : h('span', { class: 'nophoto' }, '🥃'))),
      h('div', { class: 'grow' }, h('b', {}, `${kindOf(t).emoji} Tournée n°${t.num} · ${kindOf(t).label}`), h('small', {}, `${dayLabel(t.date)} ${hhmm(t.at || t.ts)} · ${t.payer ? 'payée par ' + nameOf(t.payer) : 'payeur ?'}${t.price ? ' · ' + euros(t.price) : ''}`))))) : null
  );
}

function startSheet() {
  const users = people();
  const today = parisNow(serverNow()).date;
  const present = presentOn(users, today);
  sheet('Lancer une tournée', (close) => {
    let venue = null;
    const venueInfo = h('small', {}, '');
    const venueWrap = h('div', { hidden: true }, h('label', {}, 'Où'), venueInfo);
    const detect = async () => {
      venueInfo.textContent = '📡 Je cherche où vous êtes…';
      const r = detectVenue(await currentPosition());
      if (r.venue) {
        venue = chips(VENUES.map((v) => ({ id: v, label: `📍 ${v}` })), r.venue);
        venueInfo.textContent = `📍 ${r.venue} · ${r.why}`;
      } else {
        venue = chips(VENUES.map((v) => ({ id: v, label: `📍 ${v}` })), null);
        venueInfo.textContent = `🤷 ${r.why} : choisis le bar`;
      }
      venueWrap.replaceChildren(h('label', {}, 'Où'), venueInfo, venue);
    };
    const kind = chips(KINDS.map((k) => ({ id: k.id, label: `${k.emoji} ${k.label}` })), 'genepi', { onChange: (v) => { venueWrap.hidden = v !== 'biere'; if (v === 'biere') detect(); } });
    const payer = chips(users.map((u) => ({ id: u.id, label: u.name })), users.some((u) => u.id === store.me) ? store.me : users[0]?.id);
    const who = chips(users.map((u) => ({ id: u.id, label: u.name })), present.length ? present : users.map((u) => u.id), { multi: true });
    const cam = chips([{ id: 'user', label: '🤳 Selfie' }, { id: 'environment', label: '📷 Dos' }], 'user');
    const price = h('input', { type: 'number', inputmode: 'decimal', step: '0.5', placeholder: 'Prix total (facultatif)' });
    return h('div', {},
      h('label', {}, 'Quoi'), kind, venueWrap,
      h('label', {}, 'Qui paie'), payer,
      h('label', {}, 'Qui boit'), who,
      h('label', {}, 'Caméra'), cam,
      price,
      h('button', { class: 'btn huge', onclick: () => {
        const list = who.value();
        if (!list.length) return toast('Personne ne boit ? Sérieux ?');
        const now = serverNow();
        dispatch('tournee.start', {
          id: uid(), by: store.me, kind: kind.value(), venue: kind.value() === 'biere' ? venue?.value() || undefined : undefined, payer: payer.value(), for: list, cam: cam.value(),
          shots: Object.fromEntries(list.map((u) => [u, 1])),
          price: parseFloat(String(price.value).replace(',', '.')) || 0,
          at: now + 7000, ts: now, date: parisNow(now).date
        });
        close();
      } }, '🚀 Go, compte à rebours'));
  });
}

// ---------- Compte à rebours + photo synchronisée ----------
const handled = new Set(JSON.parse(localStorage.getItem('genepi.handledTournees') || '[]'));
export function watchTournees() {
  const now = serverNow();
  for (const t of store.state.tournees) {
    if (handled.has(t.id)) continue;
    handled.add(t.id);
    localStorage.setItem('genepi.handledTournees', JSON.stringify([...handled].slice(-200)));
    if (t.at > now - 1500 && (t.for || []).includes(store.me)) runCountdown(t);
  }
}

async function runCountdown(t) {
  if (document.visibilityState !== 'visible') notify(`${kindOf(t).emoji} Tournée !`, `${nameOf(t.by)} lance une tournée ${kindOf(t).label}, ouvre vite l'appli`);
  const video = h('video', { autoplay: true, playsinline: true, muted: true });
  const num = h('div', { class: 'count' }, '');
  const k = kindOf(t);
  const overlay = h('div', { class: 'countdown' }, video, num, h('div', { class: 'caption' }, `${k.emoji} Tournée n°${t.num} (${k.label}) · payée par ${nameOf(t.payer)}`));
  document.body.append(overlay);
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: t.cam || 'user', width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false });
    video.srcObject = stream;
  } catch (e) {
    log('warn', 'caméra', e.message);
    overlay.append(h('div', { class: 'caption' }, 'Pas de caméra : trinque quand même'));
  }
  const tick = () => {
    const left = t.at - serverNow();
    if (left > 0) {
      num.textContent = Math.ceil(left / 1000);
      setTimeout(tick, Math.min(100, left));
      return;
    }
    num.textContent = k.emoji;
    overlay.classList.add('flash');
    if (navigator.vibrate) navigator.vibrate(300);
    capture();
  };
  const capture = async () => {
    let blob = null;
    if (stream && video.videoWidth) {
      const c = document.createElement('canvas');
      const s = Math.min(video.videoWidth, video.videoHeight);
      c.width = c.height = Math.min(s, 1080);
      const ctx = c.getContext('2d');
      if ((t.cam || 'user') === 'user') { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
      ctx.drawImage(video, (video.videoWidth - s) / 2, (video.videoHeight - s) / 2, s, s, 0, 0, c.width, c.height);
      blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    }
    stream?.getTracks().forEach((tr) => tr.stop());
    setTimeout(() => overlay.remove(), 1200);
    if (blob) {
      try { await uploadPhoto(t.id, blob); } catch (e) { toast('Photo gardée sur le téléphone, elle partira dès que le réseau revient'); log('warn', 'upload photo', e); }
    }
  };
  tick();
}

function authImg(file) {
  const img = h('img', { alt: '' });
  photoUrl(file).then((u) => { img.src = u; }, () => { img.replaceWith(h('span', { class: 'nophoto' }, '📷')); });
  return img;
}

// ---------- Triptyque ----------
function loadImg(src) {
  return new Promise((res) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
}
async function triptych(t) {
  const who = t.for || [];
  const S = 600, band = 110;
  const c = document.createElement('canvas');
  c.width = S * who.length; c.height = S + band;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#10241a'; ctx.fillRect(0, 0, c.width, c.height);
  const imgs = await Promise.all(who.map((u) => (t.photos?.[u] ? photoUrl(t.photos[u]).then(loadImg, () => null) : null)));
  imgs.forEach((img, i) => {
    if (img) ctx.drawImage(img, i * S, 0, S, S);
    else { ctx.fillStyle = '#244'; ctx.fillRect(i * S, 0, S, S); ctx.font = '160px serif'; ctx.textAlign = 'center'; ctx.fillText('🥃', i * S + S / 2, S / 2 + 50); }
    ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(i * S, S - 56, S, 56);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(nameOf(who[i]), i * S + S / 2, S - 16);
  });
  ctx.fillStyle = '#c8e6c9'; ctx.font = 'bold 44px sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(`${kindOf(t).emoji} Tournée n°${t.num} · ${kindOf(t).label}`, 24, S + 64);
  ctx.textAlign = 'right'; ctx.font = '32px sans-serif'; ctx.fillStyle = '#fff';
  const when = new Date(t.at || t.ts).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Paris' });
  ctx.fillText(`${when} · payée par ${nameOf(t.payer)}`, c.width - 24, S + 64);
  return c;
}

function details(t) {
  sheet(`Tournée n°${t.num}`, (close) => {
    const holder = h('div', { class: 'trip' }, 'Je colle les photos…');
    let canvas = null;
    triptych(t).then((c) => { canvas = c; holder.replaceChildren(c); });
    const payer = chips(people().map((u) => ({ id: u.id, label: u.name })), t.payer, { onChange: (v) => dispatch('tournee.update', { id: t.id, payer: v }) });
    const price = h('input', { type: 'number', inputmode: 'decimal', step: '0.5', value: t.price || '', placeholder: 'Prix total' });
    price.addEventListener('change', () => dispatch('tournee.update', { id: t.id, price: parseFloat(String(price.value).replace(',', '.')) || 0 }));
    const shots = { ...(t.shots || {}) };
    const shotRow = (u) => {
      const n = h('b', {}, shots[u] || 0);
      const set = (d) => { shots[u] = Math.max(0, (shots[u] || 0) + d); n.textContent = shots[u]; dispatch('tournee.update', { id: t.id, shots: { ...shots } }); };
      return h('div', { class: 'item' }, h('span', { class: 'grow' }, nameOf(u)), h('button', { class: 'btn small', onclick: () => set(-1) }, '−'), n, h('button', { class: 'btn small', onclick: () => set(1) }, '+'));
    };
    return h('div', {},
      holder,
      h('button', { class: 'btn', onclick: async () => {
        if (!canvas) return;
        try {
          const blob = await new Promise((r, j) => { try { canvas.toBlob(r, 'image/jpeg', 0.9); } catch (e) { j(e); } });
          await shareFile(`tournee-${t.num}.jpg`, blob, 'image/jpeg');
        } catch (e) { log('error', 'partage triptyque', e); toast('Partage impossible'); }
      } }, '📤 Partager le triptyque'),
      h('label', {}, 'Payée par'), payer,
      price,
      h('label', {}, 'Shots'),
      ...people().map((u) => shotRow(u.id)),
      h('button', { class: 'btn danger', onclick: () => { dispatch('tournee.del', { id: t.id }); close(); } }, '🗑️ Supprimer la tournée'));
  });
}

// ---------- Achievements : cachés tant que personne ne les a débloqués ----------
let achOpen = false;
function achievementsCard() {
  if (!people().some((u) => u.id === store.me)) return null; // la voiture ou l'appart n'ont pas d'achievements
  const rename = store.settings.achievementNames || {};
  const per = Object.fromEntries(people().map((u) => [u.id, achievementsOf(store.state, people(), u.id, store.settings.customAchievements).map((a) => ({ ...a, name: rename[a.id] || a.name }))]));
  const all = per[store.me] || [];
  const mineDone = all.filter((a) => a.done).length;
  const rows = all.map((a) => ({ a, who: people().filter((u) => per[u.id].find((x) => x.id === a.id)?.done) }));
  const known = rows.filter((r) => r.who.length).sort((x, y) => y.who.some((u) => u.id === store.me) - x.who.some((u) => u.id === store.me));
  const hidden = rows.length - known.length;
  const shown = achOpen ? known : known.slice(0, 5);
  return h('div', { class: 'card ach-list' },
    h('h3', {}, `Achievements · ${mineDone}/${all.length} pour toi`),
    known.length ? null : h('p', { class: 'muted' }, 'Rien de débloqué pour l\'instant. Il y en a ' + all.length + ' à trouver. Aucun indice. Buvez.'),
    ...shown.map(({ a, who }) => h('div', { class: 'item ' + (who.some((u) => u.id === store.me) ? 'done' : 'locked') },
      h('span', { class: 'emoji' }, a.emoji),
      h('div', { class: 'grow' }, h('b', {}, a.name), h('small', {}, a.desc)),
      h('span', { class: 'ach-who', title: who.map((u) => u.name).join(', ') }, who.map((u) => u.emoji).join('')))),
    known.length > 5 ? h('button', { class: 'btn small ghost', onclick: () => { achOpen = !achOpen; update(); } }, achOpen ? 'Réduire' : `Voir les ${known.length} débloqués`) : null,
    hidden ? h('div', { class: 'ach-hidden' }, ...Array.from({ length: hidden }, () => h('span', {}, '❓'))) : null,
    hidden ? h('small', { class: 'muted' }, `${hidden} encore secrets`) : null);
}

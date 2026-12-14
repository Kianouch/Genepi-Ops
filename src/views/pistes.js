// Onglet Pistes : d'abord le compte à rebours avant la dernière montée (vert / orange / rouge, pour savoir s'il faut foncer),
// puis l'état des remontées et des pistes de Valfréjus (Lumiplan, récupéré par le serveur).
import { Browser } from '@capacitor/browser';
import { h, fill, hhmm } from '../ui.js';
import { req, isNative, serverNow, LS } from '../api.js';
import { parisNow } from '../../shared/compute.js';
import { icon } from '../icons.js';
import { log } from '../log.js';

const open = (url) => (isNative ? Browser.open({ url }) : window.open(url, '_blank'));
// Seuils de couleur (minutes restantes) : vert au-delà d'1 h, orange jusqu'à 20 min, rouge en dessous.
export const ORANGE_MIN = 60, RED_MIN = 20;
let root, heroEl = null, info = null, loading = false, lastLoad = 0, timer = null, showTrails = LS.get('pistes.trails', false);

export function mount(el) { root = el; update(); }
export function show() { if (Date.now() - lastLoad > 3 * 60e3) load(); tick(); }
setInterval(() => { if (root && !root.hidden && document.visibilityState === 'visible') load(); }, 5 * 60e3);

async function load() {
  if (loading) return;
  loading = true;
  try { info = await req('/api/pistes'); lastLoad = Date.now(); }
  catch (e) { log('warn', 'pistes', e.message); }
  finally { loading = false; update(); }
}

const toMin = (t) => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
const hh = (t) => t.replace(/^0/, '').replace(':', ' h ').replace(/ h 00$/, ' h');

// Échéances du jour, dans l'ordre : dernière montée télécabine, fermeture des remontées, dernière descente télécabine.
export function deadlines(sched) {
  if (!sched) return [];
  return [
    { id: 'up', at: sched.gondolaUp, label: 'Dernière montée de la télécabine', short: 'Dernière montée', hint: 'Après, plus moyen de remonter depuis le village' },
    { id: 'close', at: sched.close, label: 'Fermeture des remontées', short: 'Fermeture remontées', hint: 'Tous les télésièges et téléskis s\'arrêtent' },
    { id: 'down', at: sched.gondolaDown, label: 'Dernière descente en télécabine', short: 'Dernière descente', hint: 'Sinon, retour à skis jusqu\'au village' }
  ].filter((d) => d.at).sort((a, b) => toMin(a.at) - toMin(b.at));
}

// Où en est-on ? { phase: before|on|after|off, target, secs, level: green|orange|red|grey }
export function countdown(sched, now) {
  const p = parisNow(now);
  const nowS = p.hour * 3600 + p.minute * 60 + Math.floor(now / 1000) % 60;
  if (!sched) return { phase: 'off', level: 'grey' };
  if (nowS < toMin(sched.open) * 60) return { phase: 'before', level: 'grey', secs: toMin(sched.open) * 60 - nowS };
  const list = deadlines(sched);
  const target = list.find((d) => toMin(d.at) * 60 > nowS);
  if (!target) return { phase: 'after', level: 'grey' };
  const secs = toMin(target.at) * 60 - nowS;
  const level = target.id !== list[0].id ? 'red' : secs > ORANGE_MIN * 60 ? 'green' : secs > RED_MIN * 60 ? 'orange' : 'red';
  return { phase: 'on', target, secs, level };
}
const fmtLeft = (s) => {
  const hrs = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (hrs) return `${hrs} h ${String(m).padStart(2, '0')}`;
  return `${m}:${String(sec).padStart(2, '0')}`;
};
const MOOD = { green: 'Large, profite', orange: 'Rapproche-toi de la télécabine', red: 'Fonce !' };

function hero() {
  const sched = info?.schedule;
  const c = countdown(sched, serverNow());
  const el = h('div', { class: `card lift-cd ${c.level}` });
  if (c.phase === 'off') {
    const next = info?.season?.next;
    el.append(h('small', {}, 'Remontées'), h('div', { class: 'cd-big' }, 'Hors saison'), h('div', {}, next ? `Ouverture le ${new Date(next + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` : 'Station fermée'));
    return el;
  }
  if (c.phase === 'before') {
    el.append(h('small', {}, 'Les remontées ouvrent à ' + hh(sched.open)), h('div', { class: 'cd-big' }, fmtLeft(c.secs)), h('div', {}, `Dernière montée télécabine à ${hh(sched.gondolaUp)}`));
    return el;
  }
  if (c.phase === 'after') {
    el.append(h('small', {}, 'Remontées'), h('div', { class: 'cd-big' }, 'Fermé'), h('div', {}, `Demain : ${hh(sched.open)} – ${hh(sched.close)}, dernière montée ${hh(sched.gondolaUp)}`), h('small', {}, 'L\'heure du génépi a sonné 🥃'));
    return el;
  }
  el.append(
    h('small', {}, `${c.target.label} · ${hh(c.target.at)}`),
    h('div', { class: 'cd-big' }, fmtLeft(c.secs)),
    h('b', { class: 'cd-mood' }, c.target.id === 'up' ? MOOD[c.level] : c.target.id === 'close' ? 'Plus de montée depuis le village' : 'Dernière chance pour descendre en cabine'),
    h('small', {}, c.target.hint),
    h('div', { class: 'cd-steps' }, ...deadlines(sched).map((d) => h('div', { class: 'cd-step' + (d.id === c.target.id ? ' on' : toMin(d.at) * 60 <= (c.secs ? toMin(c.target.at) * 60 - c.secs : 0) ? ' done' : '') }, h('b', {}, hh(d.at)), h('small', {}, d.short)))));
  return el;
}

const ST = { open: ['Ouvert', 'ok'], closed: ['Fermé', 'ko'], soon: ['Prévu', 'soon'], season: ['Hors saison', 'ko'], unknown: ['?', 'unk'] };
const KIND = { gondola: '🚡', chair: '🚠', drag: '⛷️', other: '🎿' };
const LEVEL = { green: 'Verte', blue: 'Bleue', red: 'Rouge', black: 'Noire' };
const pill = (s) => h('span', { class: 'st-pill ' + (ST[s] || ST.unknown)[1] }, (ST[s] || ST.unknown)[0]);

function listCard(title, items, row) {
  const open = items.filter((x) => x.status === 'open').length;
  return [h('h3', { class: 'row' }, h('span', { class: 'grow' }, title), h('span', {}, `${open} / ${items.length} ouvert${open > 1 ? 's' : ''}`)),
    h('div', { class: 'list pistes-list' }, ...items.map(row))];
}

export function update() {
  if (!root) return;
  clearTimeout(timer);
  if (!info) {
    fill(root, h('div', { class: 'card', style: { textAlign: 'center', padding: '28px 18px' } }, h('div', { class: 'big-emoji' }, '⛷️'), h('b', {}, 'Chargement des pistes…')));
    if (!loading) load();
    return;
  }
  const lifts = info.lifts || [], trails = info.trails || [];
  const order = { open: 0, soon: 1, unknown: 2, closed: 3, season: 4 };
  const byStatus = (a, b) => (order[a.status] ?? 2) - (order[b.status] ?? 2);
  const liftRow = (l) => h('div', { class: 'item' }, h('span', { class: 'pi-ic' }, KIND[l.kind] || KIND.other),
    h('div', { class: 'grow' }, h('b', {}, l.name), h('small', {}, [l.hours ? `${hh(l.hours.open)} – ${hh(l.hours.close)}` : null, l.waiting ? `attente ${l.waiting} min` : null, l.message].filter(Boolean).join(' · '))), pill(l.status));
  const trailRow = (t) => h('div', { class: 'item' }, h('i', { class: 'lvl ' + (t.level || 'none'), title: LEVEL[t.level] || '' }),
    h('div', { class: 'grow' }, h('b', {}, t.name), t.message ? h('small', {}, t.message) : null), pill(t.status));
  const noData = !lifts.length && !trails.length;
  heroEl = hero();
  fill(root,
    heroEl,
    noData ? h('div', { class: 'card' }, h('b', {}, 'État des pistes indisponible'), h('small', { class: 'muted' }, info.error ? 'Le site de la station ne répond pas, réessaie plus tard ou regarde le plan en direct.' : 'Pas encore récupéré par le serveur.')) : null,
    lifts.length ? listCard('Remontées', [...lifts].sort(byStatus), liftRow) : null,
    trails.length ? h('button', { class: 'btn ghost block', onclick: () => { showTrails = !showTrails; LS.set('pistes.trails', showTrails); update(); } }, showTrails ? 'Masquer les pistes' : `Voir les ${trails.length} pistes`) : null,
    trails.length && showTrails ? listCard('Pistes', [...trails].sort(byStatus), trailRow) : null,
    h('button', { class: 'btn block', onclick: () => open(info.liveUrl) }, icon('mountain', 18), ' Plan des pistes en direct'),
    h('small', { class: 'muted center' }, [info.updated ? `État Lumiplan de ${hhmm(info.updated)}` : null, 'horaires officiels de la station'].filter(Boolean).join(' · ')));
  tick();
}
// Seul le compte à rebours est redessiné : chaque seconde sous l'heure restante, sinon toutes les 15 s.
function tick() {
  clearTimeout(timer);
  if (!root || root.hidden || !info || document.visibilityState === 'hidden') return;
  const fresh = hero();
  heroEl.replaceWith(fresh);
  heroEl = fresh;
  const c = countdown(info.schedule, serverNow());
  timer = setTimeout(tick, c.phase === 'on' && c.secs < 3600 ? 1000 : 15000);
}

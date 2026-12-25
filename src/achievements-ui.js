// Déblocage d'achievements : mini animation + notif, pour soi comme pour les potes.
import { h } from './ui.js';
import { store, nameOf, LS, people } from './api.js';
import { unlockedMap, allAchievements } from '../shared/achievements.js';
import { notify } from './native.js';

let known = LS.get('ach', null); // { user: [ids] }
const queue = [];
let playing = false;

export function watchAchievements() {
  if (!people().length) return;
  const now = unlockedMap(store.state, people(), store.settings?.customAchievements);
  if (!known) { // premier lancement : on mémorise sans fêter l'historique
    known = Object.fromEntries(Object.entries(now).map(([u, s]) => [u, [...s]]));
    LS.set('ach', known);
    return;
  }
  let changed = false;
  for (const [u, set] of Object.entries(now)) {
    const before = new Set(known[u] || []);
    for (const id of set) {
      if (before.has(id)) continue;
      const a0 = allAchievements(store.settings?.customAchievements).find((x) => x.id === id);
      if (!a0) continue;
      const a = { ...a0, name: store.settings.achievementNames?.[id] || a0.name };
      queue.push({ u, a });
      const who = u === store.me ? 'Tu débloques' : `${nameOf(u)} débloque`;
      notify(`${a.emoji} ${a.name} !`, `${who} « ${a.name} » : ${a.desc.toLowerCase()}`);
    }
    if (set.size !== before.size || [...set].some((x) => !before.has(x))) { known[u] = [...set]; changed = true; }
  }
  if (changed) LS.set('ach', known);
  play();
}

const CONFETTI = ['🥃', '🍻', '🍺', '🎉', '✨', '🎊', '🥳'];
function play() {
  if (playing || !queue.length || document.visibilityState !== 'visible') return;
  playing = true;
  const { u, a } = queue.shift();
  const bits = Array.from({ length: 18 }, (_, i) => h('span', {
    class: 'confetti',
    style: { left: `${Math.random() * 100}%`, animationDelay: `${Math.random() * 0.6}s`, animationDuration: `${1.6 + Math.random()}s`, fontSize: `${18 + Math.random() * 18}px` }
  }, CONFETTI[i % CONFETTI.length]));
  const el = h('div', { class: 'ach-pop', onclick: () => end() },
    ...bits,
    h('div', { class: 'ach-card' },
      h('div', { class: 'ach-emoji' }, a.emoji),
      h('small', {}, u === store.me ? 'Achievement débloqué !' : `${nameOf(u)} débloque`),
      h('b', {}, a.name),
      h('div', { class: 'muted' }, a.desc)));
  document.body.append(el);
  if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
  const t = setTimeout(end, queue.length ? 1800 : 3200); // plus vite quand ça s'enchaîne
  function end() { clearTimeout(t); el.classList.add('out'); setTimeout(() => { el.remove(); playing = false; play(); }, 350); }
}
document.addEventListener('visibilitychange', play);

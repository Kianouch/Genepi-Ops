// Tchat de la bande : messages rapides en un appui (gants !) + texte libre. Op msg.add, comme la montre.
import { h, sheet, fill, hhmm, dayLabel, uid } from '../ui.js';
import { store, dispatch, subscribe, nameOf, userOf, serverNow, LS } from '../api.js';
import { icon } from '../icons.js';

export const QUICK = [
  '🚡 Au télésiège', '⬇️ On se retrouve en bas', '⏳ Attendez-moi !', '🥃 Pause génépi', '🍺 Pause bière',
  '🍽️ On mange ?', '🏃 J\'arrive', '🚽 Aller-retour appart, partez sans moi', '🏠 Je rentre à l\'appart', '👍 OK', '🤕 Gamelle, mais ça va'
];

let openNow = false;
export const tchatOpen = () => openNow;
// Prévient le service de notifs Android : pas de notif pour un message affiché à l'écran.
let tchatHook = null;
export const onTchat = (fn) => { tchatHook = fn; };
const tell = () => tchatHook?.(openNow && document.visibilityState === 'visible');
document.addEventListener('visibilitychange', tell);
const msgs = () => store.state?.msgs || [];
const lastTs = () => msgs().reduce((m, x) => Math.max(m, x.ts || 0), 0);
export function unread() {
  const seen = LS.get('tchatSeen', 0);
  return msgs().filter((m) => m.ts > seen && m.by !== store.me).length;
}
function markRead() { LS.set('tchatSeen', Math.max(lastTs(), LS.get('tchatSeen', 0))); }

function send(text) {
  text = String(text || '').trim().slice(0, 300);
  if (!text) return;
  dispatch('msg.add', { id: 'm-' + uid(), by: store.me, text, ts: serverNow() });
}

export function openTchat() {
  openNow = true; tell();
  const list = h('div', { class: 'tchat-list' });
  const input = h('input', { type: 'text', maxlength: 300, placeholder: 'Message…', enterkeyhint: 'send', onkeydown: (e) => { if (e.key === 'Enter') submit(); } });
  const submit = () => { send(input.value); input.value = ''; };
  let key = '';
  const draw = () => {
    const k = msgs().length + ':' + (msgs().at(-1)?.id || '');
    if (k === key) return; // positions, etc. : rien à redessiner
    key = k;
    let day = '';
    const items = [];
    for (const m of msgs().slice(-80)) {
      const d = new Date(m.ts).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
      if (d !== day) { day = d; items.push(h('div', { class: 'day' }, dayLabel(d))); }
      const mine = m.by === store.me;
      items.push(h('div', { class: 'tchat-msg' + (mine ? ' mine' : '') },
        mine ? null : h('small', {}, `${userOf(m.by)?.emoji || ''} ${nameOf(m.by)}`),
        h('div', {}, m.text), h('time', {}, hhmm(m.ts))));
    }
    fill(list, items.length ? items : h('p', { class: 'muted' }, 'Rien encore. Un appui sur un message rapide et les autres sont prévenus.'));
    list.scrollTop = list.scrollHeight;
    markRead();
  };
  const unsub = subscribe(draw);
  const close = sheet('Tchat de la bande', h('div', { class: 'tchat' },
    list,
    h('div', { class: 'tchat-quick' }, ...QUICK.map((q) => h('button', { type: 'button', class: 'chip', onclick: () => send(q) }, q))),
    h('div', { class: 'tchat-input' }, input, h('button', { class: 'btn small', 'aria-label': 'Envoyer', onclick: submit }, icon('send', 18)))));
  draw();
  // Fermeture (croix, fond ou autre) : on se désabonne quand la feuille sort du DOM.
  const bg = list.closest('.sheet-bg');
  const obs = new MutationObserver(() => { if (!bg.isConnected) { openNow = false; tell(); unsub(); obs.disconnect(); markRead(); } });
  obs.observe(document.body, { childList: true });
  return close;
}

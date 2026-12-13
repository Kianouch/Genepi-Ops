// Thème jour / nuit : suit le réglage du téléphone (Android, iOS) par défaut, ou choisi à la main.
// Le mode « plein soleil » (gros contrastes, gros boutons pour les gants) se combine avec le thème jour.
const KEY = 'genepi.theme';
const media = window.matchMedia?.('(prefers-color-scheme: dark)');

export const THEMES = [
  { id: 'system', label: 'Comme le téléphone', icon: 'auto' },
  { id: 'light', label: 'Jour', icon: 'sun' },
  { id: 'dark', label: 'Nuit', icon: 'moon' }
];

export const themePref = () => localStorage.getItem(KEY) || 'system';
export const sunMode = () => document.body.classList.contains('sun');
const listeners = new Set();
export const onTheme = (fn) => listeners.add(fn);

export function effectiveTheme() {
  if (sunMode()) return 'light';
  const p = themePref();
  return p === 'system' ? (media?.matches ? 'dark' : 'light') : p;
}

function apply() {
  const t = effectiveTheme();
  document.documentElement.dataset.theme = t;
  document.documentElement.style.colorScheme = t;
  const bar = getComputedStyle(document.documentElement).getPropertyValue('--bar').trim();
  // Les balises de index.html (une par thème système) laissent la place à une seule, qui suit le choix fait ici.
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
  if (bar) { const meta = document.createElement('meta'); meta.name = 'theme-color'; meta.content = bar; document.head.append(meta); }
  for (const fn of listeners) fn(t);
}

export function setTheme(id) { localStorage.setItem(KEY, id); apply(); }
export function setSun(on) {
  document.body.classList.toggle('sun', on);
  localStorage.setItem('genepi.sun', on ? '1' : '0');
  apply();
}

export function initTheme() {
  if (localStorage.getItem('genepi.sun') === '1') document.body.classList.add('sun');
  media?.addEventListener?.('change', () => { if (themePref() === 'system') apply(); });
  apply();
}

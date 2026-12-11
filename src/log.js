// Journal local (500 dernières lignes), envoyé vers GitHub à la demande. Jamais de coordonnées GPS dedans.
const KEY = 'genepi.logs';
const MAX = 500;
let lines = [];
try { lines = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { lines = []; }
let dirty = false;

const scrub = (s) => String(s).replace(/-?\d{1,3}\.\d{4,}/g, '‹coord›').replace(/Bearer [\w.-]+/g, 'Bearer ‹token›').replace(/([?&]t=)[\w.-]+/g, '$1‹token›');

export function log(level, ...args) {
  const msg = args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack || ''}` : typeof a === 'object' ? safeJson(a) : String(a))).join(' ');
  lines.push(`${new Date().toISOString()} ${level.toUpperCase()} ${scrub(msg)}`);
  if (lines.length > MAX) lines = lines.slice(-MAX);
  if (!dirty) { dirty = true; setTimeout(flush, 1000); }
}
function flush() { dirty = false; try { localStorage.setItem(KEY, JSON.stringify(lines)); } catch {} }
function safeJson(o) { try { return JSON.stringify(o).slice(0, 2000); } catch { return String(o); } }

export const getLogs = () => lines.join('\n');
export const clearLogs = () => { lines = []; flush(); };
export const errorCount = () => lines.filter((l) => / ERROR /.test(l)).length;

// Capture console + erreurs non gérées.
for (const lvl of ['log', 'info', 'warn', 'error']) {
  const orig = console[lvl].bind(console);
  console[lvl] = (...a) => { log(lvl === 'log' ? 'info' : lvl, ...a); orig(...a); };
}
window.addEventListener('error', (e) => log('error', 'window.onerror', e.message, e.filename + ':' + e.lineno));
window.addEventListener('unhandledrejection', (e) => log('error', 'promesse rejetée', e.reason));

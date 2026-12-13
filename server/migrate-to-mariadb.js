// Reprise des données du fichier data/state.json (et data/audit.log) dans MariaDB.
// Lancé par deploy/mariadb-setup.sh, serveur arrêté. Ne touche jamais au fichier d'origine.
//   node migrate-to-mariadb.js            -> reprend dans le séjour de la config ("sejour")
// Refuse si ce séjour a déjà des données en base (rien n'est écrasé).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectMaria, ensureSchema, sejourOf } from './store.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync(process.env.GENEPI_CONFIG || path.join(HERE, 'config.json'), 'utf8'));
if (!cfg.db) { console.error('Pas de bloc "db" dans la config : rien à faire.'); process.exit(1); }
const DATA = path.resolve(HERE, cfg.dataDir || '../data');
const STATE_FILE = path.join(DATA, 'state.json');
const AUDIT_FILE = path.join(DATA, 'audit.log');

const pool = await connectMaria(cfg.db);
const sej = sejourOf(cfg);
const sid = await ensureSchema(pool, sej);
const conn = await pool.getConnection();
try {
  const [{ n }] = await conn.query('SELECT (SELECT COUNT(*) FROM ops WHERE sejour_id = ?) + (SELECT COUNT(*) FROM snapshots WHERE sejour_id = ?) AS n', [sid, sid]);
  if (n > 0) { console.log(`Le séjour « ${sej.name} » a déjà des données en base : reprise déjà faite, je ne touche à rien.`); process.exit(0); }

  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch {}
  if (!saved) { console.log('Pas de data/state.json : base vide, le serveur partira de zéro.'); process.exit(0); }
  const state = saved.state || {};
  const seq = state.seq || 0;

  await conn.beginTransaction();
  // 1. Photo de l'état actuel (comptes, tournées, moments, Loto Lose…).
  await conn.query('INSERT INTO snapshots (sejour_id, seq, state) VALUES (?, ?, ?)', [sid, seq, JSON.stringify(state)]);
  // 2. Les dernières actions (rattrapage des notifs en arrière-plan) : déjà comprises dans la photo.
  const recent = (saved.recent || []).filter((e) => e.seq <= seq);
  if (recent.length) await conn.batch('INSERT IGNORE INTO ops (sejour_id, seq, op_id, type, user_id, ts, data) VALUES (?, ?, ?, ?, ?, ?, ?)',
    recent.map((e) => [sid, e.seq, String(e.op.opId).slice(0, 100), e.op.type, e.op.data?.by || null, e.op.data?.ts || Date.now(), JSON.stringify(e.op.data ?? {})]));
  // 3. Positions GPS.
  const pos = [];
  for (const [u, list] of Object.entries(saved.positions || {})) for (const p of list) pos.push([sid, u, p.ts, p.lat, p.lon, p.acc ?? null, p.alt ?? null]);
  if (pos.length) await conn.batch('INSERT INTO positions (sejour_id, user_id, ts, lat, lon, acc, alt) VALUES (?, ?, ?, ?, ?, ?, ?)', pos);
  // 4. Petits états du serveur et abonnements push.
  await conn.query('INSERT INTO kv (sejour_id, k, v) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [sid, 'meta', JSON.stringify(saved.meta || {})]);
  await conn.query('INSERT INTO kv (sejour_id, k, v) VALUES (0, ?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', ['pushSubs', JSON.stringify(saved.pushSubs || {})]);
  // 5. Journal d'admin.
  let audit = [];
  try { audit = fs.readFileSync(AUDIT_FILE, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch {}
  if (audit.length) await conn.batch('INSERT INTO audit (sejour_id, ts, kind, user_id, text, extra) VALUES (?, ?, ?, ?, ?, ?)',
    audit.map(({ ts, kind, user, text, ...extra }) => [sid, ts || 0, String(kind || '?').slice(0, 20), user || null, String(text || '').slice(0, 500), Object.keys(extra).length ? JSON.stringify(extra) : null]));
  await conn.commit();

  const c = (k) => (state[k] || []).length;
  console.log(`Reprise OK dans « ${sej.name} » : seq ${seq}, ${c('expenses')} dépenses, ${c('tournees')} tournées, ${c('moments')} moments, ${Object.keys(state.loto || {}).length} soirées Loto, ${pos.length} positions, ${audit.length} lignes de journal, ${recent.length} actions récentes.`);
} catch (e) {
  await conn.rollback().catch(() => {});
  console.error('Reprise annulée (rien n\'a été écrit) :', e.message);
  process.exitCode = 1;
} finally {
  conn.release();
  await pool.end();
}

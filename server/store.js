// Stockage du serveur. Deux moteurs, même interface :
//   - MariaDB (config "db") : la base de référence, pensée pour plusieurs séjours ;
//   - fichier JSON (data/state.json) : sans "db" dans la config (tests, secours).
// Le serveur garde l'état en mémoire (réducteur partagé) ; le stockage n'est qu'une mémoire durable.
import fs from 'node:fs';
import path from 'node:path';

export const KEEP_MS = 48 * 3600e3; // positions gardées en mémoire (la base, elle, garde tout)
const RECENT = 300;
const AUDIT_KEEP = 1000;
const SNAPSHOT_EVERY = 100; // une photo de l'état toutes les 100 actions : redémarrage rapide

// ---------- Schéma MariaDB ----------
// Chaque donnée est rattachée à un séjour (sejours.id). sejour_id = 0 : données communes (abonnements push).
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS sejours (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    slug VARCHAR(64) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    start_date DATE NULL,
    end_date DATE NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  // Journal de toutes les actions, dans l'ordre (seq) : la vérité du séjour.
  `CREATE TABLE IF NOT EXISTS ops (
    sejour_id INT UNSIGNED NOT NULL,
    seq INT UNSIGNED NOT NULL,
    op_id VARCHAR(100) NOT NULL,
    type VARCHAR(40) NOT NULL,
    user_id VARCHAR(32) NULL,
    ts BIGINT NOT NULL,
    data LONGTEXT NOT NULL,
    PRIMARY KEY (sejour_id, seq),
    KEY ops_type (sejour_id, type)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  // Photos régulières de l'état calculé (évite de rejouer tout le journal au démarrage).
  `CREATE TABLE IF NOT EXISTS snapshots (
    sejour_id INT UNSIGNED NOT NULL,
    seq INT UNSIGNED NOT NULL,
    state LONGTEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (sejour_id, seq)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  // Toutes les positions GPS, sans limite de durée (stats de ski sur plusieurs séjours).
  `CREATE TABLE IF NOT EXISTS positions (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    sejour_id INT UNSIGNED NOT NULL,
    user_id VARCHAR(32) NOT NULL,
    ts BIGINT NOT NULL,
    lat DOUBLE NOT NULL,
    lon DOUBLE NOT NULL,
    acc FLOAT NULL,
    alt FLOAT NULL,
    KEY pos_user_ts (sejour_id, user_id, ts),
    KEY pos_ts (sejour_id, ts)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  // Petits états du serveur (achievements vus, stats archivées, rappels envoyés…) et abonnements push.
  `CREATE TABLE IF NOT EXISTS kv (
    sejour_id INT UNSIGNED NOT NULL,
    k VARCHAR(64) NOT NULL,
    v LONGTEXT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (sejour_id, k)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  // Journal d'admin (connexions, actions, refus).
  `CREATE TABLE IF NOT EXISTS audit (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    sejour_id INT UNSIGNED NOT NULL,
    ts BIGINT NOT NULL,
    kind VARCHAR(20) NOT NULL,
    user_id VARCHAR(32) NULL,
    text VARCHAR(500) NOT NULL,
    extra TEXT NULL,
    KEY audit_ts (sejour_id, ts)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
];

// Évolutions du schéma, numérotées et appliquées une seule fois, dans l'ordre (version gardée dans kv, sejour_id 0).
// Pour changer la base plus tard : AJOUTER une entrée à la fin, ne jamais modifier une entrée déjà publiée.
export const MIGRATIONS = [
  { v: 1, why: 'participants de chaque séjour (les bandes changent d\'un séjour à l\'autre)', sql: ['ALTER TABLE sejours ADD COLUMN IF NOT EXISTS participants LONGTEXT NULL'] }
];

// Comptes (config "users") et participants : un compte (id, nom, emoji, code) sert d'un séjour à l'autre ; chaque
// séjour dit qui en est, avec ses dates : "sejour": { "participants": ["kianouch", { "id": "thib", "from": "…", "until": "…" }] }.
// Sans "participants", tous les comptes sont du séjour (avec les dates from/until des comptes, comme avant).
export function participantsOf(cfg) {
  const list = cfg.sejour?.participants;
  if (!Array.isArray(list) || !list.length) return cfg.users;
  const out = [];
  for (const p of list) {
    const id = typeof p === 'string' ? p : p?.id;
    const acc = cfg.users.find((u) => u.id === id);
    if (!acc) throw new Error(`config : participant « ${id} » absent de "users"`);
    out.push(typeof p === 'string' ? acc : { ...acc, ...(p.from ? { from: p.from } : {}), ...(p.until ? { until: p.until } : {}) });
  }
  return out;
}

// Séjour courant : config "sejour" { slug, name, from, until, participants, renamedFrom }, dates déduites des
// présences des participants à défaut.
export function sejourOf(cfg) {
  const s = cfg.sejour || {};
  const users = participantsOf(cfg);
  const froms = users.map((u) => u.from).filter(Boolean).sort();
  const untils = users.map((u) => u.until).filter(Boolean).sort();
  return {
    slug: String(s.slug || 'principal').slice(0, 64),
    name: String(s.name || s.slug || 'Séjour').slice(0, 120),
    start: s.from || froms[0] || null,
    end: s.until || untils.at(-1) || null,
    participants: users.map((u) => ({ id: u.id, from: u.from || null, until: u.until || null })),
    renamedFrom: [].concat(s.renamedFrom || []).map(String)
  };
}

export async function openStore(cfg, { dataDir, log }) {
  return cfg.db ? openMaria(cfg, { log }) : openJson({ dataDir, log });
}

export async function connectMaria(db) {
  const mariadb = await import('mariadb');
  const { database = 'genepi_ops', ...rest } = db;
  return mariadb.createPool({ database, connectionLimit: 3, acquireTimeout: 10000, bigIntAsNumber: true, insertIdAsNumber: true, ...rest });
}
export async function migrate(pool, log = () => {}) {
  for (const sql of SCHEMA) await pool.query(sql);
  const [row] = await pool.query("SELECT v FROM kv WHERE sejour_id = 0 AND k = 'schemaVersion'");
  let v = row ? Number(JSON.parse(row.v)) : 0;
  for (const m of MIGRATIONS) {
    if (m.v <= v) continue;
    for (const sql of m.sql) await pool.query(sql);
    v = m.v;
    await pool.query("INSERT INTO kv (sejour_id, k, v) VALUES (0, 'schemaVersion', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [JSON.stringify(v)]);
    log(`base : migration ${m.v} appliquée (${m.why})`);
  }
  return v;
}
export async function ensureSchema(pool, sej, log = () => {}) {
  await migrate(pool, log);
  // Renommage d'un séjour (config "renamedFrom") : on garde ses données, seul l'identifiant change.
  const [cur] = await pool.query('SELECT id FROM sejours WHERE slug = ?', [sej.slug]);
  if (!cur) {
    for (const old of sej.renamedFrom || []) {
      const r = await pool.query('UPDATE sejours SET slug = ? WHERE slug = ?', [sej.slug, old]);
      if (r.affectedRows) { log(`séjour renommé : « ${old} » devient « ${sej.slug} », données gardées`); break; }
    }
  }
  await pool.query('INSERT INTO sejours (slug, name, start_date, end_date, participants) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), start_date = VALUES(start_date), end_date = VALUES(end_date), participants = VALUES(participants)', [sej.slug, sej.name, sej.start, sej.end, JSON.stringify(sej.participants || [])]);
  const [row] = await pool.query('SELECT id FROM sejours WHERE slug = ?', [sej.slug]);
  return row.id;
}

// ---------- MariaDB ----------
async function openMaria(cfg, { log }) {
  const pool = await connectMaria(cfg.db);
  const sej = sejourOf(cfg);
  let sid;
  for (let i = 1; ; i++) {
    try { sid = await ensureSchema(pool, sej, log); break; }
    catch (e) {
      if (i >= 10) throw new Error('MariaDB injoignable : ' + e.message);
      log('mariadb pas prête, nouvel essai', i, e.code || e.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  // File d'écriture : dans l'ordre, une requête à la fois, réessayée tant que la base ne répond pas.
  // L'appli continue de tourner sur l'état en mémoire pendant une coupure de la base.
  const pending = [];
  let draining = false;
  let failing = false;
  const enqueue = (sql, params) => { pending.push([sql, params]); drain(); };
  async function drain() {
    if (draining) return;
    draining = true;
    while (pending.length) {
      const [sql, params] = pending[0];
      try {
        await pool.query(sql, params);
        pending.shift();
        if (failing) { failing = false; log('mariadb de retour, file vidée'); }
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') { pending.shift(); continue; } // déjà écrit (réponse perdue avant le réessai)
        if (!failing) { failing = true; log('mariadb : écriture en attente', e.code || e.message); }
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
    draining = false;
  }

  let lastSnapSeq = 0;
  const api = {
    kind: 'mariadb',
    sejour: { id: sid, ...sej },
    pool,
    pendingWrites: () => pending.length,
    async load() {
      const [snap] = await pool.query('SELECT seq, state FROM snapshots WHERE sejour_id = ? ORDER BY seq DESC LIMIT 1', [sid]);
      lastSnapSeq = snap?.seq || 0;
      const ops = await pool.query('SELECT seq, op_id, type, data FROM ops WHERE sejour_id = ? AND seq > ? ORDER BY seq', [sid, lastSnapSeq]);
      const recentRows = await pool.query('SELECT seq, op_id, type, data FROM ops WHERE sejour_id = ? ORDER BY seq DESC LIMIT ?', [sid, RECENT]);
      const toOp = (r) => ({ seq: r.seq, op: { opId: r.op_id, type: r.type, data: JSON.parse(r.data) } });
      const kvRows = await pool.query('SELECT sejour_id, k, v FROM kv WHERE sejour_id IN (0, ?)', [sid]);
      const kv = (s, k) => { const r = kvRows.find((x) => x.sejour_id === s && x.k === k); return r ? JSON.parse(r.v) : undefined; };
      const since = Date.now() - KEEP_MS;
      const posRows = await pool.query('SELECT user_id, ts, lat, lon, acc, alt FROM positions WHERE sejour_id = ? AND ts > ? ORDER BY ts', [sid, since]);
      const positions = {};
      for (const r of posRows) (positions[r.user_id] ||= []).push({ lat: r.lat, lon: r.lon, acc: r.acc, alt: r.alt, ts: r.ts });
      for (const u in positions) positions[u] = positions[u].slice(-2000);
      const auditRows = await pool.query('SELECT ts, kind, user_id, text, extra FROM audit WHERE sejour_id = ? ORDER BY id DESC LIMIT ?', [sid, AUDIT_KEEP]);
      return {
        snapshot: snap ? JSON.parse(snap.state) : null,
        replay: ops.map(toOp), // actions postérieures à la photo, à rejouer
        recent: recentRows.reverse().map(toOp),
        meta: kv(sid, 'meta'),
        pushSubs: kv(0, 'pushSubs'),
        positions,
        audit: auditRows.reverse().map((r) => ({ ts: r.ts, kind: r.kind, user: r.user_id, text: r.text, ...(r.extra ? JSON.parse(r.extra) : {}) }))
      };
    },
    appendOp(seq, op, user) {
      enqueue('INSERT INTO ops (sejour_id, seq, op_id, type, user_id, ts, data) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [sid, seq, String(op.opId).slice(0, 100), op.type, user || null, Date.now(), JSON.stringify(op.data ?? {})]);
    },
    appendPos(user, p) {
      enqueue('INSERT INTO positions (sejour_id, user_id, ts, lat, lon, acc, alt) VALUES (?, ?, ?, ?, ?, ?, ?)', [sid, user, p.ts, p.lat, p.lon, p.acc, p.alt]);
    },
    appendAudit(e) {
      const { ts, kind, user, text, ...extra } = e;
      enqueue('INSERT INTO audit (sejour_id, ts, kind, user_id, text, extra) VALUES (?, ?, ?, ?, ?, ?)',
        [sid, ts, kind, user || null, String(text).slice(0, 500), Object.keys(extra).length ? JSON.stringify(extra) : null]);
    },
    // Appelé (groupé) après chaque changement : petits états + photo de l'état de temps en temps.
    save({ state, pushSubs, meta }, { force = false } = {}) {
      enqueue('INSERT INTO kv (sejour_id, k, v) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [sid, 'meta', JSON.stringify(meta)]);
      enqueue('INSERT INTO kv (sejour_id, k, v) VALUES (0, ?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', ['pushSubs', JSON.stringify(pushSubs)]);
      if (state.seq > lastSnapSeq && (force || state.seq - lastSnapSeq >= SNAPSHOT_EVERY)) {
        lastSnapSeq = state.seq;
        enqueue('INSERT INTO snapshots (sejour_id, seq, state) VALUES (?, ?, ?)', [sid, state.seq, JSON.stringify(state)]);
        enqueue('DELETE FROM snapshots WHERE sejour_id = ? AND seq < ? AND seq NOT IN (SELECT seq FROM (SELECT seq FROM snapshots WHERE sejour_id = ? ORDER BY seq DESC LIMIT 5) AS keep)', [sid, state.seq, sid]);
      }
    },
    // Arrêt : on attend que la file soit écrite (au plus `ms`).
    async close(ms = 8000) {
      const end = Date.now() + ms;
      while (pending.length && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
      if (pending.length) log(`mariadb : ${pending.length} écriture(s) perdue(s) à l'arrêt`);
      await pool.end().catch(() => {});
    }
  };
  return api;
}

// ---------- Fichier JSON (sans base) ----------
async function openJson({ dataDir, log }) {
  const STATE_FILE = path.join(dataDir, 'state.json');
  const AUDIT_FILE = path.join(dataDir, 'audit.log');
  // Rotation simple du journal d'admin : on garde les 5000 dernières lignes.
  setInterval(() => {
    try { const l = fs.readFileSync(AUDIT_FILE, 'utf8').trim().split('\n'); if (l.length > 6000) fs.writeFileSync(AUDIT_FILE, l.slice(-5000).join('\n') + '\n'); } catch {}
  }, 6 * 3600000).unref();
  return {
    kind: 'json',
    sejour: null,
    pendingWrites: () => 0,
    async load() {
      let saved = null;
      try { saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch {}
      let audit = [];
      try { audit = fs.readFileSync(AUDIT_FILE, 'utf8').trim().split('\n').slice(-AUDIT_KEEP).map((l) => JSON.parse(l)); } catch {}
      return { snapshot: saved?.state || null, replay: [], recent: saved?.recent || [], meta: saved?.meta, pushSubs: saved?.pushSubs, positions: saved?.positions || {}, audit };
    },
    appendOp() {},
    appendPos() {},
    appendAudit(e) { fs.appendFile(AUDIT_FILE, JSON.stringify(e) + '\n', () => {}); },
    save({ state, positions, pushSubs, meta, recent }) {
      const tmp = STATE_FILE + '.tmp';
      const fd = fs.openSync(tmp, 'w');
      fs.writeSync(fd, JSON.stringify({ state, positions, pushSubs, meta, recent }));
      fs.fsyncSync(fd); fs.closeSync(fd); // vraiment sur le disque avant de remplacer l'ancien fichier
      fs.renameSync(tmp, STATE_FILE);
    },
    async close() {}
  };
}

// Synchro Tricount dans les deux sens (1.14).
//
// ⚠️ API NON OFFICIELLE : Tricount (groupe bunq) ne publie pas d'API. Ce module parle à l'API privée de l'appli
// Android, comme l'ont trouvé et documenté d'autres projets open source (voir le README, section Tricount).
// Elle peut changer ou casser sans prévenir : dans ce cas la synchro s'arrête proprement et l'admin l'affiche,
// l'appli continue de marcher toute seule.
//
// Principe : Tricount est la caisse. Toutes les N minutes, le serveur réconcilie les deux côtés :
//   - une dépense ou une tournée payée saisie dans l'appli est créée dans Tricount ;
//   - une dépense saisie ou modifiée dans Tricount arrive dans l'appli ;
//   - une suppression d'un côté est répercutée de l'autre.
// Sécurités :
//   - chaque ligne de l'appli reçoit un UUID Tricount déterministe (dérivé de son id) : si le serveur plante entre
//     l'envoi et l'enregistrement du lien, la synchro suivante retrouve la ligne au lieu d'en créer une deuxième ;
//   - un lien = un UUID, vérifié à chaque passage (jamais deux lignes de l'appli sur la même entrée, ni l'inverse) ;
//   - doublons probables (même jour, même montant, même payeur, même libellé) signalés à l'admin ;
//   - garde-fou suppressions en masse : plus de 2 suppressions dans un même passage, rien n'est supprimé tant que
//     l'admin n'a pas validé ;
//   - la remise à zéro de l'appli n'efface rien dans Tricount (les lignes liées sont juste oubliées) ;
//   - contrôle d'intégrité après chaque passage : le solde de chacun doit être identique au centime des deux côtés ;
//   - membres Tricount non reconnus : la ligne est mise de côté et signalée, jamais devinée.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { CATS } from '../shared/reducer.js';

const BASE = 'https://api.tricount.bunq.com';
const DEFAULT_UA = 'com.bunq.tricount.android:RELEASE:14.10.1:500004160:ANDROID:13:C';

// Catégories appli -> Tricount (et retour).
const CAT_TO_TC = { bouffe: 'FOOD_AND_DRINK', bar: 'FOOD_AND_DRINK', genepi: 'FOOD_AND_DRINK', courses: 'GROCERIES', essence: 'TRANSPORT', forfait: 'ENTERTAINMENT', logement: 'RENT_AND_UTILITIES', autre: 'OTHER' };
const TC_TO_CAT = { FOOD_AND_DRINK: 'bouffe', GROCERIES: 'courses', TRANSPORT: 'essence', ENTERTAINMENT: 'forfait', RENT_AND_UTILITIES: 'logement', TRAVEL: 'logement' };

export const cents = (v) => Math.round(Number(v) * 100);
const eur = (c) => (c / 100).toFixed(2);

// Jeton du groupe : accepte le lien de partage complet ou le jeton seul.
export function tokenOf(t) {
  if (!t) return null;
  const m = String(t).match(/tricount\.com\/(?:[a-z-]+\/)*(t[A-Za-z0-9]+)\/?$/) || String(t).match(/^(t[A-Za-z0-9]+)$/);
  return m ? m[1] : null;
}

// UUID v4 stable dérivé de l'id local (pour retrouver une ligne envoyée même si le lien n'a pas été enregistré).
export function uuidFor(localId, salt = '') {
  const b = crypto.createHash('sha256').update('genepi-ops:' + salt + ':' + localId).digest();
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const x = b.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

// Répartit un total en centimes selon des poids, au centime près (la somme tombe toujours juste).
export function splitCents(total, weights) {
  const ids = Object.keys(weights).filter((k) => weights[k] > 0);
  const sum = ids.reduce((s, k) => s + weights[k], 0);
  if (!ids.length || sum <= 0) return {};
  const out = {};
  let given = 0;
  const rest = ids.map((k) => {
    const exact = (total * weights[k]) / sum;
    out[k] = Math.floor(exact);
    given += out[k];
    return { k, r: exact - out[k] };
  });
  rest.sort((a, b) => b.r - a.r || (a.k < b.k ? -1 : 1));
  for (let i = 0; given < total; i++, given++) out[rest[i % rest.length].k]++;
  return out;
}

// Parts en centimes d'une ligne de l'appli (dépense ou tournée), exactement comme envoyées à Tricount.
export function allocOf(r) {
  const total = cents(r.amount);
  if (r.shares) return Object.fromEntries(Object.entries(r.shares).map(([k, v]) => [k, cents(v)]).filter(([, v]) => v > 0));
  const who = r.for || [];
  const w = {};
  for (const id of who) w[id] = r.nights ? r.nights[id] || 0 : 1;
  if (r.nights && !Object.values(w).some((x) => x > 0)) for (const id of who) w[id] = 1;
  return splitCents(total, w);
}

// Forme comparable d'une ligne (même forme côté appli et côté Tricount).
const norm = (x) => JSON.stringify({ a: x.amount, p: x.payer, s: Object.keys(x.alloc).sort().map((k) => [k, x.alloc[k]]), l: (x.label || '').trim(), d: x.date });
// Libellé envoyé à Tricount : celui de la ligne, sinon le nom de la catégorie.
const labelOf = (r) => ((r.label || '').trim() || CATS.find((c) => c.id === r.cat)?.label || 'Dépense').slice(0, 100);
const localNorm = (r) => norm({ amount: cents(r.amount), payer: r.payer, alloc: allocOf(r), label: labelOf(r), date: r.date });

export function createTricount({ cfg, dataDir, log = () => {}, fetchImpl = fetch }) {
  const tc = cfg.tricount || {};
  const token = tokenOf(tc.link || tc.token);
  const enabled = !!token && tc.enabled !== false;
  const UA = tc.userAgent || DEFAULT_UA;
  const AUTH_FILE = `${dataDir}/tricount-auth.json`; // clé RSA + identifiant d'installation (hors dépôt, privé)
  let session = null; // { token, userId }
  let joined = false;

  // ---------- Connexion ----------
  // L'appareil (clé + identifiant) et la session sont gardés dans data/tricount-auth.json : Tricount refuse
  // d'enregistrer deux fois le même identifiant, donc on réutilise le jeton tant qu'il marche, et on se
  // réinscrit comme un nouvel appareil quand il expire.
  let dev = null;
  function device(fresh = false) {
    if (!fresh && dev) return dev;
    if (!fresh) try { dev = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8')); if (dev.session) session = dev.session; return dev; } catch {}
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'pkcs1', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
    dev = { appId: crypto.randomUUID(), publicKey, privateKey, session: null };
    keep();
    return dev;
  }
  function keep() { fs.writeFileSync(AUTH_FILE, JSON.stringify({ ...dev, session }), { mode: 0o600 }); }
  async function call(method, path, body, retry = true) {
    const d = device();
    if (!session && path !== '/v1/session-registry-installation') await login();
    const headers = { 'User-Agent': UA, 'app-id': d.appId, 'X-Bunq-Client-Request-Id': crypto.randomUUID(), 'Content-Type': 'application/json' };
    if (session && path !== '/v1/session-registry-installation') headers['X-Bunq-Client-Authentication'] = session.token;
    const res = await fetchImpl(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
    const text = await res.text();
    if ((res.status === 401 || res.status === 403) && retry && session) { session = null; joined = false; return call(method, path, body, false); }
    if (!res.ok) {
      let msg = text.slice(0, 200);
      try { msg = JSON.parse(text).Error?.[0]?.error_description || msg; } catch {}
      const e = new Error(`Tricount ${method} ${path.replace(/\?.*/, '')} : HTTP ${res.status} ${msg}`);
      e.status = res.status;
      throw e;
    }
    return text ? JSON.parse(text) : {};
  }
  async function login(fresh = false) {
    const d = device(fresh);
    session = null;
    let r;
    try {
      r = await call('POST', '/v1/session-registry-installation', { app_installation_uuid: d.appId, client_public_key: d.publicKey, device_description: 'Android' });
    } catch (e) {
      if (!fresh && e.status === 400) return login(true); // identifiant déjà utilisé : nouvel appareil
      throw e;
    }
    let t = null, uid = null;
    for (const it of r.Response || []) {
      if (it.Token) t = it.Token.token;
      if (it.UserPerson) uid = it.UserPerson.id;
    }
    if (!t || !uid) throw new Error('Tricount : connexion refusée (réponse inattendue)');
    session = { token: t, userId: uid };
    joined = false;
    keep();
  }

  // ---------- Lecture du groupe ----------
  async function fetchGroup() {
    device();
    if (!session) await login();
    if (!joined) {
      // Rejoindre le groupe par son lien (nécessaire pour écrire) ; sans effet s'il est déjà rejoint.
      await call('POST', `/v1/user/${session.userId}/registry-synchronization`, { all_registry_active: [{ public_identifier_token: token }], all_registry_archived: [], all_registry_deleted: [] });
      joined = true;
    }
    const r = await call('GET', `/v1/user/${session.userId}/registry?public_identifier_token=${encodeURIComponent(token)}`);
    const reg = (r.Response || []).find((x) => x.Registry)?.Registry;
    if (!reg) throw new Error('Tricount : groupe introuvable (lien faux ou groupe supprimé ?)');
    return reg;
  }

  // Membres Tricount -> utilisateurs de l'appli : cfg.tricount.members { userId: "nom affiché ou uuid" },
  // sinon par nom (sans accents ni majuscules) ou par id.
  function memberMap(reg, users) {
    const flat = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const members = (reg.memberships || []).map((m) => Object.values(m)[0]).filter(Boolean).map((m) => ({ uuid: m.uuid, name: m.alias?.display_name || '', status: m.status }));
    const toUser = {}, toMember = {}, unknownUsers = [];
    for (const u of users) {
      const want = tc.members?.[u.id];
      const m = want ? members.find((x) => x.uuid === want || flat(x.name) === flat(want)) : members.find((x) => flat(x.name) === flat(u.name) || flat(x.name) === flat(u.id));
      if (m) { toUser[m.uuid] = u.id; toMember[u.id] = m.uuid; } else unknownUsers.push(u.id);
    }
    const unknownMembers = members.filter((m) => !toUser[m.uuid] && m.status !== 'DELETED').map((m) => m.name);
    return { toUser, toMember, unknownUsers, unknownMembers };
  }

  // Une entrée Tricount -> forme appli. null si elle doit être ignorée (supprimée, autre devise…).
  function readEntry(e, map, currency) {
    if (!e || e.status !== 'ACTIVE') return null;
    const owner = Object.values(e.membership_owned || {})[0]?.uuid;
    const payer = map.toUser[owner];
    const alloc = {};
    let unknown = !payer;
    for (const a of e.allocations || []) {
      const mu = Object.values(a.membership || {})[0]?.uuid;
      const v = Math.abs(cents(a.amount?.value || 0));
      if (!v) continue;
      if (!map.toUser[mu]) { unknown = true; continue; }
      alloc[map.toUser[mu]] = (alloc[map.toUser[mu]] || 0) + v;
    }
    const amount = Math.abs(cents(e.amount?.value || 0));
    const transfer = e.type_transaction === 'BALANCE';
    const income = e.type_transaction === 'INCOME';
    const cat = transfer ? 'autre' : TC_TO_CAT[e.category] || 'autre';
    return {
      uuid: e.uuid, id: e.id, unknown, income,
      otherCurrency: (e.amount?.currency || currency) !== currency,
      amount, payer, alloc,
      label: ((e.description || '').trim() || (transfer ? 'Remboursement' : CATS.find((c) => c.id === cat)?.label || 'Dépense')).slice(0, 100),
      date: String(e.date || '').slice(0, 10),
      cat,
      tcCat: e.category || null,
      transfer
    };
  }

  // Corps d'une entrée Tricount depuis une ligne de l'appli.
  function entryBody(r, map, currency, uuid) {
    const alloc = allocOf(r);
    return {
      uuid,
      description: labelOf(r),
      amount: { value: eur(-cents(r.amount)), currency },
      membership_uuid_owner: map.toMember[r.payer],
      allocations: Object.entries(alloc).map(([u, c]) => ({ membership_uuid: map.toMember[u], amount: { value: eur(-c), currency }, type: 'AMOUNT' })),
      type_transaction: 'NORMAL',
      status: 'ACTIVE',
      date: `${r.date} 12:00:00.000000`,
      category: CAT_TO_TC[r.cat] || 'OTHER'
    };
  }

  // ---------- Réconciliation ----------
  // ctx : { state, users, ledger, meta, commit(op), save() } fourni par le serveur.
  // meta.tricount = { links: { localId: { uuid, id, h, kind } }, ignored: {localId:1}, lastRun, ok, error, report }
  let running = null;
  function sync(ctx, opts = {}) {
    if (!enabled) return Promise.resolve(null);
    if (running) return running;
    running = (async () => {
      let r = await doSync(ctx, opts);
      for (let i = 0; r?.retry && i < 3; i++) r = await doSync(ctx, opts); // renvoi immédiat des lignes invisibles
      return r;
    })().finally(() => { running = null; });
    return running;
  }

  async function doSync({ getState, users, ledger, meta: getMeta, commit, save }, { confirmDeletes = false } = {}) {
    const meta = getMeta();
    let T = (meta.tricount ||= { links: {}, ignored: {} });
    if (T.token && T.token !== token) T = meta.tricount = { links: {}, ignored: {} }; // autre groupe : on repart de zéro
    T.token = token;
    T.links ||= {}; T.ignored ||= {}; T.gen ||= {}; T.forgotten ||= {};
    // Tricount ne ressuscite pas une entrée supprimée : une ligne renvoyée après suppression (dépense de départ
    // après remise à zéro…) prend un UUID d'une nouvelle génération.
    const detUuid = (lid) => uuidFor(lid, token + (T.gen[lid] ? ':' + T.gen[lid] : ''));
    const createdNow = [];
    const report = { at: Date.now(), created: 0, imported: 0, updatedLocal: 0, updatedRemote: 0, deletedLocal: 0, deletedRemote: 0, skipped: [], duplicates: [], warnings: [] };
    try {
      const reg = await fetchGroup();
      const currency = reg.currency || 'EUR';
      const map = memberMap(reg, users);
      report.group = { title: reg.title, currency, members: (reg.memberships || []).length };
      report.unknownUsers = map.unknownUsers;
      report.unknownMembers = map.unknownMembers;
      if (map.unknownUsers.length) throw new Error(`membres introuvables dans Tricount pour : ${map.unknownUsers.join(', ')} (régler tricount.members dans la config)`);

      // Côté Tricount
      const remote = new Map();
      for (const x of reg.all_registry_entry || []) {
        const e = readEntry(x.RegistryEntry || Object.values(x)[0], map, currency);
        if (e) remote.set(e.uuid, e);
      }
      // Côté appli : dépenses + tournées payées
      const local = new Map(ledger(getState()).map((r) => [r.id, r]));
      const linkByUuid = new Map();
      for (const [lid, l] of Object.entries(T.links)) {
        if (linkByUuid.has(l.uuid)) { report.warnings.push(`lien en double vers ${l.uuid} (${linkByUuid.get(l.uuid)} et ${lid}) : le second est retiré`); delete T.links[lid]; continue; }
        linkByUuid.set(l.uuid, lid);
      }

      // Doublons probables dans Tricount (signalés, jamais supprimés automatiquement)
      const seen = new Map();
      for (const e of remote.values()) {
        const k = [e.date, e.amount, e.payer, e.label.toLowerCase()].join('|');
        if (seen.has(k)) report.duplicates.push(`${e.date} · ${e.label} · ${eur(e.amount)} €`); else seen.set(k, e.uuid);
      }

      // Plan des suppressions (appliqué seulement s'il reste raisonnable)
      const delLocal = [], delRemote = [];
      for (const [lid, l] of Object.entries(T.links)) {
        const lo = local.get(lid), re = remote.get(l.uuid);
        if (lo && !re) delLocal.push(lid);
        if (!lo && re) delRemote.push(lid);
        if (!lo && !re) delete T.links[lid];
      }
      const linked = Object.keys(T.links).length;
      const limit = 2; // plus de 2 suppressions d'un coup : on attend l'admin
      const massive = delLocal.length + delRemote.length > limit;
      if (massive && !confirmDeletes) {
        T.pendingDeletes = { localIds: delLocal, remoteIds: delRemote, local: delLocal.map((id) => local.get(id)?.label || id), remote: delRemote.map((id) => remote.get(T.links[id].uuid)?.label || id), at: Date.now() };
        report.warnings.push(`${delLocal.length + delRemote.length} suppressions d'un coup (limite ${limit}) : rien n'est supprimé tant que l'admin n'a pas validé`);
      } else {
        T.pendingDeletes = null;
        for (const lid of delLocal) {
          const lo = local.get(lid);
          if (lo.kind === 'expense') { commit({ opId: `tc-del-${lid}-${Date.now()}`, type: 'expense.del', data: { id: lid, by: 'tricount' } }); report.deletedLocal++; }
          else { T.ignored[lid] = 1; report.warnings.push(`« ${lo.label} » supprimée dans Tricount : la tournée reste dans l'appli mais n'est plus envoyée`); }
          delete T.links[lid];
          local.delete(lid);
        }
        for (const lid of delRemote) {
          const l = T.links[lid];
          await call('DELETE', `/v1/user/${session.userId}/registry/${reg.id}/registry-entry/${l.id}`);
          remote.delete(l.uuid);
          delete T.links[lid];
          T.gen[lid] = (T.gen[lid] || 0) + 1;
          report.deletedRemote++;
        }
      }

      // Lignes liées des deux côtés : qui a changé depuis la dernière synchro ?
      for (const [lid, l] of Object.entries(T.links)) {
        const lo = local.get(lid), re = remote.get(l.uuid);
        if (!lo || !re) continue;
        if (re.unknown) { report.skipped.push(`${re.label} : membre inconnu`); continue; }
        const ln = localNorm(lo), rn = norm(re);
        if (ln === rn) { l.h = ln; l.id = re.id; continue; }
        const localChanged = ln !== l.h, remoteChanged = rn !== l.h;
        // Tricount gagne pour les dépenses (c'est la caisse) ; l'appli gagne pour les tournées (le prix et les
        // buveurs se règlent dans l'onglet Génépi).
        if (lo.kind === 'expense' && (remoteChanged || !localChanged)) {
          replaceLocal(commit, lo, re, lid);
          l.h = rn; l.id = re.id;
          report.updatedLocal++;
        } else {
          const body = entryBody(lo, map, currency, l.uuid);
          delete body.uuid;
          await call('PUT', `/v1/user/${session.userId}/registry/${reg.id}/registry-entry/${re.id}`, body);
          l.h = ln;
          report.updatedRemote++;
        }
      }

      // Entrées Tricount sans lien : on retrouve une ligne de l'appli par son UUID déterministe, sinon on importe.
      const byDetUuid = new Map([...local.keys()].map((lid) => [detUuid(lid), lid]));
      for (const re of remote.values()) {
        if (linkByUuid.has(re.uuid) && T.links[linkByUuid.get(re.uuid)]?.uuid === re.uuid) continue;
        if (Object.values(T.links).some((l) => l.uuid === re.uuid)) continue;
        if (T.forgotten[re.uuid]) continue; // liée à une ligne effacée par la remise à zéro : laissée dans Tricount
        const own = byDetUuid.get(re.uuid);
        if (own && local.has(own) && !T.links[own]) { T.links[own] = { uuid: re.uuid, id: re.id, h: norm(re), kind: local.get(own).kind }; continue; }
        if (re.unknown) { report.skipped.push(`${re.label || re.uuid} : membre Tricount inconnu`); continue; }
        if (re.otherCurrency) { report.skipped.push(`${re.label} : autre devise`); continue; }
        if (re.income) { report.skipped.push(`${re.label} : entrée d'argent (pas gérée)`); continue; }
        const lid = 'tc-' + re.uuid;
        if (local.has(lid)) { T.links[lid] = { uuid: re.uuid, id: re.id, h: localNorm(local.get(lid)), kind: 'expense' }; continue; }
        commit({ opId: `tc-add-${re.uuid}-${Date.now()}`, type: 'expense.add', data: expenseFrom(re, lid) });
        T.links[lid] = { uuid: re.uuid, id: re.id, h: norm(re), kind: 'expense' };
        report.imported++;
      }

      // Lignes de l'appli sans lien : on les crée dans Tricount.
      for (const [lid, lo] of local) {
        if (T.links[lid] || T.ignored[lid] || lid.startsWith('tc-')) continue;
        if (!map.toMember[lo.payer] || !(lo.amount > 0)) { report.skipped.push(`${lo.label || lid} : payeur inconnu ou montant nul`); continue; }
        const alloc = allocOf(lo);
        if (!Object.keys(alloc).length || Object.keys(alloc).some((u) => !map.toMember[u])) { report.skipped.push(`${lo.label || lid} : personnes inconnues`); continue; }
        const uuid = detUuid(lid);
        if (remote.has(uuid)) continue; // déjà là (traité plus haut)
        const r = await call('POST', `/v1/user/${session.userId}/registry/${reg.id}/registry-entry`, entryBody(lo, map, currency, uuid));
        const id = (r.Response || []).find((x) => x.Id)?.Id?.id || null;
        T.links[lid] = { uuid, id, h: localNorm(lo), kind: lo.kind };
        createdNow.push(lid);
        report.created++;
        save();
      }

      // Contrôle d'intégrité : on relit Tricount et on compare les soldes au centime.
      const changedRemote = report.created + report.updatedRemote + report.deletedRemote;
      const reg2 = changedRemote ? await fetchGroup() : reg;
      const present = new Set((reg2.all_registry_entry || []).map((x) => (x.RegistryEntry || Object.values(x)[0])?.uuid));
      for (const lid of createdNow) {
        if (present.has(T.links[lid]?.uuid)) continue;
        // Acceptée mais invisible (UUID déjà utilisé par une entrée supprimée) : nouvelle génération au prochain passage.
        delete T.links[lid];
        T.gen[lid] = (T.gen[lid] || 0) + 1;
        report.created--;
        report.retry = true;
        report.warnings.push(`« ${local.get(lid)?.label || lid} » pas visible dans Tricount après envoi : renvoyée au prochain passage`);
      }
      const net = {}, netApp = {};
      for (const u of users) { net[u.id] = 0; netApp[u.id] = 0; }
      for (const x of reg2.all_registry_entry || []) {
        const e = readEntry(x.RegistryEntry || Object.values(x)[0], map, currency);
        if (!e || e.unknown || e.otherCurrency || e.income || T.forgotten[e.uuid]) continue;
        net[e.payer] += e.amount;
        for (const [u, c] of Object.entries(e.alloc)) net[u] -= c;
      }
      for (const r of ledger(getState())) {
        if (T.ignored[r.id] || !(r.amount > 0) || !netApp.hasOwnProperty(r.payer)) continue;
        const alloc = allocOf(r);
        if (Object.keys(alloc).some((u) => !netApp.hasOwnProperty(u))) continue;
        netApp[r.payer] += cents(r.amount);
        for (const [u, c] of Object.entries(alloc)) netApp[u] -= c;
      }
      const diffs = users.filter((u) => net[u.id] !== netApp[u.id]).map((u) => `${u.name} : appli ${eur(netApp[u.id])} € / Tricount ${eur(net[u.id])} €`);
      report.balance = Object.fromEntries(users.map((u) => [u.id, eur(net[u.id])]));
      report.integrity = diffs.length ? 'écart' : 'ok';
      if (diffs.length) report.warnings.push('Soldes différents : ' + diffs.join(' ; '));

      T.lastRun = Date.now(); T.ok = !diffs.length && !report.duplicates.length; T.error = null; T.report = report;
      save();
      const n = report.created + report.imported + report.updatedLocal + report.updatedRemote + report.deletedLocal + report.deletedRemote;
      if (n || report.warnings.length) log(`tricount : ${report.imported} importée(s), ${report.created} créée(s), ${report.updatedLocal + report.updatedRemote} modifiée(s), ${report.deletedLocal + report.deletedRemote} supprimée(s), intégrité ${report.integrity}${report.warnings.length ? ' · ' + report.warnings.join(' · ') : ''}`);
      return report;
    } catch (e) {
      T.lastRun = Date.now(); T.ok = false; T.error = e.message; T.report = report;
      save();
      log('tricount', e.message);
      return report;
    }
  }

  function expenseFrom(re, lid) {
    const shares = Object.fromEntries(Object.entries(re.alloc).map(([u, c]) => [u, c / 100]));
    return { id: lid, date: re.date, amount: re.amount / 100, cat: re.cat, payer: re.payer, for: Object.keys(shares), shares, label: re.label, by: 'tricount', source: 'tricount', ts: Date.now(), ...(re.transfer ? { transfer: true } : {}) };
  }
  function replaceLocal(commit, lo, re, lid) {
    const t = Date.now();
    const e = expenseFrom(re, lid);
    if (CAT_TO_TC[lo.cat] === re.tcCat) e.cat = lo.cat; // même catégorie côté Tricount : on garde la plus précise
    if (!lo.source) delete e.source; // saisie dans l'appli, modifiée dans Tricount
    if (lo.by) e.by = lo.by;
    if (lo.ts) e.ts = lo.ts;
    commit({ opId: `tc-upd-del-${lid}-${t}`, type: 'expense.del', data: { id: lid, by: 'tricount' } });
    commit({ opId: `tc-upd-add-${lid}-${t}`, type: 'expense.add', data: e });
  }

  // Suppressions en masse en attente : l'admin valide (on supprime des deux côtés) ou refuse (on garde tout :
  // ce qui a disparu de l'appli revient depuis Tricount, ce qui a disparu de Tricount reste dans l'appli sans
  // être renvoyé).
  function dismissDeletes(meta) {
    const T = meta.tricount, P = T?.pendingDeletes;
    if (!P) return false;
    for (const lid of P.remoteIds || []) delete T.links[lid];
    for (const lid of P.localIds || []) { delete T.links[lid]; T.ignored[lid] = 1; }
    T.pendingDeletes = null;
    return true;
  }

  // Remise à zéro de l'appli : les lignes effacées ne sont PAS effacées dans Tricount (c'est la caisse) ni
  // réimportées ; elles sont simplement oubliées (et sorties du contrôle des soldes).
  function forgetMissing(meta, liveIds) {
    const T = meta.tricount;
    if (!T?.links) return 0;
    T.forgotten ||= {};
    let n = 0;
    for (const [lid, l] of Object.entries(T.links)) {
      if (liveIds.has(lid)) continue;
      T.forgotten[l.uuid] = 1;
      delete T.links[lid];
      n++;
    }
    T.pendingDeletes = null;
    return n;
  }

  function status(meta) {
    const T = meta.tricount || {};
    const P = T.pendingDeletes;
    return { enabled, configured: !!token, pollSec: tc.pollSec || 300, lastRun: T.lastRun || null, ok: T.ok ?? null, error: T.error || null, links: Object.keys(T.links || {}).length, forgotten: Object.keys(T.forgotten || {}).length, ignored: Object.keys(T.ignored || {}).length, pendingDeletes: P ? { local: P.local, remote: P.remote, at: P.at } : null, report: T.report || null };
  }

  return { enabled, sync, status, dismissDeletes, forgetMissing, pollMs: Math.max(60, Number(tc.pollSec || 300)) * 1000 };
}

// Webcams Skaping de Valfréjus : le serveur récupère la dernière photo de chaque caméra et la garde en cache.
// Punta Bagna (la caméra principale) garde aussi l'historique du jour et de la veille, pour le défilé dans l'onglet Webcam.
// Les images restent sur le serveur (data/webcam/) et ne sont servies qu'aux membres connectés.
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_CAMS = [
  { id: 'puntabagna', name: 'Punta Bagna', alt: 2737, page: 'https://www.skaping.com/valfrejus/puntabagna', history: true },
  { id: 'arrondaz', name: "Plateau d'Arrondaz", alt: 2222, page: 'https://www.skaping.com/valfrejus/arrondaz' },
  { id: 'petit-vallon', name: 'Petit Vallon', alt: 2033, page: 'https://www.skaping.com/valfrejus/petit-vallon' },
  { id: 'tc-arrondaz', name: 'Départ télécabine', alt: 1550, page: 'https://www.skaping.com/valfrejus/tc-arrondaz' }
];
const KEEP_DAYS = 2; // aujourd'hui + hier
const UA = 'Mozilla/5.0 (compatible; GenepiOps/1.0)';

// Adresse de la dernière photo, lue dans la page de la caméra (balise og:image) :
// …/valfrejus_puntabagna/2026/12/14/large/08-00.jpg (Punta Bagna) ou …/valfrejus/arrondaz/2026/12/17/19-56.jpg
// (les autres caméras : pas de dossier « large »).
export function latestImageUrl(html) {
  const og = /<meta[^>]+(?:property|name)=["'](?:og|twitter):image["'][^>]*content=["']([^"']+)["']/i.exec(html)
    || /<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og|twitter):image["']/i.exec(html);
  const url = og?.[1] || /https:\/\/[^"'\s]+\/\d{4}\/\d{2}\/\d{2}\/(?:large\/)?\d{2}-\d{2}\.jpg/.exec(html)?.[0];
  if (!url) return null;
  const m = /\/(\d{4})\/(\d{2})\/(\d{2})\/(?:large\/)?(\d{2})-(\d{2})\.jpg/.exec(url);
  return { url, date: m ? `${m[1]}-${m[2]}-${m[3]}` : null, time: m ? `${m[4]}:${m[5]}` : null };
}

export function createWebcams({ dataDir, cams = DEFAULT_CAMS, log, fetchImpl = fetch }) {
  const DIR = path.join(dataDir, 'webcam');
  const state = {}; // id -> { date, time, file, checked, error }
  const fileOf = (id, date, time) => path.join(DIR, id, date, time.replace(':', '-') + '.jpg');

  async function refresh(cam) {
    const s = (state[cam.id] ||= {});
    s.checked = Date.now();
    try {
      const r = await fetchImpl(cam.page, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error('page ' + r.status);
      const img = latestImageUrl(await r.text());
      if (!img?.date) throw new Error('photo introuvable dans la page');
      const fp = fileOf(cam.id, img.date, img.time);
      if (!fs.existsSync(fp)) {
        const ir = await fetchImpl(img.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
        if (!ir.ok) throw new Error('photo ' + ir.status);
        const buf = Buffer.from(await ir.arrayBuffer());
        await fs.promises.mkdir(path.dirname(fp), { recursive: true });
        await fs.promises.writeFile(fp + '.tmp', buf);
        await fs.promises.rename(fp + '.tmp', fp);
        if (!cam.history) prune(cam.id, fp); // caméras secondaires : seulement la dernière photo
      }
      Object.assign(s, { date: img.date, time: img.time, file: fp, error: null });
    } catch (e) {
      s.error = e.message;
      log('webcam', cam.id, e.message);
    }
  }

  // Supprime les vieux jours (ou, pour une caméra sans historique, tout sauf la photo gardée).
  function prune(id, keep) {
    const base = path.join(DIR, id);
    let days = [];
    try { days = fs.readdirSync(base).sort(); } catch { return; }
    const old = keep ? days : days.slice(0, Math.max(0, days.length - KEEP_DAYS));
    for (const d of old) {
      for (const f of fs.readdirSync(path.join(base, d))) {
        const fp = path.join(base, d, f);
        if (fp !== keep) fs.rmSync(fp, { force: true });
      }
      try { fs.rmdirSync(path.join(base, d)); } catch {}
    }
  }

  // Au démarrage : reprend la dernière photo déjà sur disque.
  for (const cam of cams) {
    try {
      const base = path.join(DIR, cam.id);
      const day = fs.readdirSync(base).sort().at(-1);
      const file = fs.readdirSync(path.join(base, day)).filter((f) => f.endsWith('.jpg')).sort().at(-1);
      if (file) state[cam.id] = { date: day, time: file.slice(0, 5).replace('-', ':'), file: path.join(base, day, file), checked: 0 };
    } catch {}
  }

  return {
    cams,
    // Toutes les caméras toutes les 10 min (la photo n'est téléchargée que si elle a changé) : une caméra a toujours
    // une photo à montrer, même si personne ne l'a ouverte avant.
    async tick() {
      const main = cams.find((c) => c.history) || cams[0];
      await Promise.all(cams.map((c) => refresh(c)));
      prune(main.id);
    },
    async ensureFresh(id) {
      const cam = cams.find((c) => c.id === id);
      if (cam && Date.now() - (state[id]?.checked || 0) > 10 * 60e3) await refresh(cam);
    },
    info() {
      const out = { cams: cams.map(({ id, name, alt, page, history }) => ({ id, name, alt, page, history: !!history, ...pick(state[id]) })) };
      const main = cams.find((c) => c.history);
      if (main) {
        const base = path.join(DIR, main.id);
        const hist = [];
        try {
          for (const d of fs.readdirSync(base).sort()) for (const f of fs.readdirSync(path.join(base, d)).filter((x) => x.endsWith('.jpg')).sort()) hist.push({ date: d, time: f.slice(0, 5).replace('-', ':') });
        } catch {}
        out.history = hist;
      }
      return out;
    },
    // Chemin d'une photo : 'latest' ou une date + heure de l'historique.
    file(id, date, time) {
      if (!cams.some((c) => c.id === id)) return null;
      if (!date) return state[id]?.file || null;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
      return fileOf(id, date, time);
    }
  };
}
const pick = (s) => (s ? { date: s.date || null, time: s.time || null, error: s.error || null } : { date: null, time: null, error: null });

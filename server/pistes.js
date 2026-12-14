// État des pistes et des remontées de Valfréjus, et horaires du jour (pour le compte à rebours de l'onglet Pistes).
// Sources, dans l'ordre :
//   1. la carte interactive Lumiplan/Lumiplay (JSON : état, horaires réels, attente), si on connaît son identifiant
//      (config "pistes.mapId", sinon recherché dans le bulletin) ;
//   2. le bulletin neige Lumiplan de la station (HTML), celui affiché par valfrejus.com.
// Horaires : ceux de la station (valfrejus.ski, « Infos utiles hiver »), remplaçables dans la config ("pistes.periods").

export const DEFAULT_PERIODS = [
  // 19/12/26 au 06/02/27 : 9 h à 16 h 15, dernière montée télécabine 16 h, dernière descente 16 h 30.
  { from: '2026-12-19', until: '2027-02-06', open: '09:00', close: '16:15', gondolaUp: '16:00', gondolaDown: '16:30' },
  // 07/02/27 au 09/04/27 : 9 h à 16 h 45, dernière montée télécabine 16 h 30, dernière descente 17 h.
  { from: '2027-02-07', until: '2027-04-09', open: '09:00', close: '16:45', gondolaUp: '16:30', gondolaDown: '17:00' }
];
const BULLETIN = (station, url) => url || `https://bulletinv3.lumiplan.pro/bulletin.php?station=${station}&lang=fr&isSoir=false`;
const MAP_API = 'https://lumiplay.link/interactive-map-services/public/map';
const UA = 'Mozilla/5.0 (compatible; GenepiOps/1.0)';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// Statuts Lumiplan -> les nôtres.
export function normStatus(s) {
  const x = String(s || '').toLowerCase();
  if (/^(open|opened|ouvert)/.test(x)) return 'open';
  if (/out_of_period|out_period|hors/.test(x)) return 'season';
  if (/forecast|prevision|prévision|planned|scheduled|delayed|on_hold|soon/.test(x)) return 'soon';
  if (/clos|ferm/.test(x)) return 'closed';
  return x ? 'unknown' : 'unknown';
}
const LIFT_KIND = (t) => {
  const x = String(t || '').toUpperCase();
  if (/GONDOLA|CABIN|TRAM|FUNI|TELECABINE/.test(x)) return 'gondola';
  if (/CHAIR|TELESIEGE/.test(x)) return 'chair';
  if (/SURFACE|ROPE|DRAG|TELESKI|CARPET|TAPIS/.test(x)) return 'drag';
  return 'other';
};
const LEVEL = (t) => {
  const x = String(t || '').toLowerCase();
  if (/green|vert/.test(x)) return 'green';
  if (/blue|bleu/.test(x)) return 'blue';
  if (/red|rouge/.test(x)) return 'red';
  if (/black|noir/.test(x)) return 'black';
  return null;
};
// "09:00 - 16:15", "9h00-16h15"… -> { open: '09:00', close: '16:15' }
export function parseHours(s) {
  const m = String(s || '').match(/(\d{1,2})\s*[h:]\s*(\d{2})?\D+(\d{1,2})\s*[h:]\s*(\d{2})?/i);
  if (!m) return null;
  const f = (h, mn) => `${String(h).padStart(2, '0')}:${mn || '00'}`;
  return { open: f(m[1], m[2]), close: f(m[3], m[4]) };
}
const decode = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const title = (s) => s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const ABBR = /^(Tc|Ts|Tsd|Tsf|Tk|Tph|Tpf|Tlc|Tpe)\b/;
const nice = (s) => title(s).replace(ABBR, (m) => m.toUpperCase());

// Bulletin HTML (bulletinv3.lumiplan.pro) : un bloc ".POI_info" par remontée ou piste, avec
//   <img src="image/type/GONDOLA.svg" class="img_type"> … <span class="nom">TC …</span> <div class="heure"><span>09:00</span>…<span>16:15</span></div>
//   … <img src="image/etats/lp_runway_trail_opened.svg" class="img_status">
const LIFT_TYPES = /^(TRAM|GONDOLA|CABLE_CAR|FUNICULAR|CHAIRLIFT|DETACHABLE_CHAIRLIFT|SURFACE_LIFT|ROPE_TOW|MAGIC_CARPET|TELE\w*)$/;
const TRAIL_TYPES = /^(DOWNHILL_SKIING|SNOWPARK|BOARDERCROSS)/;
const to24 = (t) => {
  const m = /(\d{1,2})[:h](\d{2})\s*(AM|PM)?/i.exec(t || '');
  if (!m) return null;
  let hr = Number(m[1]);
  if (m[3]) hr = (hr % 12) + (/PM/i.test(m[3]) ? 12 : 0);
  return `${String(hr).padStart(2, '0')}:${m[2]}`;
};
export function parseBulletin(html) {
  const lifts = [], trails = [];
  for (const block of html.split(/<div class=["']POI_info["']>/i).slice(1)) {
    const type = /image\/type\/([A-Z_]+)\.svg/.exec(block)?.[1] || '';
    const st = /lp_runway_trail_(\w+)\.svg/.exec(block)?.[1];
    const name = /class=["']nom["'][^>]*>([^<]+)/.exec(block)?.[1];
    if (!st || !name) continue;
    const times = /class=["']heure["']>([\s\S]*?)<\/div>/.exec(block)?.[1].match(/\d{1,2}[:h]\d{2}\s*(?:AM|PM)?/gi) || [];
    const hours = times.length >= 2 ? { open: to24(times[0]), close: to24(times[1]) } : null;
    const item = { name: nice(decode(name)), status: normStatus(st), hours };
    if (LIFT_TYPES.test(type)) lifts.push({ ...item, kind: LIFT_KIND(type) });
    else if (TRAIL_TYPES.test(type)) trails.push({ ...item, level: LEVEL(type.split('_').pop()) });
  }
  const at = /(?:Mise? à jour|Update)[^<]{0,60}/i.exec(html)?.[0]?.trim() || null;
  return { lifts: dedupe(lifts), trails: dedupe(trails), at };
}
const dedupe = (list) => { const seen = new Set(); return list.filter((x) => !seen.has(x.name) && seen.add(x.name)); };

// Carte interactive (JSON) : données fixes (nom, type, niveau) + dynamiques (état, horaires réels, attente).
export function parseMap(stat, dyn) {
  const items = (stat?.items || stat || []).map((x) => x.data || x);
  const live = new Map((dyn?.items || dyn || []).map((x) => [String(x.id ?? x.data?.id), x.data || x]));
  const lifts = [], trails = [];
  for (const it of items) {
    const d = live.get(String(it.id)) || {};
    const base = { name: it.name, status: normStatus(d.openingStatus), hours: parseHours(d.openingTimesReal) || parseHours(it.openingTimesTheoretic), waiting: Number.isFinite(d.waiting) ? d.waiting : null, message: d.message?.content || null };
    if (it.type === 'LIFT') lifts.push({ ...base, kind: LIFT_KIND(it.liftType) });
    else if (it.type === 'TRAIL') trails.push({ ...base, level: LEVEL(it.trailLevel) });
  }
  return { lifts, trails, at: null };
}

export function createPistes({ cfg = {}, log, fetchImpl = fetch }) {
  const station = cfg.station || 'valfrejus';
  const periods = cfg.periods || DEFAULT_PERIODS;
  let mapId = cfg.mapId || null;
  let data = { lifts: [], trails: [], source: null, updated: 0, error: null };
  let checked = 0;

  const get = async (url, type = 'text') => {
    const r = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: type === 'json' ? 'application/json' : 'text/html' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`${new URL(url).hostname} ${r.status}`);
    return type === 'json' ? r.json() : r.text();
  };

  async function refresh() {
    checked = Date.now();
    const errors = [];
    let html = null;
    if (!mapId) {
      try { html = await get(BULLETIN(station, cfg.bulletinUrl)); mapId = UUID.exec(/interactive-map[^"']*/i.exec(html)?.[0] || '')?.[0] || null; }
      catch (e) { errors.push('bulletin : ' + e.message); }
    }
    if (mapId) {
      try {
        const [stat, dyn] = await Promise.all([get(`${MAP_API}/${mapId}/staticPoiData?lang=fr`, 'json'), get(`${MAP_API}/${mapId}/dynamicPoiData?lang=fr`, 'json')]);
        const r = parseMap(stat, dyn);
        if (r.lifts.length) { data = { ...r, source: 'lumiplay', updated: Date.now(), error: null }; return; }
        errors.push('carte interactive : aucune remontée');
      } catch (e) { errors.push('carte interactive : ' + e.message); }
    }
    try {
      html ||= await get(BULLETIN(station, cfg.bulletinUrl));
      const r = parseBulletin(html);
      if (r.lifts.length || r.trails.length) { data = { ...r, source: 'bulletin', updated: Date.now(), error: null }; return; }
      errors.push('bulletin : format non reconnu');
    } catch (e) { if (!errors.some((x) => x.startsWith('bulletin'))) errors.push('bulletin : ' + e.message); }
    data = { ...data, error: errors.join(' · ') };
    log('pistes', data.error);
  }

  const periodOf = (date) => periods.find((p) => date >= p.from && date <= p.until) || null;
  return {
    refresh,
    async ensureFresh() { if (Date.now() - checked > 5 * 60e3) await refresh(); },
    info(date) {
      const p = periodOf(date);
      const next = p ? null : periods.find((x) => x.from > date) || null;
      return {
        ...data,
        schedule: p ? { open: p.open, close: p.close, gondolaUp: p.gondolaUp, gondolaDown: p.gondolaDown } : null,
        season: { from: periods[0]?.from || null, until: periods.at(-1)?.until || null, next: next?.from || null },
        liveUrl: cfg.liveUrl || `https://lumiplay.link/interactive-map/${station}/fr`
      };
    }
  };
}

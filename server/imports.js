// Import de traces d'autres applis (1.16) : Strava, Garmin, Google Maps Timeline, applis de ski…
//
// Pas d'API : depuis fin 2024, le contrat d'API de Strava interdit d'afficher les données d'un utilisateur à
// d'autres utilisateurs (exactement ce que font les classements de la bande). On passe donc par les fichiers que
// chacun exporte lui-même de son appli : GPX, TCX, FIT, KML, Timeline Google (JSON), éventuellement compressés (.gz).
// Le serveur en tire les mêmes stats que le radar (km, dénivelé, altitude max, temps de ski), jour par jour.
import zlib from 'node:zlib';

// ---------- Formats texte ----------
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1];
const inner = (xml, name) => xml.match(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'i'))?.[1]?.trim();
const ms = (t) => { const v = Date.parse(t); return Number.isFinite(v) ? v : null; };

function parseGpx(xml) {
  const pts = [];
  for (const m of xml.matchAll(/<(?:\w+:)?trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?trkpt>)/gi)) {
    const lat = Number(attr(m[1], 'lat')), lon = Number(attr(m[1], 'lon'));
    const body = m[2] || '';
    const ts = ms(inner(body, 'time'));
    const ele = inner(body, 'ele');
    if (Number.isFinite(lat) && Number.isFinite(lon) && ts) pts.push({ lat, lon, alt: ele != null ? Number(ele) : null, ts });
  }
  const creator = attr(xml.match(/<gpx\b[^>]*>/i)?.[0] || '', 'creator') || '';
  return { points: pts, source: sourceName(creator) || 'GPX' };
}

function parseTcx(xml) {
  const pts = [];
  for (const m of xml.matchAll(/<(?:\w+:)?Trackpoint\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Trackpoint>/gi)) {
    const b = m[1];
    const lat = Number(inner(b, 'LatitudeDegrees')), lon = Number(inner(b, 'LongitudeDegrees'));
    const ts = ms(inner(b, 'Time'));
    const alt = inner(b, 'AltitudeMeters');
    if (Number.isFinite(lat) && Number.isFinite(lon) && ts) pts.push({ lat, lon, alt: alt != null ? Number(alt) : null, ts });
  }
  const creator = inner(inner(xml, 'Creator') || '', 'Name') || '';
  return { points: pts, source: sourceName(creator) || 'TCX' };
}

function parseKml(xml) {
  // Traces horodatées (gx:Track : <when> + <gx:coord>lon lat alt</gx:coord>), comme celles de Google Earth/My Tracks.
  const pts = [];
  for (const t of xml.matchAll(/<gx:Track\b[^>]*>([\s\S]*?)<\/gx:Track>/gi)) {
    const whens = [...t[1].matchAll(/<when>([^<]+)<\/when>/gi)].map((x) => ms(x[1]));
    const coords = [...t[1].matchAll(/<gx:coord>([^<]+)<\/gx:coord>/gi)].map((x) => x[1].trim().split(/\s+/).map(Number));
    for (let i = 0; i < Math.min(whens.length, coords.length); i++) {
      const [lon, lat, alt] = coords[i];
      if (whens[i] && Number.isFinite(lat) && Number.isFinite(lon)) pts.push({ lat, lon, alt: Number.isFinite(alt) ? alt : null, ts: whens[i] });
    }
  }
  return { points: pts, source: 'KML' };
}

// Google Maps Timeline, tous formats connus : export du téléphone (semanticSegments / rawSignals, coordonnées
// « 45.17°, 6.65° »), export iPhone (timelinePath avec « geo:45.17,6.65 » et décalage en minutes), Takeout
// Records.json (latitudeE7) et Semantic Location History (timelineObjects). On parcourt tout le JSON.
function parseGoogle(json) {
  const pts = [];
  const coord = (s) => {
    const m = String(s).match(/(-?\d+(?:\.\d+)?)\s*°?\s*,\s*(-?\d+(?:\.\d+)?)/);
    return m ? [Number(m[1]), Number(m[2])] : null;
  };
  const walk = (o, start) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { for (const x of o) walk(x, start); return; }
    const st = ms(o.startTime || o.startTimestamp) || (o.startTimestampMs ? Number(o.startTimestampMs) : null) || start;
    // Point brut
    let lat = null, lon = null;
    if (o.latitudeE7 != null && o.longitudeE7 != null) { lat = o.latitudeE7 / 1e7; lon = o.longitudeE7 / 1e7; }
    else if (o.latE7 != null && o.lngE7 != null) { lat = o.latE7 / 1e7; lon = o.lngE7 / 1e7; }
    else { const c = coord(o.point ?? o.latLng ?? o.LatLng ?? ''); if (c) [lat, lon] = c; }
    if (lat != null) {
      let ts = ms(o.time || o.timestamp) || (o.timestampMs ? Number(o.timestampMs) : null);
      if (!ts && o.durationMinutesOffsetFromStartTime != null && start) ts = start + Number(o.durationMinutesOffsetFromStartTime) * 60e3;
      const alt = o.altitude ?? o.altitudeMeters ?? null;
      if (ts && Number.isFinite(lat) && Number.isFinite(lon) && !(o.accuracy > 150 || o.accuracyMeters > 150)) pts.push({ lat, lon, alt: alt != null ? Number(alt) : null, ts, acc: o.accuracy ?? o.accuracyMeters ?? null });
    }
    for (const v of Object.values(o)) if (v && typeof v === 'object') walk(v, st);
  };
  walk(json, null);
  return { points: pts, source: 'Google Maps' };
}

// ---------- FIT (Garmin, Wahoo, Coros, Suunto, export d'origine Strava) ----------
// Décodeur minimal : on ne lit que les messages « record » (n°20) : position, altitude, heure.
const FIT_EPOCH = 631065600; // 31/12/1989 00:00 UTC, en secondes Unix
function parseFit(buf) {
  const hsize = buf[0];
  if (buf.toString('ascii', 8, 12) !== '.FIT') throw new Error('fichier FIT illisible');
  const dataEnd = Math.min(buf.length, hsize + buf.readUInt32LE(4));
  const defs = {};
  const pts = [];
  let pos = hsize, lastTs = 0;
  let manufacturer = null;
  const read = (size, base, little, at) => {
    const t = base & 0x1f;
    if (size === 1) return buf[at];
    if (size === 2) return t === 0x03 ? (little ? buf.readInt16LE(at) : buf.readInt16BE(at)) : (little ? buf.readUInt16LE(at) : buf.readUInt16BE(at));
    if (size === 4) return t === 0x05 ? (little ? buf.readInt32LE(at) : buf.readInt32BE(at)) : (little ? buf.readUInt32LE(at) : buf.readUInt32BE(at));
    return null;
  };
  while (pos < dataEnd) {
    const head = buf[pos++];
    if (head & 0x80) { // en-tête compressé : message de données avec décalage de temps
      const local = (head >> 5) & 0x03, off = head & 0x1f;
      let ts = (lastTs & ~0x1f) + off;
      if (off < (lastTs & 0x1f)) ts += 0x20;
      lastTs = ts;
      pos = readData(defs[local], pos, ts);
      continue;
    }
    const local = head & 0x0f;
    if (head & 0x40) { // définition
      const little = buf[pos + 1] === 0;
      const global = little ? buf.readUInt16LE(pos + 2) : buf.readUInt16BE(pos + 2);
      const n = buf[pos + 4];
      pos += 5;
      const fields = [];
      for (let i = 0; i < n; i++, pos += 3) fields.push({ num: buf[pos], size: buf[pos + 1], base: buf[pos + 2] });
      let devSize = 0;
      if (head & 0x20) { const nd = buf[pos++]; for (let i = 0; i < nd; i++, pos += 3) devSize += buf[pos + 1]; }
      defs[local] = { little, global, fields, devSize };
    } else {
      pos = readData(defs[local], pos, null);
    }
  }
  function readData(def, at, compressedTs) {
    if (!def) throw new Error('fichier FIT abîmé');
    const v = {};
    let p = at;
    for (const f of def.fields) { v[f.num] = read(f.size, f.base, def.little, p); p += f.size; }
    p += def.devSize;
    if (v[253] != null && v[253] !== 0xffffffff) lastTs = v[253];
    if (def.global === 0 && v[1] != null) manufacturer = v[1]; // file_id
    if (def.global === 20) {
      const ts = v[253] != null && v[253] !== 0xffffffff ? v[253] : compressedTs;
      const la = v[0], lo = v[1];
      if (ts != null && la != null && lo != null && la !== 0x7fffffff && lo !== 0x7fffffff) {
        const altRaw = v[78] != null && v[78] !== 0xffffffff ? v[78] : v[2] != null && v[2] !== 0xffff ? v[2] : null;
        pts.push({ lat: la * (180 / 2 ** 31), lon: lo * (180 / 2 ** 31), alt: altRaw != null ? altRaw / 5 - 500 : null, ts: (ts + FIT_EPOCH) * 1000 });
      }
    }
    return p;
  }
  const brands = { 1: 'Garmin', 23: 'Suunto', 32: 'Wahoo', 255: 'FIT', 265: 'Strava', 294: 'Coros' };
  return { points: pts, source: brands[manufacturer] || 'FIT' };
}

function sourceName(s) {
  const known = ['Strava', 'Garmin', 'Slopes', 'Ski Tracks', 'Suunto', 'Polar', 'Coros', 'Wahoo', 'Komoot', 'Apple', 'Samsung', 'Huawei', 'Fitbit', 'Zepp', 'OsmAnd', 'Runkeeper', 'Decathlon'];
  return known.find((k) => s.toLowerCase().includes(k.toLowerCase())) || (s ? s.slice(0, 30) : null);
}

// Lit n'importe quel fichier pris en charge. Renvoie { source, points: [{lat, lon, alt, ts}] } trié par heure.
export function parseTrack(buf, filename = '') {
  if (buf[0] === 0x1f && buf[1] === 0x8b) { buf = zlib.gunzipSync(buf); filename = filename.replace(/\.gz$/i, ''); }
  if (buf[0] === 0x50 && buf[1] === 0x4b) throw new Error('fichier .zip : décompresse-le et envoie le fichier de l\'activité (.gpx, .fit, .tcx) ou Timeline.json');
  let r;
  if (buf.length > 12 && buf.toString('ascii', 8, 12) === '.FIT') r = parseFit(buf);
  else {
    const text = buf.toString('utf8').replace(/^\ufeff/, '');
    const head = text.slice(0, 2000);
    if (/^\s*[[{]/.test(text)) {
      let json;
      try { json = JSON.parse(text); } catch { throw new Error('JSON illisible'); }
      r = parseGoogle(json);
    } else if (/<gpx\b/i.test(head)) r = parseGpx(text);
    else if (/<TrainingCenterDatabase\b/i.test(head)) r = parseTcx(text);
    else if (/<kml\b/i.test(head)) r = parseKml(text);
    else throw new Error(`format inconnu (${filename || 'fichier'}) : GPX, TCX, FIT, KML ou Timeline Google (JSON)`);
  }
  r.points.sort((a, b) => a.ts - b.ts);
  return r;
}

// Garde un point toutes les 15 s environ (le rythme du radar) : les stats restent comparables entre potes, et le
// dénivelé (compté par marches de plus de 10 m) n'est pas mangé par des points toutes les secondes.
export function thin(points, stepMs = 15000) {
  const out = [];
  for (const p of points) if (!out.length || p.ts - out[out.length - 1].ts >= stepMs) out.push(p);
  return out;
}

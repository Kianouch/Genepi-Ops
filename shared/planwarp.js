// Recalage GPS -> pixel sur un plan des pistes dessiné (panorama en perspective, pas une vraie carte).
// Méthode : transformation affine ajustée aux moindres carrés sur les points de contrôle,
// puis correction locale des écarts par pondération inverse de la distance (passe exactement par chaque point).
// Précision : bonne près des points calibrés, approximative ailleurs.
const R = 6371000;
const toXY = (lat, lon, lat0, lon0) => [((lon - lon0) * Math.PI / 180) * R * Math.cos(lat0 * Math.PI / 180), ((lat - lat0) * Math.PI / 180) * R];

function solve3(A, b) { // élimination de Gauss 3x3
  const m = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    if (Math.abs(m[c][c]) < 1e-12) return null;
    for (let r = 0; r < 3; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k < 4; k++) m[r][k] -= f * m[c][k]; }
  }
  return m.map((r, i) => r[3] / r[i]);
}

export function makeWarp(points) {
  const pts = (points || []).filter((p) => isFinite(p.lat) && isFinite(p.lon) && isFinite(p.x) && isFinite(p.y));
  if (pts.length < 2) return null;
  const lat0 = pts.reduce((s, p) => s + p.lat, 0) / pts.length, lon0 = pts.reduce((s, p) => s + p.lon, 0) / pts.length;
  const g = pts.map((p) => toXY(p.lat, p.lon, lat0, lon0));
  let fx, fy;
  if (pts.length === 2) { // similitude (rotation + échelle) avec 2 points
    const [a, b] = g, [pa, pb] = pts;
    const dg = [b[0] - a[0], b[1] - a[1]], dp = [pb.x - pa.x, pb.y - pa.y];
    const den = dg[0] ** 2 + dg[1] ** 2 || 1;
    const c = (dg[0] * dp[0] + dg[1] * dp[1]) / den, s = (dg[0] * dp[1] - dg[1] * dp[0]) / den;
    fx = (u, v) => pa.x + c * (u - a[0]) - s * (v - a[1]);
    fy = (u, v) => pa.y + s * (u - a[0]) + c * (v - a[1]);
  } else {
    const AtA = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bx = [0, 0, 0], by = [0, 0, 0];
    g.forEach(([u, v], i) => {
      const r = [u, v, 1];
      for (let j = 0; j < 3; j++) { for (let k = 0; k < 3; k++) AtA[j][k] += r[j] * r[k]; bx[j] += r[j] * pts[i].x; by[j] += r[j] * pts[i].y; }
    });
    const cx = solve3(AtA, bx), cy = solve3(AtA, by);
    if (!cx || !cy) return null;
    fx = (u, v) => cx[0] * u + cx[1] * v + cx[2];
    fy = (u, v) => cy[0] * u + cy[1] * v + cy[2];
  }
  const res = g.map(([u, v], i) => [pts[i].x - fx(u, v), pts[i].y - fy(u, v)]);
  return (lat, lon) => {
    const [u, v] = toXY(lat, lon, lat0, lon0);
    let x = fx(u, v), y = fy(u, v);
    if (pts.length > 2) {
      let sw = 0, sx = 0, sy = 0;
      for (let i = 0; i < g.length; i++) {
        const d2 = (u - g[i][0]) ** 2 + (v - g[i][1]) ** 2;
        if (d2 < 1) return { x: pts[i].x, y: pts[i].y };
        const w = 1 / d2; sw += w; sx += w * res[i][0]; sy += w * res[i][1];
      }
      x += sx / sw; y += sy / sw;
    }
    return { x, y };
  };
}

// Points de calibrage actifs : ceux faits sur place/au clavier ; les points de départ (approximatifs)
// ne servent que tant qu'il y a moins de 3 points calibrés.
export function activePoints(seeds, calibrated) {
  const cal = Object.values(calibrated || {});
  return cal.length >= 3 ? cal : [...(seeds || []), ...cal];
}

// Fabrique hors ligne la géométrie du sextant et y cuit l'occlusion ambiante. Aucun modèle externe : tout est calculé
// ici. À relancer seulement pour changer la forme.
//   node scripts/bake-sextant.mjs   ->  src/hero/sextant.bin
// Unités : millimètres. Plan du cadre = XY, face avant = +Z, pivot de l'alidade = origine.
//
// Optique réelle : la lumière arrive de la gauche à une hauteur h, frappe le grand miroir (au pivot), repart vers
// le petit miroir (jambe gauche) et file horizontalement dans la lunette (jambe droite). Le bras tourne de h/2.
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import * as T from "three";
import { mergeGeometries, mergeVertices, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";

const RAD = Math.PI / 180;
const pol = (r, d) => [Math.cos(d * RAD) * r, Math.sin(d * RAD) * r];
export const MAT = { frame: 0, brass: 1, silver: 2, steel: 3, ebony: 4, black: 5 };

// ── Contour du cadre : union lissée de primitives, donc de vrais congés de fonderie ────────────────────────────
const HALF = 34; // demi-ouverture des jambes
const seg = (x, y, ax, ay, bx, by, r0, r1) => {
  const px = x - ax, py = y - ay, dx = bx - ax, dy = by - ay;
  const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - dx * t, py - dy * t) - (r0 + (r1 - r0) * t);
};
const ring = (x, y, cx, cy, R, w) => Math.abs(Math.hypot(x - cx, y - cy) - R) - w;
const arcBand = (x, y, R, w, a0, a1) => {
  const a = Math.atan2(y, x) / RAD, r = Math.hypot(x, y);
  if (a >= a0 && a <= a1) return Math.abs(r - R) - w;
  const [ex, ey] = pol(R, a < a0 && a > -180 + (a1 + 90) ? a0 : Math.abs(a - a0) < Math.abs(a - a1) ? a0 : a1);
  return Math.hypot(x - ex, y - ey) - w;
};
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const LEG_L = pol(154, -90 - HALF), LEG_R = pol(154, -90 + HALF);
const frameSDF = (x, y) => {
  let d = Math.hypot(x, y) - 20;
  d = smin(d, seg(x, y, 0, 0, ...LEG_L, 7.5, 6.2), 9);
  d = smin(d, seg(x, y, 0, 0, ...LEG_R, 7.5, 6.2), 9);
  d = smin(d, ring(x, y, 0, -52.2, 29.2, 3.5), 7);
  d = smin(d, ring(x, y, -31.9, -104.4, 31.9, 3.5), 7);
  d = smin(d, ring(x, y, 31.9, -104.4, 31.9, 3.5), 7);
  return smin(d, arcBand(x, y, 155, 13.5, -90 - 37, -90 + 37), 7);
};

function contours(f, x0, y0, x1, y1, h) {
  const nx = Math.ceil((x1 - x0) / h), ny = Math.ceil((y1 - y0) / h), V = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) V.push(f(x0 + i * h, y0 + j * h));
  const at = (i, j) => V[j * (nx + 1) + i], links = new Map();
  const key = (i, j, e) => (e === 0 ? `${i},${j},h` : e === 1 ? `${i + 1},${j},v` : e === 2 ? `${i},${j + 1},h` : `${i},${j},v`);
  const pts = new Map();
  const pt = (i, j, e) => {
    const k = key(i, j, e); if (pts.has(k)) return k;
    const [a, b] = [[[i, j], [i + 1, j]], [[i + 1, j], [i + 1, j + 1]], [[i, j + 1], [i + 1, j + 1]], [[i, j], [i, j + 1]]][e];
    const va = at(...a), vb = at(...b), t = va / (va - vb);
    pts.set(k, [x0 + (a[0] + (b[0] - a[0]) * t) * h, y0 + (a[1] + (b[1] - a[1]) * t) * h]); return k;
  };
  const link = (a, b) => links.set(a, b);
  const T_ = { 1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]], 5: [[3, 2], [1, 0]], 6: [[0, 2]], 7: [[3, 2]], 8: [[2, 3]], 9: [[2, 0]], 10: [[0, 3], [2, 1]], 11: [[2, 1]], 12: [[1, 3]], 13: [[1, 0]], 14: [[0, 3]] };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = (at(i, j) < 0) | ((at(i + 1, j) < 0) << 1) | ((at(i + 1, j + 1) < 0) << 2) | ((at(i, j + 1) < 0) << 3);
    for (const [a, b] of T_[c] || []) link(pt(i, j, a), pt(i, j, b));
  }
  const loops = [];
  while (links.size) {
    const [s] = links.keys(); let k = s; const L = [];
    while (links.has(k)) { L.push(pts.get(k)); const n = links.get(k); links.delete(k); k = n; }
    if (L.length > 8) loops.push(L);
  }
  // recale chaque point sur l'isoligne, puis simplifie selon la courbure
  return loops.map((L) => {
    const P = L.map(([x, y]) => {
      for (let n = 0; n < 4; n++) {
        const e = 0.05, d = f(x, y), gx = (f(x + e, y) - f(x - e, y)) / (2 * e), gy = (f(x, y + e) - f(x, y - e)) / (2 * e), g = gx * gx + gy * gy || 1;
        x -= (d * gx) / g; y -= (d * gy) / g;
      }
      return [x, y];
    });
    return simplify(P, 0.035);
  });
}
function simplify(P, tol) {
  const keep = new Uint8Array(P.length); const half = P.length >> 1; keep[0] = keep[half] = 1;
  const rec = (a, b) => {
    let m = 0, k = -1; const A = P[a % P.length], B = P[b % P.length], dx = B[0] - A[0], dy = B[1] - A[1], l = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) { const Q = P[i % P.length], d = Math.abs((Q[0] - A[0]) * dy - (Q[1] - A[1]) * dx) / l; if (d > m) { m = d; k = i; } }
    if (m > tol || l > 14) { if (k < 0 || m <= tol) k = (a + b) >> 1; if (k > a && k < b) { keep[k % P.length] = 1; rec(a, k); rec(k, b); } }
  };
  rec(0, half); rec(half, P.length);
  return P.filter((_, i) => keep[i]);
}
const area = (L) => L.reduce((s, p, i) => { const q = L[(i + 1) % L.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

// ── Outils de volume ───────────────────────────────────────────────────────────────────────────────────────────
const parts = { body: [], arm: [], mirrorH: [], mirrorI: [], glass: [], limb: [] };
let M4 = new T.Matrix4();
const place = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) =>
  new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, "ZYX")), new T.Vector3(1, 1, 1));
const basis = (o, ex, ey, ez) => new T.Matrix4().makeBasis(new T.Vector3(...ex), new T.Vector3(...ey), new T.Vector3(...ez)).setPosition(...o);
function put(group, geo, mat, m = null, crease = 32) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== "position" && !(k === "uv" && group === "limb")) g.deleteAttribute(k);
  g = toCreasedNormals(g, crease * RAD);
  // une face plane reste plane : sans cela, le lissage des chanfreins y déborde en éventail
  { const P = g.attributes.position.array, N = g.attributes.normal.array;
    for (let i = 0; i < P.length; i += 9) if (P[i + 2] === P[i + 5] && P[i + 5] === P[i + 8]) { const s = Math.sign((P[i + 3] - P[i]) * (P[i + 7] - P[i + 1]) - (P[i + 4] - P[i + 1]) * (P[i + 6] - P[i])); if (s) for (let k = 0; k < 9; k += 3) { N[i + k] = 0; N[i + k + 1] = 0; N[i + k + 2] = s; } } }
  if (m) {
    g.applyMatrix4(m);
    if (m.determinant() < 0) // repère indirect : on retourne les triangles
      for (const a of Object.values(g.attributes)) for (let i = 0, z = a.itemSize; i < a.count; i += 3) for (let k = 0; k < z; k++) { const u = (i + 1) * z + k, v = (i + 2) * z + k, t = a.array[u]; a.array[u] = a.array[v]; a.array[v] = t; }
  }
  g.applyMatrix4(M4);
  const n = g.attributes.position.count;
  g.setAttribute("mat", new T.BufferAttribute(new Float32Array(n).fill(mat), 1));
  if (!g.attributes.uv) g.setAttribute("uv", new T.BufferAttribute(new Float32Array(n * 2), 2));
  parts[group].push(g);
}
const shapeOf = (loop, holes = []) => { const s = new T.Shape(loop.map((p) => new T.Vector2(...p))); s.holes = holes.map((h) => new T.Path(h.map((p) => new T.Vector2(...p)))); return s; };
const extrude = (shape, z0, z1, bevel = 0.8, seg_ = 2, curve = 24) => {
  const g = new T.ExtrudeGeometry(shape, { depth: z1 - z0 - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: seg_, curveSegments: curve });
  return g.translate(0, 0, z0 + bevel);
};
const rrect = (w, h, r) => { const s = new T.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2); s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5); return s; };
const rbox = (w, h, d, r = 1, b = 0.5) => extrude(rrect(w, h, r), -d / 2, d / 2, b, b > 0.65 ? 2 : 1, b > 0.65 ? 4 : 3);
/** Tour : profil [rayon, z], axe Z ; `c` = chanfrein appliqué à chaque arête. */
function lathe(profile, n = 40, c = 0.45) {
  const P = [];
  profile.forEach(([r, z, s], i) => {
    const a = profile[i - 1], b = profile[i + 1], k = s ?? c;
    if (!a || !b || k === 0) return P.push([r, z]);
    const cut = (q) => { const l = Math.hypot(q[0] - r, q[1] - z), t = Math.min(k, l / 2.2) / l; return [r + (q[0] - r) * t, z + (q[1] - z) * t]; };
    P.push(cut(a), cut(b));
  });
  // le sens du profil décide du côté visible
  if (P.reduce((s, a, i) => { const b = P[(i + 1) % P.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) < 0) P.reverse();
  return new T.LatheGeometry(P.map(([r, z]) => new T.Vector2(Math.max(r, 0.0001), z)), n).rotateX(Math.PI / 2);
}
/** Molette : cylindre denté, axe Z. */
function knurl(r, z0, z1, teeth, depth = 0.55) {
  const s = new T.Shape();
  for (let i = 0; i < teeth * 4; i++) { const a = (i / (teeth * 4)) * Math.PI * 2, q = [0, 1, 1, 0][i % 4] ? r : r - depth; s[i ? "lineTo" : "moveTo"](Math.cos(a) * q, Math.sin(a) * q); }
  return extrude(s, z0, z1, 0.5, 1, 1);
}
/** Vis à tête fendue, tête vers +Z. */
function screw(group, x, y, z, r = 2.6, m = null, mat = MAT.steel, a = 0.6) {
  const s = new T.Shape(); const w = 0.38, n = 9, A = Math.asin(w / r);
  for (const side of [0, 1]) for (let i = 0; i <= n; i++) { const t = side * Math.PI + A + ((Math.PI - 2 * A) * i) / n; s[side || i ? "lineTo" : "moveTo"](Math.cos(t) * r, Math.sin(t) * r + 0); }
  // deux demi-lunes séparées par la fente
  for (const side of [0, 1]) { const h = new T.Shape(); for (let i = 0; i <= n; i++) { const t = side * Math.PI + A + ((Math.PI - 2 * A) * i) / n; h[i ? "lineTo" : "moveTo"](Math.cos(t) * r, Math.sin(t) * r); } const g = extrude(h, 0, 1.3, 0.35, 1, 1).rotateZ(a + x); put(group, g, mat, (m ? m.clone() : new T.Matrix4()).multiply(place(x, y, z))); }
  put(group, lathe([[0, 0], [r - 0.1, 0], [r - 0.1, 0.55], [0, 0.55]], 18, 0), mat, (m ? m.clone() : new T.Matrix4()).multiply(place(x, y, z)));
}

// ── Cadre à trois cercles ──────────────────────────────────────────────────────────────────────────────────────
const loops = contours(frameSDF, -140, -185, 140, 35, 1).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
put("body", extrude(shapeOf(loops[0], loops.slice(1)), -4, 4, 1.1, 2), MAT.frame, null, 38);

// Limbe : bande d'argent rapportée, plus crémaillère sur la tranche
const A0 = -90 - 35.5, A1 = -90 + 35.5;
{
  const n = 72, p = [], uv = [], ix = [], prof = [[147.2, 4], [147.6, 4.7], [165.6, 4.7], [166, 4]];
  for (let i = 0; i <= n; i++) { const a = A0 + ((A1 - A0) * i) / n; prof.forEach(([r, z]) => { p.push(...pol(r, a), z); uv.push(i / n, (r - 147.2) / 18.8); }); }
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { const a = i * 4 + j, b = a + 4; ix.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
  put("limb", g, MAT.silver, null, 25);
  const teeth = 142, s = new T.Shape(), a0 = -90 - 36.5, a1 = -90 + 36.5;
  for (let i = 0; i <= teeth; i++) { const a = a0 + ((a1 - a0) * i) / teeth, d = (a1 - a0) / teeth; const q = [[168, a], [170, a + d * 0.28], [170, a + d * 0.55], [168, a + d * 0.83]]; q.forEach(([r, t], k) => s[i || k ? "lineTo" : "moveTo"](...pol(r, Math.min(t, a1)))); }
  for (let i = 40; i >= 0; i--) s.lineTo(...pol(166.5, a0 + ((a1 - a0) * i) / 40));
  put("body", extrude(s, -2.2, 2.2, 0, 1), MAT.brass, null, 20);
}
for (const a of [-90 - 33.5, -90 - 12, -90 + 12, -90 + 33.5]) screw("body", ...pol(144.3, a), 4, 1.7);

// ── Géométrie optique ──────────────────────────────────────────────────────────────────────────────────────────
const [Hx, Hy] = [-88 * Math.sin(HALF * RAD), -88 * Math.cos(HALF * RAD)];
const ZA = 33; // hauteur de l'axe optique au-dessus du cadre
const hl = Math.hypot(Hx, Hy), dh = [Hx / hl, Hy / hl];
const nl = Math.hypot(1 - dh[0], -dh[1]), nh = [(1 - dh[0]) / nl, -dh[1] / nl]; // normale du petit miroir

// Petit miroir : cadre arrondi, glace à demi étamée
{
  const m = basis([Hx, Hy, ZA], [0, 0, 1], [nh[1], -nh[0], 0].map((v) => -v), [nh[0], nh[1], 0]);
  const outer = rrect(47, 41, 9), inner = rrect(39.5, 33.5, 6); outer.holes = [new T.Path(inner.getPoints(8).reverse())];
  put("body", extrude(outer, -3.2, 2.6, 0.7, 2, 8), MAT.brass, m);
  put("mirrorH", extrude(rrect(40, 34, 6), -1, 0.6, 0.2, 1, 8), 0, m);
  for (const [x, y] of [[-20.6, -14], [-20.6, 14], [21, 0]]) screw("body", x, y, 2.4, 1.5, m);
  // équerre et sabot sur la jambe
  put("body", rbox(17, 25, 5.4, 2, 0.7), MAT.brass, place(Hx, Hy, 6.4, 0, 0, Math.atan2(nh[1], nh[0])));
  put("body", rbox(5, 23, 9, 1.4, 0.6), MAT.brass, place(Hx - nh[0] * 2.6, Hy - nh[1] * 2.6, 9.5, 0, 0, Math.atan2(nh[1], nh[0])));
  const t = [-nh[1], nh[0]]; for (const k of [-8.4, 8.4]) screw("body", Hx + nh[0] * 5 + t[0] * k, Hy + nh[1] * 5 + t[1] * k, 9, 2.1);
  // vis de réglage moletées, au dos
  for (const [u, v] of [[-13, 0], [13, 9]]) { const mm = m.clone().multiply(place(u, v, -3.2, Math.PI)); put("body", lathe([[0, 0], [1.6, 0], [1.6, 3], [0, 3]], 14), MAT.steel, mm); put("body", knurl(3.6, 3, 6.4, 18, 0.4), MAT.brass, mm); }
}

// ── Verres colorés : deux éventails, chacun sur son axe ────────────────────────────────────────────────────────
function shades(o, axis, up, angles, tints, R = 15.5) {
  const ax = new T.Vector3(...axis, 0).normalize(), outv = new T.Vector3(...up, 0).normalize();
  const m0 = (d) => basis([o[0] + ax.x * d, o[1] + ax.y * d, 11], [outv.x, outv.y, 0], [0, 0, 1], [-ax.x, -ax.y, 0]);
  const n = angles.length, W = 4.2;
  // broche et chape
  const span = n * W + 5, base = m0(0);
  put("body", lathe([[0, -span / 2], [2.2, -span / 2], [2.2, span / 2], [0, span / 2]], 18), MAT.steel, base);
  for (const s of [-1, 1]) { put("body", rbox(8, 13, 2.2, 3, 0.5), MAT.brass, base.clone().multiply(place(0, -3.4, s * (span / 2 - 1.1)))); }
  put("body", rbox(10, 3.2, span, 1, 0.5), MAT.brass, base.clone().multiply(place(0, -6.2, 0)));
  angles.forEach((a, i) => {
    const m = m0((i - (n - 1) / 2) * W).multiply(place(0, 0, 0, 0, 0, -a * RAD));
    const rim = new T.Shape(); rim.absarc(0, 0, R, 0, Math.PI * 2); const h = new T.Path(); h.absarc(0, 0, R - 2.3, 0, Math.PI * 2, true); rim.holes = [h];
    put("body", extrude(rim, -1.5, 1.5, 0.45, 1, 22), MAT.brass, m.clone().multiply(place(0, 22.5, 0)));
    put("body", rbox(6.2, 9.5, 2.6, 1.6, 0.5), MAT.brass, m.clone().multiply(place(0, 3.4, 0)));
    put("body", lathe([[0, -1.6], [4, -1.6], [4, 1.6], [0, 1.6]], 20), MAT.brass, m);
    put("body", lathe([[0, -1.1], [2, -1.1], [2, 1.1], [0, 1.1]], 14), MAT.brass, m.clone().multiply(place(0, 39.4, 0)));
    put("glass", lathe([[0, -0.7], [R - 2, -0.7], [R - 2, 0.7], [0, 0.7]], 32, 0), tints[i], m.clone().multiply(place(0, 22.5, 0)));
  });
}
{
  const mid = 0.5, ox = Hx * mid, oy = Hy * mid, perp = [dh[1], -dh[0]]; // vers l'extérieur gauche
  const s = Math.sign(perp[0]) < 0 ? 1 : -1; const out = [perp[0] * s, perp[1] * s];
  shades([ox + out[0] * 9, oy + out[1] * 9], dh, out, [12, 48, 80, 104], [0, 1, 2, 3]);
  shades([Hx - 24, Hy - 12], [1, 0], [-0.0001, -1], [60, 88, 112], [2, 1, 0]);
  put("body", rbox(26, 9, 5, 2.5, 0.7), MAT.brass, place(Hx - 12, Hy - 8.5, 2.6, 0, 0, 0.32));
}

// ── Lunette, sur sa potence ────────────────────────────────────────────────────────────────────────────────────
{
  const m = basis([0, Hy, ZA], [0, 0, 1], [0, 1, 0], [-1, 0, 0]); // axe local Z -> -X (vers l'objectif)
  const L = (p, mat, n = 48, c = 0.45) => put("body", lathe(p, n, c), mat, m, 30);
  // z local : objectif à -6, oculaire à -124
  L([[17.2, -9], [17.2, -5.4], [20.8, -5.4], [20.8, -13], [20, -14], [20, -34], [18.4, -40, 2], [13.6, -52, 3], [13.2, -56], [13.2, -84], [11, -84], [11, -20], [17.2, -20], [17.2, -9]], MAT.brass, 56);
  put("body", knurl(21.4, -13.4, -9.2, 72, 0.5), MAT.brass, m);
  L([[13.1, -61], [14.6, -61], [14.6, -63.6], [13.1, -63.6]], MAT.brass);
  put("body", knurl(15.2, -92, -84, 44, 0.7), MAT.brass, m);
  L([[11.4, -92], [11.4, -106], [12.6, -106], [12.6, -108], [10, -108], [8, -92]], MAT.brass);
  L([[8.2, -107], [12.2, -108], [13.4, -111, 1], [15.4, -120, 1.5], [14.6, -122.5, 0.8], [11, -120, 0.8], [8.4, -112]], MAT.ebony);
  L([[0, -112], [8.6, -112], [8.6, -111]], MAT.black);
  L([[0, -30], [17, -30]], MAT.black);
  put("glass", lathe([[0, -7.2], [6, -7.7, 0], [12, -9.2, 0], [17.2, -11.4], [17.2, -13], [0, -13]], 48, 0), 4, m);
  // collier et potence
  const xs = 88 * Math.sin(HALF * RAD) + 3, col = new T.Shape(); col.absarc(0, 0, 17.6, 0, Math.PI * 2); const ch = new T.Path(); ch.absarc(0, 0, 13, 0, Math.PI * 2, true); col.holes = [ch];
  put("body", extrude(col, -xs - 5, -xs + 5, 0.8, 2, 28), MAT.brass, m);
  put("body", rbox(10, 11, 19, 2, 0.8), MAT.brass, place(xs, Hy, 11.5));
  put("body", rbox(17, 27, 4.6, 3, 0.8), MAT.brass, place(xs - 1, Hy, 6, 0, 0, HALF * RAD));
  for (const k of [-9.4, 9.4]) screw("body", xs - 1 - Math.sin(HALF * RAD) * k, Hy + Math.cos(HALF * RAD) * k, 8.2, 2.3);
  // vis de serrage du collier
  const mk = place(xs, Hy + 17, ZA, -Math.PI / 2); put("body", lathe([[0, 0], [2, 0], [2, 4.4], [0, 4.4]], 16), MAT.steel, mk); put("body", knurl(5, 4, 9.4, 24, 0.5), MAT.brass, mk);
}

// ── Dos : poignée et trois pieds ───────────────────────────────────────────────────────────────────────────────
{
  const foot = (x, y) => { put("body", lathe([[0, -36], [3.4, -36, 1.4], [4.6, -31, 1], [2.9, -27, 1.5], [2.9, -12, 1.5], [5, -7, 1], [6.4, -4], [6.4, -3.5], [0, -3.5]], 28), MAT.brass, place(x, y, 0)); };
  foot(0, 8); foot(...pol(152, -90 - 32)); foot(...pol(152, -90 + 32));
  const grip = []; for (let i = 0; i <= 26; i++) { const t = i / 26, y = t * 104; grip.push(new T.Vector2(t === 0 || t === 1 ? 7.5 : 11.4 + 3.6 * Math.sin(t * Math.PI) - 1.5 * Math.cos(t * Math.PI * 6) * Math.sin(t * Math.PI) - 2.2 * Math.pow(Math.abs(2 * t - 1), 8), y)); }
  grip.unshift(new T.Vector2(0.001, 0)); grip.push(new T.Vector2(0.001, 104));
  const g = new T.LatheGeometry(grip, 30).scale(1, 1, 1.22);
  const m = place(17, -141, -46, 0.05, 0, 0.1); put("body", g, MAT.ebony, m, 50);
  for (const y of [-1.6, 105.6]) put("body", lathe([[0, -1.8], [9.4, -1.8], [9.4, 1.8], [0, 1.8]], 32), MAT.brass, m.clone().multiply(place(0, y, 0, Math.PI / 2)));
  for (const [x, y] of [[8, -33], [19, -145]]) { put("body", rbox(11, 9, 40, 2.4, 0.8), MAT.brass, place(x - 1, y, -23)); put("body", rbox(20, 13, 4, 3, 0.8), MAT.brass, place(x - 1, y, -5.4)); }
}

// ── Alidade (repère propre, bras vers -Y) ──────────────────────────────────────────────────────────────────────
{
  const armSDF = (x, y) => { let d = Math.hypot(x, y) - 16; d = smin(d, seg(x, y, 0, 0, 0, -150, 8.6, 7), 10); const b = Math.max(Math.abs(x) - 14, Math.abs(y + 158.5) - 13) - 2.5; return smin(d, b, 9); };
  const slot = (x, y) => seg(x, y, 0, -34, 0, -126, 3.8, 2.8);
  const win = (x, y) => Math.max(Math.abs(x) - 9, Math.abs(y + 156) - 6.6) - 1.4;
  const L0 = contours((x, y) => Math.max(armSDF(x, y), -slot(x, y), -win(x, y)), -30, -185, 30, 25, 0.8).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
  put("arm", extrude(shapeOf(L0[0], L0.slice(1)), 5.3, 8.9, 0.7, 2), MAT.brass, null, 38);
  parts.arm[0] = refine(parts.arm[0], 18);
  // index gravé dans la fenêtre
  put("arm", rbox(0.7, 8, 0.7, 0.3, 0.1), MAT.black, place(0, -153.6, 6));
  // pivot étagé
  put("arm", lathe([[0, 8], [14.6, 8], [14.6, 10.6], [12.8, 10.6], [12.8, 12], [0, 12]], 48), MAT.brass);
  // miroir d'index : talon, cadre, glace
  const n = [-nh[0], -nh[1]]; // face réfléchissante à h = 0 ; le bras à h = 0 pointe vers -60°, on ramène dans son repère
  const rot = -(30) * RAD; const nn = [n[0] * Math.cos(rot) - n[1] * Math.sin(rot), n[0] * Math.sin(rot) + n[1] * Math.cos(rot)];
  const m = basis([0, 0, ZA + 3], [0, 0, 1], [nn[1], -nn[0], 0].map((v) => -v), [nn[0], nn[1], 0]);
  const outer = rrect(45, 55, 4), inner = rrect(38, 47.5, 2.5); outer.holes = [new T.Path(inner.getPoints(6).reverse())];
  put("arm", extrude(outer, -4, 1.6, 0.7, 2, 6), MAT.brass, m);
  put("arm", extrude(rrect(43, 53, 3.4), -5.6, -3.6, 0.5, 1, 6), MAT.brass, m);
  put("mirrorI", extrude(rrect(38.6, 48, 2.6), -2.5, 0.1, 0.2, 1, 6), 0, m);
  for (const s of [-1, 1]) { put("arm", rbox(8, 7, 2.2, 1.6, 0.5), MAT.brass, m.clone().multiply(place(20, s * 14, 2.2))); screw("arm", 21, s * 14, 3.2, 1.5, m); }
  const ang = Math.atan2(nn[1], nn[0]);
  put("arm", rbox(17, 40, 4.4, 2, 0.7), MAT.brass, place(-nn[0] * 5, -nn[1] * 5, 13, 0, 0, ang));
  { const t = [-nn[1], nn[0]]; for (const k of [-14.5, 14.5]) screw("arm", -nn[0] * 10.4 + t[0] * k, -nn[1] * 10.4 + t[1] * k, 15.1, 2.1); }
  for (const [u, v] of [[14, 0]]) { const mm = m.clone().multiply(place(u, v, -5.6, Math.PI)); put("arm", lathe([[0, 0], [1.7, 0], [1.7, 3.4], [0, 3.4]], 14), MAT.steel, mm); put("arm", knurl(4, 3.2, 7, 20, 0.4), MAT.brass, mm); }
  // bloc micrométrique sous le limbe : vis tangente, tambour gravé, pinces de débrayage
  put("arm", rbox(31, 12, 13, 2.5, 0.9), MAT.brass, place(0, -178.5, 1.6));
  const ax = basis([0, -179.5, 1.6], [0, 1, 0], [0, 0, 1], [1, 0, 0]);
  const L = (p, mat, c) => put("arm", lathe(p, 48, c), mat, ax, 30);
  L([[0, -23], [5.4, -23], [5.4, -15], [0, -15]], MAT.brass); L([[0, 15], [6.4, 15], [6.4, 18], [0, 18]], MAT.steel);
  L([[0, 18], [10.8, 18], [12.6, 20.5], [12.6, 29], [0, 29]], MAT.silver, 0.3); put("arm", knurl(13.4, 29, 37, 40, 0.8), MAT.brass, ax); L([[0, 37], [8, 37], [8, 38.2], [0, 38.2]], MAT.brass);
  for (let i = 0; i < 30; i++) { const a = (i / 30) * Math.PI * 2, l = i % 5 ? 3 : 5.4; put("arm", new T.BoxGeometry(0.42, 0.3, l), MAT.black, ax.clone().multiply(place(Math.sin(a) * 12.6, Math.cos(a) * 12.6, 20.9 + l / 2, 0, 0, -a))); }
  for (const s of [-1, 1]) { put("arm", rbox(5.4, 17, 3, 2.4, 0.8), MAT.brass, place(-8 + s * 5.4, -190, 6.4, 0.25, 0, s * 0.13)); }
  // vernier
  put("arm", rbox(5, 3.2, 1.6, 0.7, 0.4), MAT.silver, place(0, -146.6, 9.4));
  for (const s of [-1, 1]) screw("arm", s * 13, -146.4, 8.8, 1.7);
}

// ── Lancer de rayons : occlusion par sommet ────────────────────────────────────────────────────────────────────
function bvh(pos) {
  const n = pos.length / 9, ids = Uint32Array.from({ length: n }, (_, i) => i), c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[i * 3 + k] = (pos[i * 9 + k] + pos[i * 9 + 3 + k] + pos[i * 9 + 6 + k]) / 3;
  const nodes = [];
  const build = (a, b) => {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = a; i < b; i++) for (let v = 0; v < 3; v++) for (let k = 0; k < 3; k++) { const x = pos[ids[i] * 9 + v * 3 + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
    const me = nodes.length; nodes.push([lo, hi, a, b, -1]);
    if (b - a > 6) { const e = [0, 1, 2].map((k) => hi[k] - lo[k]), k = e.indexOf(Math.max(...e)); const s = Array.from(ids.subarray(a, b)).sort((p, q) => c[p * 3 + k] - c[q * 3 + k]); ids.set(s, a); const m = (a + b) >> 1; build(a, m); nodes[me][4] = nodes.length; build(m, b); }
    return me;
  };
  build(0, n);
  const flat = new Float32Array(nodes.length * 6), meta = new Int32Array(nodes.length * 3);
  nodes.forEach(([lo, hi, a, b, r], i) => { flat.set([...lo, ...hi], i * 6); meta.set([a, b, r], i * 3); });
  const st = new Int32Array(64);
  return (ox, oy, oz, dx, dy, dz, tmax) => {
    let sp = 0; st[sp++] = 0; const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    while (sp) {
      const q = st[--sp], f = q * 6;
      const x1 = (flat[f] - ox) * ix, x2 = (flat[f + 3] - ox) * ix, y1 = (flat[f + 1] - oy) * iy, y2 = (flat[f + 4] - oy) * iy, z1 = (flat[f + 2] - oz) * iz, z2 = (flat[f + 5] - oz) * iz;
      const t0 = Math.max(Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2)), t1 = Math.min(Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2));
      if (t1 < Math.max(t0, 0) || t0 > tmax) continue;
      const r = meta[q * 3 + 2];
      if (r >= 0) { st[sp++] = r; st[sp++] = q + 1; continue; }
      for (let i = meta[q * 3]; i < meta[q * 3 + 1]; i++) {
        const p = ids[i] * 9, ax = pos[p], ay = pos[p + 1], az = pos[p + 2], e1x = pos[p + 3] - ax, e1y = pos[p + 4] - ay, e1z = pos[p + 5] - az, e2x = pos[p + 6] - ax, e2y = pos[p + 7] - ay, e2z = pos[p + 8] - az;
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-9) continue;
        const inv = 1 / det, tx = ox - ax, ty = oy - ay, tz = oz - az, u = (tx * px + ty * py + tz * pz) * inv; if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (dx * qx + dy * qy + dz * qz) * inv; if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * inv; if (t > 0.02 && t < tmax) return t;
      }
    }
    return 0;
  };
}
const NDIR = Number(process.env.AO || 56); // AO=6 pour un brouillon rapide
const DIRS = Array.from({ length: NDIR }, (_, i) => { const u = (i + 0.5) / NDIR, p = i * 2.399963; const s = Math.sqrt(u); return [s * Math.cos(p), s * Math.sin(p), Math.sqrt(1 - u)]; });
function bakeAO(g, hit) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, n = P.length / 3, ao = new Float32Array(n), R = 55;
  for (let i = 0; i < n; i++) {
    const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2], s = nz >= 0 ? 1 : -1, a = -1 / (s + nz), b = nx * ny * a;
    const t = [1 + s * nx * nx * a, s * b, -s * nx], bt = [b, s + ny * ny * a, -ny]; let occ = 0;
    for (const [x, y, z] of DIRS) { const dx = t[0] * x + bt[0] * y + nx * z, dy = t[1] * x + bt[1] * y + ny * z, dz = t[2] * x + bt[2] * y + nz * z; const h = hit(P[i * 3] + nx * 0.15, P[i * 3 + 1] + ny * 0.15, P[i * 3 + 2] + nz * 0.15, dx || 1e-6, dy || 1e-6, dz || 1e-6, R); if (h) occ += 1 - (h / R) * 0.6; }
    ao[i] = Math.max(0, 1 - occ / DIRS.length);
  }
  g.setAttribute("ao", new T.BufferAttribute(ao, 1));
}

/** Coupe toute arête plus longue que `max` : l'occlusion par sommet n'est juste que sur des triangles compacts. */
function refine(g, max) {
  const names = Object.keys(g.attributes), sz = names.map((k) => g.attributes[k].itemSize), pi = names.indexOf("position");
  let tris = []; const n = g.attributes.position.count;
  for (let i = 0; i < n; i += 3) tris.push([0, 1, 2].map((v) => names.map((k, a) => Array.from(g.attributes[k].array.subarray((i + v) * sz[a], (i + v + 1) * sz[a])))));
  const len = (a, b) => Math.hypot(...a[pi].map((x, i) => x - b[pi][i])), mid = (a, b) => a.map((A, i) => A.map((x, j) => (x + b[i][j]) / 2));
  for (let pass = 0; pass < 7; pass++) {
    const out = []; let cut = 0;
    for (const [a, b, c] of tris) {
      const s = [len(a, b) > max, len(b, c) > max, len(c, a) > max], k = s[0] + s[1] + s[2]; if (!k) { out.push([a, b, c]); continue; } cut++;
      const ab = s[0] && mid(a, b), bc = s[1] && mid(b, c), ca = s[2] && mid(c, a);
      if (k === 3) out.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
      else if (k === 1) { if (ab) out.push([a, ab, c], [ab, b, c]); else if (bc) out.push([b, bc, a], [bc, c, a]); else out.push([c, ca, b], [ca, a, b]); }
      else if (!ab) out.push([c, ca, bc], [ca, a, b], [ca, b, bc]); else if (!bc) out.push([a, ab, ca], [ab, b, c], [ab, c, ca]); else out.push([b, bc, ab], [bc, c, a], [bc, a, ab]);
    }
    tris = out; if (!cut) break;
  }
  const r = new T.BufferGeometry();
  names.forEach((k, a) => { const o = new Float32Array(tris.length * 3 * sz[a]); let q = 0; for (const t of tris) for (const v of t) for (const x of v[a]) o[q++] = x; r.setAttribute(k, new T.BufferAttribute(o, sz[a])); });
  return r;
}

const merged = {}; for (const k in parts) merged[k] = mergeGeometries(parts[k]);
const soup = (list) => { const a = list.map((g) => g.attributes.position.array), o = new Float32Array(a.reduce((s, x) => s + x.length, 0)); let i = 0; a.forEach((x) => { o.set(x, i); i += x.length; }); return o; };
const armAt = new T.Matrix4().makeRotationZ((90 - 60 - 12) * RAD * 1); // bras vers -72°
const still = [merged.body, merged.limb, merged.mirrorH];
const hitBody = bvh(soup(still)), hitAll = bvh(soup([...still, merged.arm.clone().applyMatrix4(armAt), merged.mirrorI.clone().applyMatrix4(armAt)]));
if (process.env.STAT) for (const k in parts) console.log(k, parts[k].map((g) => g.attributes.position.count / 3).join(' '));
// Le bras bouge : on n'imprime pas son ombre dans le cadre, seulement l'inverse.
bakeAO(merged.body, hitBody); bakeAO(merged.limb, hitBody); bakeAO(merged.mirrorH, hitBody);
for (const k of ["arm", "mirrorI"]) { const g = merged[k].clone().applyMatrix4(armAt); bakeAO(g, hitAll); merged[k].setAttribute("ao", g.attributes.ao); }

// Les deux grandes faces du cadre sont planes : leur occlusion va dans une petite image (avant, arrière) plutôt que
// dans des sommets, qu'il faudrait multiplier. Un point recouvert (limbe, vis) reprend la valeur de ses voisins.
const FACE = { x0: -120, y0: -174, step: 2.5, w: 96, h: 80 };
const faceAO = new Uint8Array(FACE.w * FACE.h * 2);
for (const [ch, z, s] of [[0, 4, 1], [1, -4, -1]]) {
  const { w, h } = FACE; let v = new Float32Array(w * h).fill(-1);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = FACE.x0 + (i + 0.5) * FACE.step, y = FACE.y0 + (j + 0.5) * FACE.step, o = z + s * 0.15, up = hitBody(x, y, o, 1e-6, 1e-6, s, 60);
    if (up && up < 2.5) continue; let occ = 0;
    for (const [a, b, c] of DIRS) { const d = hitBody(x, y, o, a || 1e-6, b || 1e-6, c * s, 55); if (d) occ += (1 - d / 55) ** 0.6; }
    v[j * w + i] = Math.max(0, 1 - occ / DIRS.length);
  }
  const blur = (fill) => { const q = v.slice(); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { if (fill && v[j * w + i] >= 0) continue; let n = 0, a = 0; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const k = (j + y) * w + i + x; if (i + x < 0 || i + x >= w || j + y < 0 || j + y >= h || v[k] < 0) continue; const g = x && y ? 1 : x || y ? 2 : 4; n += g; a += g * v[k]; } if (n) q[j * w + i] = a / n; } v = q; };
  while (v.some((x) => x < 0)) blur(true); blur(false);
  for (let i = 0; i < w * h; i++) faceAO[i * 2 + ch] = Math.round(v[i] * 255);
}
merged.glass.setAttribute("ao", new T.BufferAttribute(new Float32Array(merged.glass.attributes.position.count).fill(1), 1));

// ── Écriture : int16 (1/100 mm), normales int8, matière + occlusion uint8 ──────────────────────────────────────
const head = {}, chunks = []; let off = 0;
const push = (ta) => { const b = Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength), pad = (4 - (b.length % 4)) % 4, o = off; chunks.push(b, Buffer.alloc(pad)); off += b.length + pad; return o; };
for (const k in merged) {
  const g = merged[k];
  // quantifier avant de souder, pour souder vraiment
  const q = (n, s) => { const a = g.attributes[n].array; for (let i = 0; i < a.length; i++) a[i] = Math.round(a[i] * s) / s; }; q("position", 100); q("normal", 127); q("ao", 63); q("uv", 4096);
  const w = mergeVertices(g, 1e-4), a = w.attributes, n = a.position.count; if (n > 65535) throw new Error(k + " trop dense");
  const P = Int16Array.from(a.position.array, (v) => Math.round(v * 100)), N = Int8Array.from(a.normal.array, (v) => Math.round(v * 127)), X = new Uint8Array(n * 2); for (let i = 0; i < n; i++) { X[i * 2] = a.mat.array[i]; X[i * 2 + 1] = Math.round(a.ao.array[i] * 255); }
  // regroupe x, y, z par plan et en deltas : le fichier se compresse mieux
  const PD = new Int16Array(P.length), ND = new Int8Array(N.length); for (let c = 0; c < 3; c++) { let p = 0, m = 0; for (let i = 0; i < n; i++) { PD[c * n + i] = P[i * 3 + c] - p; p = P[i * 3 + c]; ND[c * n + i] = N[i * 3 + c] - m; m = N[i * 3 + c]; } }
  const I = Uint16Array.from(w.index.array), ID = new Uint16Array(I.length); let hi = 0; for (let i = 0; i < I.length; i++) { ID[i] = hi - I[i] + 0; if (I[i] === hi) hi++; }
  head[k] = { n, i: I.length, p: push(PD), nn: push(ND), x: push(X), ix: push(ID) };
  if (k === "limb") head[k].uv = push(Uint16Array.from(a.uv.array, (v) => Math.round(v * 65535)));
  console.log(k.padEnd(8), "sommets", n, "triangles", I.length / 3);
}
head.face = { ...FACE, o: push(faceAO) };
head.optic = { H: [Hx, Hy], z: ZA, a0: A0, a1: A1 };
const js = Buffer.from(JSON.stringify(head)), hb = Buffer.alloc(4 + js.length + ((4 - (js.length % 4)) % 4), 32); hb.writeUInt32LE(hb.length - 4, 0); js.copy(hb, 4);
const raw = Buffer.concat([hb, ...chunks]), gz = gzipSync(raw, { level: 9 });
writeFileSync(new URL("../src/hero/sextant.bin", import.meta.url), gz);
console.log("brut", raw.length, "compressé", gz.length);

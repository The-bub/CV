// Où poser l'objet dans son emplacement, et à quelle taille. Partagé par la scène WebGL et par l'image fixe, pour que
// l'une remplace l'autre sans que rien ne bouge. S = hauteur de référence de l'objet, en pixels CSS.
const fit = (kh, kw, ax, ay) => ({ kh, kw, ax, ay });

const FRAMES = {
  a: { wide: fit(1.02, 1.06, 0.48, 0.505), phone: fit(0.98, 0.98, 0.55, 0.5) },
  b: { wide: fit(0.99, 0.99, 0.47, 0.545), phone: fit(1.02, 0.98, 0.5, 0.49) },
  c: { wide: fit(1.12, 1.14, 0.36, 0.5), phone: fit(1.1, 1.12, 0.5, 0.5) },
};
export const frameOf = (id, r, phone) => {
  const { kh, kw, ax, ay } = FRAMES[id][phone ? "phone" : "wide"];
  return { S: Math.min(r.h * kh, r.w * kw), cx: r.x + r.w * ax, cy: r.y + r.h * ay };
};

/** Étendue de l'image fixe autour du centre de l'objet, en multiples de S. */
export const STILL = {
  wide: { l: 3.7, r: 2.2, t: 1.35, b: 1.75, S: 600 },
  phone: { l: 1.35, r: 1.35, t: 2.9, b: 1.6, S: 600 },
};
export const isSmall = () => window.innerWidth < 900;

/** L'inverse : la scène à dessiner pour obtenir cette image fixe. Sert à tools/stills.mjs. */
export const stillStage = (id, phone) => {
  const { l, r, t, b, S } = STILL[phone ? "phone" : "wide"];
  const { kh, kw, ax, ay } = FRAMES[id][phone ? "phone" : "wide"];
  const [w, h] = [S / kw, S / kh];
  return { w: Math.round((l + r) * S), h: Math.round((t + b) * S), ratio: 1, small: phone, textRight: -1e9, slot: { x: l * S - w * ax, y: t * S - h * ay, w, h } };
};

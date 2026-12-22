// Où poser l'instrument dans son emplacement, et à quelle taille. Partagé par la scène WebGL et par l'image fixe, pour
// que l'une remplace l'autre sans que rien ne bouge. S = hauteur de référence de l'instrument, en pixels CSS.
const FRAME = {
  wide: { kh: 1.02, kw: 1.06, ax: 0.48, ay: 0.505 },
  phone: { kh: 0.98, kw: 0.98, ax: 0.55, ay: 0.5 },
};

/** Même seuil que la mise en page à deux colonnes du hero (src/index.css). */
export const isSmall = () => window.innerWidth < 900;

export const frameOf = (r, phone) => {
  const { kh, kw, ax, ay } = FRAME[phone ? "phone" : "wide"];
  return { S: Math.min(r.h * kh, r.w * kw), cx: r.x + r.w * ax, cy: r.y + r.h * ay };
};

/** Étendue de l'image fixe autour du centre de l'instrument, en multiples de S. */
export const STILL = {
  wide: { l: 3.7, r: 2.2, t: 1.35, b: 1.75, S: 600 },
  phone: { l: 1.35, r: 1.35, t: 2.9, b: 1.6, S: 600 },
};

/** L'inverse : la scène à dessiner pour obtenir cette image fixe. Sert à scripts/render-hero-stills.mjs. */
export const stillStage = (phone) => {
  const { l, r, t, b, S } = STILL[phone ? "phone" : "wide"];
  const { kh, kw, ax, ay } = FRAME[phone ? "phone" : "wide"];
  const [w, h] = [S / kw, S / kh];
  return {
    w: Math.round((l + r) * S),
    h: Math.round((t + b) * S),
    small: phone,
    textRight: -1e9,
    slot: { x: l * S - w * ax, y: t * S - h * ay, w, h },
  };
};

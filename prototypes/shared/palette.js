// Les couleurs viennent toutes des custom properties CSS : une scène ne connaît que des noms.
import { Color } from "three";

const VARS = {
  ink: "--ink",
  ink2: "--ink-2",
  ink3: "--ink-3",
  bone: "--bone",
  bone2: "--bone-2",
  signal: "--signal",
  signal2: "--signal-2",
  ember: "--ember",
  solid: "--section-solid",
  metal: "--metal",
};

/** Lit la palette active, en linéaire (three convertit depuis le sRGB du CSS). */
export function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const out = {};
  for (const [name, prop] of Object.entries(VARS)) {
    out[name] = new Color(cs.getPropertyValue(prop).trim() || "#888");
  }
  return out;
}

/** Prévient à chaque changement de `data-palette`. Renvoie la désinscription. */
export function onPalette(fn) {
  const mo = new MutationObserver(() => fn(readPalette()));
  mo.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-palette"],
  });
  return () => mo.disconnect();
}

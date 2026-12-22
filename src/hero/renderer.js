// Tout ce qui a besoin de three.js pour démarrer. Chargé à la demande par stage.js.
import { Color, NoToneMapping, SRGBColorSpace, WebGLRenderer } from "three";

export function createRenderer(canvas, context) {
  const renderer = new WebGLRenderer({ canvas, context, antialias: true, alpha: false, stencil: false });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  return renderer;
}

// Les couleurs viennent toutes des custom properties CSS : la scène ne connaît que des noms.
const VARS = {
  ink: "--ink",
  ink3: "--ink-3",
  bone: "--bone",
  signal: "--signal",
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
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-palette"] });
  return () => mo.disconnect();
}

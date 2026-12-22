// Tout ce qui a besoin de three.js pour démarrer. Chargé à la demande par stage.js.
import { NoToneMapping, SRGBColorSpace, WebGLRenderer } from "three";

export { readPalette, onPalette } from "./palette";

export function createRenderer(canvas, context) {
  const renderer = new WebGLRenderer({ canvas, context, antialias: true, alpha: false, stencil: false });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  return renderer;
}

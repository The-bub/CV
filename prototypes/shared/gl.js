// Petites pièces communes aux trois scènes.
import { BufferGeometry, Float32BufferAttribute, Mesh, PerspectiveCamera } from "three";

/** Triangle plein écran, dessiné derrière tout. */
export function backdrop(material) {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute([-1, -1, 1, 3, -1, 1, -1, 3, 1], 3));
  material.depthTest = false;
  material.depthWrite = false;
  const m = new Mesh(g, material);
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}

/**
 * Caméra dont l'axe optique passe par le centre de l'emplacement de l'objet, où qu'il soit dans le hero.
 * L'objet garde ainsi la même perspective au bord d'un écran large et au centre d'un téléphone.
 * Au plan z = 0, `unit` unités de scène couvrent la hauteur `px`.
 */
export function slotCamera(fov = 20) {
  const cam = new PerspectiveCamera(fov, 1, 1, 100);
  cam.frame = ({ w, h, cx, cy, px, unit }) => {
    const W = 2 * Math.max(cx, w - cx);
    const H = 2 * Math.max(cy, h - cy);
    const perPx = unit / px;
    // ouverture verticale constante pour l'objet, élargie à la fenêtre décalée
    const dist = unit / 2 / Math.tan((fov * Math.PI) / 360);
    cam.fov = (Math.atan((H * perPx) / 2 / dist) * 360) / Math.PI;
    cam.aspect = W / H;
    cam.near = dist * 0.1;
    cam.far = dist * 6;
    cam.position.set(0, 0, dist);
    cam.setViewOffset(W, H, W / 2 - cx, H / 2 - cy, w, h);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    cam.userData = { perPx, dist, cx, cy };
  };
  return cam;
}

/** Tramage : évite les bandes dans les dégradés sombres (à ajouter juste avant la sortie). */
export const DITHER = /* glsl */ `
  float px_hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  vec3 px_dither(vec3 c){ return c + (px_hash(gl_FragCoord.xy) + px_hash(gl_FragCoord.xy + 71.7) - 1.) / 255.; }
`;

export const TO_SRGB = /* glsl */ `
  vec3 px_srgb(vec3 c){ c = clamp(c, 0., 1.); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }
`;

/** Binaire compressé : décompression native du navigateur. */
export async function loadGz(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  const buf = await res.arrayBuffer();
  const b = new Uint8Array(buf, 0, 2);
  // Certains serveurs décompressent déjà en route.
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

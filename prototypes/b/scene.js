// Direction B, « Une feuille ».
// La page est une feuille de papier. Un disque y a été découpé, puis plié en cercles, une crête, un creux. Plier
// raccourcit le rayon mais pas la circonférence : la feuille n'a pas d'autre issue que de se cambrer. La forme n'est
// donc pas dessinée, elle est calculée (tools/fold.py). Le même mouvement la replie et la remet à plat dans son trou.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderTarget,
} from "three";
import { slotCamera, smooth, DITHER, TO_SRGB } from "../shared/gl";
import { frameOf } from "../shared/frames";
import fold from "./fold.json";

const NR = fold.rings;
const NK = fold.kx.length;
const REST = [-0.9, 2.3, 0.5];
const LAST = fold.angles.length - 1;

/** Papier : coefficients de Fourier -> sommets. Deux rangs par bande pour garder l'arête vive de chaque pli. */
function makeSheet(M) {
  const bands = NR - 1;
  const n = bands * 2 * (M + 1);
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const info = new Float32Array(n * 3); // rayon à plat, côté de la bande (0/1), parité du pli
  const idx = [];
  for (let b = 0; b < bands; b++) {
    for (let e = 0; e < 2; e++) {
      for (let j = 0; j <= M; j++) {
        const i = (b * 2 + e) * (M + 1) + j;
        info[i * 3] = fold.r0 + ((1 - fold.r0) * (b + e)) / bands;
        info[i * 3 + 1] = e;
        info[i * 3 + 2] = (b + e) % 2;
        if (e === 0 && j < M) {
          const c = i + M + 1;
          idx.push(i, c, i + 1, i + 1, c, c + 1);
        }
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage));
  geo.setAttribute("normal", new BufferAttribute(nor, 3).setUsage(DynamicDrawUsage));
  geo.setAttribute("info", new BufferAttribute(info, 3));
  geo.setIndex(idx);

  const cos = [];
  const sin = [];
  const cz = [];
  for (let k = 0; k < NK; k++) {
    cos.push(Float32Array.from({ length: M + 1 }, (_, j) => Math.cos((fold.kx[k] * j * 2 * Math.PI) / M)));
    sin.push(Float32Array.from({ length: M + 1 }, (_, j) => Math.sin((fold.kx[k] * j * 2 * Math.PI) / M)));
    cz.push(Float32Array.from({ length: M + 1 }, (_, j) => Math.cos((fold.kz[k] * j * 2 * Math.PI) / M)));
  }
  const C = new Float32Array(NR * 3 * NK);
  const ring = new Float32Array(NR * (M + 1) * 3);
  const at = (f, i) => fold.c[Math.max(0, Math.min(LAST, f))][i];

  /** f : 0 = à plat, 1 = plié au maximum. */
  const setFold = (f) => {
    const x = Math.max(0, Math.min(1, f)) * LAST;
    const i0 = Math.min(LAST - 1, Math.floor(x));
    const t = x - i0;
    for (let i = 0; i < C.length; i++) {
      const a = at(i0 - 1, i);
      const b = at(i0, i);
      const c = at(i0 + 1, i);
      const d = at(i0 + 2, i);
      C[i] = (b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))) / fold.scale;
    }
    for (let r = 0; r < NR; r++) {
      const o = r * 3 * NK;
      for (let j = 0; j <= M; j++) {
        let px = 0;
        let py = 0;
        let pz = 0;
        for (let k = 0; k < NK; k++) {
          px += C[o + k] * cos[k][j];
          py += C[o + NK + k] * sin[k][j];
          pz += C[o + 2 * NK + k] * cz[k][j];
        }
        const q = (r * (M + 1) + j) * 3;
        ring[q] = px;
        ring[q + 1] = py;
        ring[q + 2] = pz;
      }
    }
    for (let b = 0; b < bands; b++) {
      for (let j = 0; j <= M; j++) {
        const A = (b * (M + 1) + j) * 3;
        const B = A + (M + 1) * 3;
        const jp = j === M ? 1 : j + 1;
        const jm = j === 0 ? M - 1 : j - 1;
        const Ap = (b * (M + 1) + jp) * 3;
        const Am = (b * (M + 1) + jm) * 3;
        const Bp = Ap + (M + 1) * 3;
        const Bm = Am + (M + 1) * 3;
        const ux = ring[B] - ring[A];
        const uy = ring[B + 1] - ring[A + 1];
        const uz = ring[B + 2] - ring[A + 2];
        for (let e = 0; e < 2; e++) {
          const [p, m, s] = e ? [Bp, Bm, B] : [Ap, Am, A];
          const vx = ring[p] - ring[m];
          const vy = ring[p + 1] - ring[m + 1];
          const vz = ring[p + 2] - ring[m + 2];
          let nx = uy * vz - uz * vy;
          let ny = uz * vx - ux * vz;
          let nz = ux * vy - uy * vx;
          const l = Math.hypot(nx, ny, nz) || 1;
          const i = ((b * 2 + e) * (M + 1) + j) * 3;
          pos[i] = ring[s];
          pos[i + 1] = ring[s + 1];
          pos[i + 2] = ring[s + 2];
          nor[i] = nx / l;
          nor[i + 1] = ny / l;
          nor[i + 2] = nz / l;
        }
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.normal.needsUpdate = true;
  };
  /** Point le plus bas (z) une fois la feuille orientée. */
  const lowest = (m) => {
    const [a, b, c] = [m.elements[2], m.elements[6], m.elements[10]];
    let z = 0;
    for (let i = 0; i < ring.length; i += 6) z = Math.min(z, a * ring[i] + b * ring[i + 1] + c * ring[i + 2]);
    return z;
  };
  return { geo, setFold, lowest };
}

const PAPER = /* glsl */ `
  float hs(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + vec2(1, 1)), f.x), f.y); }
  // Papier chiffon : fibres croisées, léger nuage. Uniquement du relief, jamais un motif.
  float fibre(vec2 p){ mat2 r = mat2(.8, .6, -.6, .8); return vn(p * vec2(1.6, .34)) * .32 + vn(r * p * vec2(.3, 1.5)) * .32 + vn(p * 3.1) * .22; }
`;

const SHADOW = /* glsl */ `
  uniform sampler2D uDepth; uniform mat4 uSun; uniform float uTaps;
  // Pénombre variable : on estime d'abord la distance moyenne de ce qui fait écran.
  float shade(vec3 w, float bias, float size, float seed){
    vec4 s = uSun * vec4(w, 1.); vec3 c = s.xyz * .5 + .5;
    if (any(lessThan(c.xy, vec2(.002))) || any(greaterThan(c.xy, vec2(.998)))) return 1.;
    float z = c.z - bias, a0 = seed * 6.283, sum = 0., cnt = 0.;
    for (float i = 0.; i < 8.; i++) { float a = a0 + i * 2.39996, q = sqrt((i + .5) / 8.) * size; float d = texture2D(uDepth, c.xy + vec2(cos(a), sin(a)) * q).r; if (d < z) { sum += d; cnt++; } }
    if (cnt < .5) return 1.;
    float pen = clamp((z - sum / cnt) * 2.6, .02, 1.) * size, lit = 0.;
    for (float i = 0.; i < 20.; i++) { if (i >= uTaps) break; float a = a0 + i * 2.39996, q = sqrt((i + .5) / uTaps) * pen; lit += step(z, texture2D(uDepth, c.xy + vec2(cos(a), sin(a)) * q).r); }
    return lit / uTaps;
  }
`;

export default async function create({ renderer, palette, small }) {
  const scene = new Scene();
  const camera = slotCamera(24);
  const sheet = makeSheet(small ? 120 : 220);

  const depth = new WebGLRenderTarget(small ? 768 : 1536, small ? 768 : 1536, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter });
  const u = {
    uDepth: { value: depth.texture }, uSun: { value: new Matrix4() }, uTaps: { value: small ? 9 : 18 },
    uL: { value: new Vector3() }, uLamp: { value: new Vector3() },
    uPage: { value: new Color() }, uVerso: { value: new Color() }, uInk: { value: new Color() }, uGlow: { value: new Color() },
    uFold: { value: 0 }, uHole: { value: new Vector3() }, uR: { value: 1 }, uText: { value: 0 }, uKey: { value: small ? 0.46 : 0.62 }, uPerPx: { value: 0.01 },
  };

  // --- La page : même papier, même lampe, avec le trou d'où vient l'objet.
  const page = new Mesh(
    new PlaneGeometry(60, 60),
    new ShaderMaterial({
      uniforms: u,
      vertexShader: `varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vW;
        uniform vec3 uL, uLamp, uPage, uInk, uGlow, uHole; uniform float uFold, uR, uText, uPerPx, uKey;
        ${PAPER} ${SHADOW} ${DITHER} ${TO_SRGB}
        void main(){
          vec2 p = vW.xy - uHole.xy; float r = length(p); float px = uPerPx;
          float seed = px_hash(gl_FragCoord.xy);
          vec3 toL = uLamp - vW; float d2 = dot(toL, toL); vec3 l = normalize(toL);
          vec2 g = vW.xy * 46.; float e = .7; float f0 = fibre(g);
          float calm = mix(.35, 1., uText);
          vec3 n = normalize(vec3(-(fibre(g + vec2(e, 0.)) - f0), -(fibre(g + vec2(0., e)) - f0), 5.));
          // lèvre du trou : le papier découpé se relève à peine
          float open = smoothstep(0., .12, uFold);
          float lip = exp(-max(0., r - uR) / .045) * open * step(uR, r);
          n = normalize(n + vec3(p / max(r, .001) * -lip * .35, 0.));
          float lam = max(0., dot(n, l)) * 15.5 / d2;
          float s = shade(vW, .0035, .034, seed);
          vec3 c = uPage * (lam * s * uKey + .12);
          // le trou : une seconde épaisseur, plus bas, à l'ombre de la première
          float hole = smoothstep(uR + px, uR - px, r) * open;
          if (hole > 0.) {
            float dep = .16 * open; vec3 under = vW - vec3(0., 0., dep);
            vec2 q = under.xy + l.xy / l.z * dep - uHole.xy;     // point de la feuille du dessus traversé par le rayon
            float edge = smoothstep(uR + .012, uR - .035, length(q));
            float s2 = shade(under, .0035, .05, seed);
            vec3 u2 = uInk * (max(0., l.z) * 15.5 / d2 * edge * s2 * 1.5 + .22);
            c = mix(c, u2, hole);
          }
          // tranche du papier : un trait clair du côté qui regarde la lampe
          float cut = (1. - smoothstep(0., px * 1.3, abs(r - uR)));
          float face = dot(-p / max(r, .001), normalize(l.xy));
          c += uGlow * cut * mix(.018, max(0., -face) * .22 + .02, open);
          // à plat, les plis restent marqués dans la feuille
          if (r < uR && open < 1.) {
            float k = (r / uR - ${fold.r0.toFixed(3)}) / ${((1 - fold.r0) / (NR - 1)).toFixed(5)}; float w = fwidth(k);
            float m = (1. - smoothstep(0., w * 1.2, abs(k - floor(k + .5)))) * step(-.5, k);
            c += uGlow * m * .02 * (1. - open);
          }
          gl_FragColor = vec4(px_dither(px_srgb(c)), 1.);
        }`,
    }),
  );
  page.frustumCulled = false;
  scene.add(page);

  // --- L'objet : le disque, plié.
  const paper = new ShaderMaterial({
    side: DoubleSide,
    uniforms: u,
    vertexShader: `attribute vec3 info; centroid varying vec3 vI; centroid varying vec3 vN; centroid varying vec3 vW; centroid varying vec2 vP; varying float vE; void main(){ vI = info; vE = info.y; vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vP = position.xy; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      // centroid : sur une bande vue de profil, le centre du pixel tombe hors du papier et irait lire l'ombre d'à côté
      centroid varying vec3 vI; centroid varying vec3 vN; centroid varying vec3 vW; centroid varying vec2 vP; varying float vE;
      uniform vec3 uL, uLamp, uPage, uVerso, uInk, uGlow; uniform float uFold;
      ${PAPER} ${SHADOW} ${DITHER} ${TO_SRGB}
      void main(){
        vec3 v = normalize(cameraPosition - vW), N = normalize(vN); float side = gl_FrontFacing ? 1. : -1.; N *= side;
        vec3 toL = uLamp - vW; float d2 = dot(toL, toL); vec3 l = normalize(toL);
        vec2 g = vP * 46.; float f0 = fibre(g); vec3 b = normalize(vec3(-(fibre(g + vec2(.7, 0.)) - f0), -(fibre(g + vec2(0., .7)) - f0), 5.)); N = normalize(N + vec3(b.xy, 0.) * .8);
        float nl = dot(N, l), pw = 15.5 / d2;
        // le fond d'un pli voit moins de ciel : occlusion d'après la position dans la bande
        float up = side > 0. ? 1. - vI.z : vI.z; // 0 = fond du pli, 1 = crête, vu de cette face
        float ao = mix(1., mix(.42, 1., smoothstep(0., .75, up * 1.)), smoothstep(.1, .8, uFold));
        float s = shade(vW + N * .006, .003, .016, px_hash(gl_FragCoord.xy));
        vec3 alb = side > 0. ? uPage : uVerso;
        vec3 other = side > 0. ? uVerso : uPage;
        vec3 c = alb * (vec3(1.03, 1., .94) * max(0., nl) * s * pw * (side > 0. ? 1.15 : .60) + (side > 0. ? .20 : .085) * (1. + .6 * N.z) * ao);
        // papier fin : la face à l'ombre laisse passer un peu de la lumière de l'autre côté
        c += mix(alb, other, .35) * max(0., -nl) * pw * .16 * mix(.5, 1., s);
        // rebond : entre les plis, puis depuis la page, qui teinte les ombres
        c += alb * alb * ao * pw * .035;
        vec3 tint = uPage / max(max(uPage.r, uPage.g), max(uPage.b, .001));
        c += alb * tint * ao * pw * .10 * (1. - .6 * max(0., nl) * s) * smoothstep(1.2, .0, vW.z);
        // arête : la fibre cassée accroche
        float rim = 1. - smoothstep(0., .06, min(abs(vI.y), abs(1. - vI.y)));
        c += alb * rim * up * .07 * pw * s * smoothstep(.1, .6, uFold);
        gl_FragColor = vec4(px_dither(px_srgb(c)), 1.);
        // Sur une arête, les deux bandes ont la même profondeur et celle de derrière perçait en pointillé :
        // la profondeur est lue un pixel plus loin dans la bande, où elles se départagent.
        vec2 gz = vec2(dFdx(gl_FragCoord.z), dFdy(gl_FragCoord.z)), ge = vec2(dFdx(vE), dFdy(vE)) * (vE < .5 ? 1. : -1.);
        gl_FragDepth = gl_FragCoord.z + clamp(dot(gz, ge / max(length(ge), 1e-6)), -.002, .002);
      }`,
  });
  const pivot = new Group();
  const disc = new Mesh(sheet.geo, paper);
  disc.frustumCulled = false;
  pivot.add(disc);
  scene.add(pivot);

  const sunCam = new OrthographicCamera(-1.7, 1.7, 1.7, -1.7, 0.5, 12);
  const caster = new ShaderMaterial({
    side: DoubleSide,
    vertexShader: `void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `void main(){ gl_FragColor = vec4(gl_FragCoord.z, 0., 0., 1.); }`,
  });

  const applyPalette = (p) => {
    u.uPage.value.copy(p.solid).lerp(p.signal, 0.035);
    u.uVerso.value.copy(p.bone);
    u.uInk.value.copy(p.ink);
    u.uGlow.value.copy(p.signal2);
  };
  applyPalette(palette);

  const g = { perPx: 1, S: 1, cx: 0, cy: 0, dist: 1, phone: false };

  return {
    resize({ w, h, slot, small: phone }) {
      const { S, cx, cy } = frameOf("b", slot, phone);
      camera.frame({ w, h, cx, cy, px: S, unit: 2 });
      Object.assign(g, { S, cx, cy, perPx: 2 / S, dist: camera.userData.dist, phone });
      u.uPerPx.value = (2 / S) * 1.0;
      u.uHole.value.set(0, 0, 0);
      u.uR.value = 0.9;
    },
    render(t, pose) {
      // Un cycle : la feuille est pliée et respire ; de loin en loin elle se remet à plat dans la page.
      const CYCLE = 46;
      const k = ((t % CYCLE) + CYCLE) % CYCLE;
      const flat = smooth(30, 35.5, k) * (1 - smooth(37.5, 44, k));
      const breathe = 0.80 + 0.07 * Math.sin(t * 0.42);
      const f = breathe * (1 - flat);
      u.uFold.value = f;
      sheet.setFold(f);

      // elle bascule à mesure qu'elle se plie, pas avant : à plat elle doit tenir dans son trou
      const lift = smooth(0.1, 0.72, f);
      const R = u.uR.value;
      const turn = REST[2] + 0.16 * Math.sin(t * 0.105);
      pivot.scale.setScalar(R * (1 + 0.16 * smooth(0.5, 0.76, f)));
      pivot.rotation.set((REST[0] + pose.pitch) * lift, (REST[1] + pose.yaw + 0.10 * Math.sin(t * 0.13)) * lift, turn * lift, "XYZ");
      // Posé juste au-dessus de la page, quelle que soit la pose : le papier ne traverse pas le papier.
      pivot.position.set(0, 0, 0);
      pivot.updateMatrixWorld();
      pivot.position.z = 0.002 + 0.10 * lift - sheet.lowest(pivot.matrixWorld);

      // La lampe : une seule, à gauche et haut, qui se déplace à peine.
      const a = 2.35 + 0.10 * Math.sin(t * 0.09);
      const L = u.uLamp.value.set(Math.cos(a) * 2.9, Math.sin(a) * 2.35, 2.75);
      u.uL.value.copy(L).normalize();
      sunCam.position.copy(L);
      sunCam.lookAt(0, 0, 0.1);
      sunCam.updateMatrixWorld();
      u.uSun.value.multiplyMatrices(sunCam.projectionMatrix, sunCam.matrixWorldInverse);

      page.visible = false;
      disc.material = caster;
      renderer.setRenderTarget(depth);
      renderer.setClearColor(0xffffff, 1);
      renderer.clear();
      renderer.render(scene, sunCam);
      renderer.setRenderTarget(null);
      page.visible = true;
      disc.material = paper;
      disc.visible = f > 0.004;
      renderer.render(scene, camera);
      disc.visible = true;

      const lx = g.cx + L.x / g.perPx;
      const ly = g.cy - L.y / g.perPx;
      const z = L.z / g.perPx;
      return (x, y) => {
        const d = Math.hypot(x - lx, y - ly) / z;
        return 1.05 / Math.pow(1 + d * d, 1.5) - 0.12;
      };
    },
    setPalette: applyPalette,
    dispose() {
      sheet.geo.dispose();
      page.geometry.dispose();
      page.material.dispose();
      [paper, caster, depth].forEach((x) => x.dispose());
    },
  };
}

// Le hero : fond, objet et lumière du titre dans une seule scène, « Tenir la lumière ».
// Un mur, un soleil, un instrument. Le soleil monte ; l'ombre tourne sur le mur ; mais la tache de lumière que
// renvoie le grand miroir revient toujours au même endroit, parce que l'alidade corrige de la moitié de l'angle.
// C'est exactement ce que fait un sextant. Rien d'autre ne bouge.
import {
  ACESFilmicToneMapping,
  BackSide,
  Color,
  CustomBlending,
  DirectionalLight,
  DoubleSide,
  Group,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  OneFactor,
  OneMinusDstColorFactor,
  OrthographicCamera,
  PCFShadowMap,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  ZeroFactor,
} from "three";
import { slotCamera, smooth, DITHER, TO_SRGB } from "./gl";
import { frameOf } from "./frame";
import { loadSextant } from "./model";

const PITCH = 0.03;
const WALL = 60; // distance du mur au plan du cadre, en mm
const PERIOD = 64;
const STEP = 8; // une correction toutes les 8 s
const D = Math.PI / 180;

/** Hauteur du soleil, en degrés. */
const sun = (t) => 33 + 11 * Math.sin((t / PERIOD) * Math.PI * 2 - 0.5);
/** Hauteur lue par l'instrument : elle attend, puis rattrape. */
const reading = (t) => {
  const k = Math.floor(t / STEP);
  const f = t / STEP - k;
  const from = sun(k * STEP);
  const to = sun((k + 1) * STEP);
  const e = smooth(0.62, 0.98, f);
  return from + (to - from) * e;
};

const WALL_FS = /* glsl */ `
  varying vec3 vW;
  uniform sampler2D uMask; uniform mat4 uSun; uniform vec3 uL; uniform float uPower, uGain;
  uniform vec3 uAlb; uniform vec3 uInk; uniform vec3 uTone; uniform vec3 uSunC;
  uniform vec3 uMc, uMn, uMu, uMv; uniform vec2 uMs; uniform vec3 uRay;
  uniform vec4 uEdge; uniform vec2 uPool; uniform float uSpread; uniform float uTaps;
  ${DITHER} ${TO_SRGB}
  float hs(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + vec2(1, 1)), f.x), f.y); }
  // Enduit taloché : larges passes, grain fin. Il n'existe que par la lumière rasante.
  float plaster(vec2 p){ return vn(p * .013) * 11. + vn(p * vec2(.05, .034) + 9.) * 4.2 + vn(p * vec2(.17, .10) + 4.) * 1.15 + vn(p * vec2(.42, .30)) * .34 + vn(p * 1.1) * .13; }
  void main(){
    vec2 p = vW.xy;
    // --- ombre portée, pénombre selon la distance de la pièce au mur
    vec4 s = uSun * vec4(vW, 1.); vec2 uv = s.xy * .5 + .5;
    vec3 tr = vec3(1.);
    if (all(greaterThan(uv, vec2(.002))) && all(lessThan(uv, vec2(.998)))) {
      vec4 far = textureLod(uMask, uv, 4.5);
      float h = far.a / max(.04, dot(far.rgb, vec3(.333)));
      float r = mix(.0014, .0085, clamp(h, 0., 1.));
      float a0 = hs(gl_FragCoord.xy) * 6.283; tr = vec3(0.);
      for (float i = 0.; i < 16.; i++) { if (i >= uTaps) break; float a = a0 + i * 2.39996; float q = sqrt((i + .5) / uTaps) * r; tr += 1. - textureLod(uMask, uv + vec2(cos(a), sin(a)) * q, 0.8).rgb; }
      tr /= uTaps;
    }
    // --- relief de l'enduit
    float e = .9; float z0 = plaster(p);
    vec3 n = normalize(vec3(-(plaster(p + vec2(e, 0.)) - z0) / e, -(plaster(p + vec2(0., e)) - z0) / e, 5.2));
    float lam = max(0., dot(n, uL)) / max(uL.z, .2);
    // --- limite d'ombre : le soleil n'entre que d'un cote ; le texte reste a l'ombre, sur un mur uni
    float side = dot(p, uEdge.xy) - uEdge.z;
    float sunny = smoothstep(-uEdge.w, uEdge.w, side + (vn(p * .03) - .5) * 1.5);
    vec2 q = (p - uPool) / uSpread;
    float fall = 1. / (1. + dot(q, q) * 1.5);
    vec3 lit = tr * sunny * fall * lam;
    // --- tache du miroir : on remonte le rayon réfléchi jusqu'au plan de la glace
    float dn = dot(uRay, uMn); float t = dot(vW - uMc, uMn) / dn; vec3 hit = vW - uRay * t - uMc;
    vec2 m = abs(vec2(dot(hit, uMu), dot(hit, uMv))) - uMs + 3.; float sd = length(max(m, 0.)) + min(max(m.x, m.y), 0.) - 3.;
    float patchL = (1. - smoothstep(-3.4, 2.2, sd)) * step(0., t);
    // une glace étamée n'est jamais tout à fait plane : la lumière s'y ramasse par endroits
    float wav = vn(hit.xy * .06 + hit.z * .05 + 3.) * .6 + vn(hit.xy * vec2(.15, .10) + hit.z * .12) * .4;
    float mott = .55 + .95 * smoothstep(.25, .8, wav);
    float bead = exp(-pow((sd + 2.6) / 1.5, 2.)) * .35;
    vec3 c = uAlb * (.9 + .2 * vn(p * .021 + 40.)) * (lit * uPower * uSunC + .105 * (.55 + .45 * fall) * (.8 + .2 * lam));
    c += mix(uAlb, uTone, .60) * uSunC * patchL * (mott + bead) * uPower * uGain * lam;
    // rebond : le mur s'éclaire un peu autour de la tache
    vec2 pc = (uMc + uRay * ((vW.z - uMc.z) / uRay.z)).xy; float pd = length(p - pc);
    c += uAlb * (exp(-pd / 62.) * .5 + exp(-pd * pd / 5200.) * .35) * lam;
    c = max(c, uInk * .55);
    gl_FragColor = vec4(px_dither(px_srgb(c)), 1.);
  }
`;

/** Studio réfléchi par le laiton : une grande boîte devant, un filet, le vert du mur derrière. */
function studio(renderer, palette) {
  const s = new Scene();
  const mat = new ShaderMaterial({
    side: BackSide,
    uniforms: { uInk: { value: palette.ink3 }, uWall: { value: palette.solid }, uEmber: { value: palette.ember } },
    vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vD; uniform vec3 uInk, uWall, uEmber;
      float box(vec3 d, vec3 c, vec3 up, vec2 h, float s, out vec2 l){ vec3 u = normalize(cross(up, c)), v = cross(c, u); float k = dot(d, c); l = vec2(0.); if (k <= 0.) return 0.; l = vec2(dot(d, u), dot(d, v)) / k; vec2 q = abs(l) - h; return (1. - smoothstep(-s, s, q.x)) * (1. - smoothstep(-s, s, q.y)); }
      void main(){
        vec3 d = normalize(vD); vec2 l;
        vec3 c = mix(uInk * .5, uInk * 3., smoothstep(-.6, .9, d.y));
        c += uWall * 3.2 * smoothstep(.1, -.8, d.z);
        float g = box(d, normalize(vec3(-.45, .62, .64)), vec3(0, 1, 0), vec2(.72, .42), .16, l);
        c += vec3(1., .985, .95) * g * (2.6 + 1.9 * l.x + 1.2 * l.y);
        g = box(d, normalize(vec3(.88, .12, .46)), vec3(0, 1, 0), vec2(.07, 1.1), .035, l); c += mix(vec3(1.), uEmber, .4) * g * 5.;
        g = box(d, normalize(vec3(.42, .10, .90)), vec3(0, 1, 0), vec2(.62, .55), .38, l); c += vec3(1., .98, .94) * g * (.95 + .9 * l.x + .5 * l.y);
        g = box(d, normalize(vec3(-.93, -.1, .35)), vec3(0, 1, 0), vec2(.10, .7), .06, l); c += vec3(1.) * g * 2.2;
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const ball = new Mesh(new SphereGeometry(10, 48, 32), mat);
  s.add(ball);
  const pm = new PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0, 0.1, 50, { size: 256 });
  pm.dispose();
  ball.geometry.dispose();
  mat.dispose();
  return rt;
}

export default async function create({ renderer, palette, small }) {
  const sextant = await loadSextant({ small });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const camera = slotCamera(17);

  const mask = new WebGLRenderTarget(small ? 768 : 1280, small ? 768 : 1280, {
    type: HalfFloatType, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true,
  });
  const u = {
    uMask: { value: mask.texture }, uSun: { value: new Matrix4() }, uL: { value: new Vector3() }, uPower: { value: 1.5 }, uGain: { value: 0.72 }, uEdge: { value: new Vector4() },
    uAlb: { value: new Color() }, uInk: { value: new Color() }, uTone: { value: new Color() }, uSunC: { value: new Color() },
    uMc: { value: new Vector3() }, uMn: { value: new Vector3() }, uMu: { value: new Vector3() }, uMv: { value: new Vector3() },
    uMs: { value: { x: 19.3, y: 24 } }, uRay: { value: new Vector3() },
    uPool: { value: { x: 0, y: 0 } }, uSpread: { value: 260 }, uTaps: { value: small ? 9 : 16 },
  };
  const wallMat = new ShaderMaterial({
    uniforms: u, fragmentShader: WALL_FS, toneMapped: false,
    vertexShader: `varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`,
  });
  const wall = new Mesh(new PlaneGeometry(6000, 6000).translate(0, 0, -WALL), wallMat);
  wall.frustumCulled = false;
  scene.add(wall);

  const pivot = new Group();
  sextant.group.position.set(-8, 84, 0);
  pivot.add(sextant.group);
  scene.add(pivot);

  // --- passe « vue du soleil » : absorption (rgb) et hauteur au-dessus du mur (a)
  const sunCam = new OrthographicCamera(-175, 175, 175, -175, 1, 1200);
  const casterVS = (extra = "") => `${extra ? "attribute vec2 ax; varying float vT;" : ""} varying float vH; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vH = (w.z + ${WALL.toFixed(1)}) / 200.; ${extra} gl_Position = projectionMatrix * viewMatrix * w; }`;
  const solid = new ShaderMaterial({ side: DoubleSide, vertexShader: casterVS(), fragmentShader: `varying float vH; void main(){ gl_FragColor = vec4(1., 1., 1., vH); }` });
  const tinted = new ShaderMaterial({
    side: DoubleSide, transparent: true, depthWrite: false, blending: CustomBlending,
    blendSrc: OneMinusDstColorFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    vertexShader: casterVS("vT = ax.x;"), uniforms: { uTint: { value: sextant.tints } },
    fragmentShader: `varying float vH; varying float vT; uniform vec3 uTint[5]; void main(){ int i = int(vT + .5); vec3 c = i == 0 ? uTint[0] : i == 1 ? uTint[1] : i == 2 ? uTint[2] : i == 3 ? uTint[3] : vec3(.05); gl_FragColor = vec4(1. - sqrt(clamp(c * 2.2, 0., 1.)), 1.); }`,
  });

  const key = new DirectionalLight(0xffffff, 3);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(small ? 1024 : 2048);
  Object.assign(key.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, near: 10, far: 900 });
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.6;
  key.shadow.radius = 2.5;
  scene.add(key, key.target);

  let env = null;
  const applyPalette = (p) => {
    u.uAlb.value.copy(p.solid).lerp(p.signal, 0.07).lerp(p.ink3, 0.25);
    u.uSunC.value.copy(p.ember).lerp(new Color(1, 0.86, 0.62), 0.7).multiplyScalar(1.25);
    u.uInk.value.copy(p.ink);
    u.uTone.value.copy(p.bone).lerp(p.metal, 0.22);
    key.color.copy(p.ember).lerp(new Color(1, 0.96, 0.88), 0.8);
    sextant.setPalette(p);
    env?.dispose();
    env = studio(renderer, p);
    scene.environment = env.texture;
  };
  applyPalette(palette);

  const g = { unit: 236, S: 1, cx: 0, cy: 0, dist: 1, perPx: 1, yaw: 0, roll: -0.42 };
  const m3 = new Matrix4();
  const toPx = (x, y, z) => {
    const k = g.dist / (g.dist - z) / g.perPx;
    return [g.cx + x * k, g.cy - y * k];
  };

  const nf = new Vector3();
  const back4 = new Matrix4();
  /** Place l'instrument et suit la lumière : soleil -> glace d'index -> mur. Renvoie la direction du soleil. */
  const trace = (t, yaw, pitch, exact = false) => {
    const h = sun(t) * D;
    const L = u.uL.value.set(-Math.cos(h) * 0.8, Math.sin(h) * 0.8 + 0.06, 0.66).normalize();
    pivot.rotation.set(pitch, yaw, g.roll, "YXZ");
    // La hauteur se lit dans le plan de l'instrument ; la lecture a un temps de retard, puis se corrige.
    const lag = exact ? 0 : reading(t) - sun(t);
    back4.makeRotationFromEuler(pivot.rotation).invert();
    nf.copy(L).applyMatrix4(back4);
    sextant.setAltitude(Math.atan2(nf.y, -nf.x) / D + lag);
    pivot.updateMatrixWorld(true);
    const e = sextant.indexMirror(m3).elements;
    u.uMu.value.set(e[0], e[1], e[2]).normalize();
    u.uMv.value.set(e[4], e[5], e[6]).normalize();
    const n = u.uMn.value.set(e[8], e[9], e[10]).normalize();
    u.uMc.value.set(e[12], e[13], e[14]);
    const ray = u.uRay.value.copy(L).negate();
    ray.addScaledVector(n, -2 * ray.dot(n));
    return L;
  };
  const patchAt = () => {
    const c = u.uMc.value;
    const ray = u.uRay.value;
    const k = (-WALL - c.z) / ray.z;
    return ray.z < -0.02 ? toPx(c.x + ray.x * k, c.y + ray.y * k, -WALL) : null;
  };

  return {
    resize({ w, h, slot, small: phone, textRight }) {
      const { S, cx, cy } = frameOf(slot, phone);
      camera.frame({ w, h, cx, cy, px: S, unit: g.unit });
      Object.assign(g, { S, cx, cy, dist: camera.userData.dist, perPx: g.unit / S });
      // Où poser la tache : dans l'ombre, entre la fin du titre et l'instrument. L'orientation de l'instrument en
      // découle (Newton à deux inconnues), pas l'inverse.
      const goal = phone ? [cx - S * 0.44, cy - S * 0.49] : [Math.max(textRight + S * 0.2, cx - S * 0.86), cy - S * 0.02];
      g.yaw = phone ? 0 : 0.15;
      g.roll = -0.42;
      const miss = () => {
        trace(0, g.yaw, PITCH, true);
        const at = patchAt() || [cx - 9 * S, cy];
        return [at[0] - goal[0], at[1] - goal[1]];
      };
      for (let i = 0; i < 14; i++) {
        const m = miss();
        const e = 0.002;
        g.yaw += e;
        const my = miss();
        g.yaw -= e;
        g.roll += e;
        const mr = miss();
        g.roll -= e;
        const [a1, b1, c1, d1] = [(my[0] - m[0]) / e, (mr[0] - m[0]) / e, (my[1] - m[1]) / e, (mr[1] - m[1]) / e];
        const det = a1 * d1 - b1 * c1 || 1;
        const cap = (v) => Math.max(-0.08, Math.min(0.08, v));
        g.yaw = Math.max(-0.35, Math.min(0.3, g.yaw - cap((d1 * m[0] - b1 * m[1]) / det)));
        g.roll = Math.max(-0.62, Math.min(-0.2, g.roll - cap((a1 * m[1] - c1 * m[0]) / det)));
      }
      // Limite d'ombre, donnée en pixels puis ramenée au plan du mur.
      const mm = (x, y) => {
        const k = ((g.dist + WALL) / g.dist) * g.perPx;
        return [(x - cx) * k, (cy - y) * k];
      };
      const [x0, y0] = phone ? mm(cx - S * 0.63, cy - S * 0.08) : mm(goal[0] + S * 0.29, cy - S * 0.5);
      const [x1, y1] = phone ? mm(cx + S * 0.52, cy - S * 0.57) : mm(goal[0] + S * 0.13, cy + S * 0.5);
      const l = Math.hypot(x1 - x0, y1 - y0);
      const nx = phone ? (y1 - y0) / l : -(y1 - y0) / l;
      const ny = phone ? -(x1 - x0) / l : (x1 - x0) / l;
      u.uEdge.value.set(nx, ny, nx * x0 + ny * y0, 7);
      u.uPool.value.x = 10;
      u.uPool.value.y = 0;
      u.uSpread.value = 300;
    },
    render(t, pose) {
      const L = trace(t, g.yaw + pose.yaw, PITCH + pose.pitch);

      sunCam.position.copy(L).multiplyScalar(500);
      sunCam.up.set(0, 1, 0);
      sunCam.lookAt(0, 0, 0);
      sunCam.updateMatrixWorld();
      u.uSun.value.multiplyMatrices(sunCam.projectionMatrix, sunCam.matrixWorldInverse);

      wall.visible = false;
      const back = sextant.asCaster(solid, tinted);
      renderer.setRenderTarget(mask);
      renderer.setClearColor(0x000000, 0);
      const keyOn = key.castShadow;
      key.castShadow = false;
      renderer.clear();
      renderer.render(scene, sunCam);
      key.castShadow = keyOn;
      renderer.setRenderTarget(null);
      back();
      wall.visible = true;

      key.position.copy(L).multiplyScalar(400);
      renderer.render(scene, camera);

      const at = patchAt();
      const S = g.S;
      return (x, y) => {
        const a = Math.hypot(x - g.cx, y - g.cy) / (S * 1.5);
        const b = at ? Math.hypot(x - at[0], y - at[1]) / (S * 0.42) : 9;
        return 0.35 * Math.exp(-a * a) + 0.85 * Math.exp(-b * b);
      };
    },
    setPalette: applyPalette,
    dispose() {
      sextant.dispose();
      env?.dispose();
      wall.geometry.dispose();
      [wallMat, solid, tinted, mask].forEach((x) => x.dispose());
      key.shadow.map?.dispose();
      key.dispose();
    },
  };
}

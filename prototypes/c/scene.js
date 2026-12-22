// Direction C, « Foyer ».
// Une plaque de verre, une lampe, un mur. Le verre ne porte aucun dessin : c'est sa surface, à peine ondulée, qui
// dévie chaque rayon. À la bonne distance, toute la lumière se range en une esperluette. Ailleurs, elle se défait en
// voiles. Le fond n'est donc pas derrière l'objet : le fond est ce que l'objet fait à la lumière.
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  ExtrudeGeometry,
  FloatType,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Shape,
  Vector3,
  WebGLRenderTarget,
} from "three";
import { slotCamera, smooth, DITHER, TO_SRGB } from "../shared/gl";
import { frameOf } from "../shared/frames";
import { loadLens } from "./lens";

const RATIO = 1.25; // hauteur / largeur de la plaque
const THICK = 0.19;
const CYCLE = 34;
const UNIT = 2.3;

/** Mise au point : 1 = net. Au-delà, les rayons se croisent et la figure se défait en voiles. */
const focus = (t) => {
  const k = ((t % CYCLE) + CYCLE) % CYCLE;
  const away = smooth(9, 19, k) * (1 - smooth(21, 32, k));
  return 1 + 1.35 * away + 0.012 * Math.sin(t * 0.7);
};

const WALL = /* glsl */ `
  uniform sampler2D uCaustic; uniform vec4 uBox; uniform mat4 uToSlab; uniform vec3 uLamp;
  uniform vec3 uInk, uInk2, uBone, uSignal, uEmber; uniform float uFocus;
  float ws(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  // Lumière reçue par le mur au point p : lampe nue hors de la plaque, lumière redistribuée derrière elle.
  vec3 wall(vec2 p, float blur){
    vec3 w = vec3(p, 0.);
    // ombre de la plaque : intersection du rayon mur -> lampe avec son plan
    vec3 a = (uToSlab * vec4(w, 1.)).xyz, b = (uToSlab * vec4(uLamp, 1.)).xyz;
    vec3 h = a + (b - a) * (a.z / (a.z - b.z));
    vec2 q = abs(h.xy) - vec2(.5, ${(RATIO / 2).toFixed(4)}) + .05; float sd = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .05;
    float out_ = smoothstep(-.035, .05, sd);
    vec2 uv = (p - uBox.xy) / uBox.zw * .5 + .5;
    // la lampe a une taille : chaque point du mur en reçoit un petit disque
    vec3 k = vec3(0.);
    if (max(abs(uv.x - .5), abs(uv.y - .5)) < .5) {
      vec2 e = (1.5 + 1.3 * min(uFocus - 1., 1.4)) / vec2(textureSize(uCaustic, 0));
      float lod = blur + .55 + .5 * min(uFocus - 1., 1.4);
      k = textureLod(uCaustic, uv, lod).rgb * .2;
      for (int i = 0; i < 8; i++) { float w = float(i) * .7854; k += textureLod(uCaustic, uv + e * vec2(cos(w), sin(w)) * (i % 2 == 0 ? 1. : 1.9), lod).rgb * .1; }
    }
    // Le peu de lumière qui reste partout dans l'image est retiré : le noir doit rester noir.
    float I = max(0., k.r - .40), J = max(0., k.g - .40);
    // courbe de réponse : garde du modelé dans les filets les plus vifs
    float L1 = 1. - exp(-I * .27), L2 = 1. - exp(-J * .27);
    float near = 1. / (1. + dot(p - uBox.xy, p - uBox.xy) * .55);
    vec3 c = mix(uInk * .55, uInk2 * .95, near * .75);
    c += uSignal * near * near * .030 * out_;
    c *= mix(.42, 1., out_);
    // la lampe éclaire de biais : la figure s'éteint doucement en s'éloignant du verre
    float fall = mix(1.38, .66, smoothstep(-.75, .95, dot((p - uBox.xy) / uBox.zw, vec2(.80, .60))));
    c += (uBone * pow(L1, 1.22) + uSignal * L2 * .12) * fall;
    c += uSignal * max(0., L2 - L1) * .55 + uEmber * max(0., L1 - L2) * .12;
    // un peu de cette lumière revient sur le mur, tout autour
    float g1 = textureLod(uCaustic, uv, 6.5).r;
    c += uSignal * g1 * .026 * smoothstep(1., .75, max(abs(uv.x - .5), abs(uv.y - .5)) * 2.);
    return c;
  }
`;

export default async function create({ renderer, palette, small }) {
  const lens = await loadLens();
  const scene = new Scene();
  const camera = slotCamera(24);

  // --- Rayons : une grille posée sur la plaque, envoyée sur le mur. La densité à l'arrivée est la lumière.
  const skip = 1;
  const nx = Math.floor((lens.W - 1) / skip) + 1;
  const ny = Math.floor((lens.H - 1) / skip) + 1;
  const src = new Float32Array(nx * ny * 2);
  const dev = new Float32Array(nx * ny * 2);
  for (let j = 0, i = 0; j < ny; j++)
    for (let k = 0; k < nx; k++, i++) {
      const s = (j * skip * lens.W + k * skip) * 2;
      src[i * 2] = (k * skip) / (lens.W - 1) - 0.5;
      src[i * 2 + 1] = (0.5 - (j * skip) / (lens.H - 1)) * RATIO;
      dev[i * 2] = lens.slope[s];
      dev[i * 2 + 1] = -lens.slope[s + 1];
    }
  const ix = new Uint32Array((nx - 1) * (ny - 1) * 6);
  for (let j = 0, i = 0; j < ny - 1; j++)
    for (let k = 0; k < nx - 1; k++) {
      const a = j * nx + k;
      ix[i++] = a; ix[i++] = a + nx; ix[i++] = a + 1;
      ix[i++] = a + 1; ix[i++] = a + nx; ix[i++] = a + nx + 1;
    }
  const rays = new BufferGeometry();
  rays.setAttribute("position", new BufferAttribute(new Float32Array(nx * ny * 3), 3));
  rays.setAttribute("src", new BufferAttribute(src, 2));
  rays.setAttribute("dev", new BufferAttribute(dev, 2));
  rays.setIndex(new BufferAttribute(ix, 1));

  const size = small ? 768 : 1280;
  const rt = new WebGLRenderTarget(size, size, {
    type: HalfFloatType, format: RGBAFormat, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, depthBuffer: false,
  });

  const u = {
    uCaustic: { value: rt.texture }, uBox: { value: { x: 0, y: 0, z: 1, w: 1 } }, uToSlab: { value: new Matrix4() }, uSlab: { value: new Matrix4() },
    uLamp: { value: new Vector3() }, uFocus: { value: 1 }, uSplit: { value: 1 }, uChan: { value: new Vector3() }, uUnit: { value: 1 },
    uInk: { value: new Color() }, uInk2: { value: new Color() }, uBone: { value: new Color() }, uSignal: { value: new Color() }, uEmber: { value: new Color() },
    uSlope: { value: null }, uRelief: { value: 1 },
  };

  const rayMat = new ShaderMaterial({
    uniforms: u, transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending, side: 2,
    vertexShader: /* glsl */ `
      attribute vec2 src; attribute vec2 dev; varying vec2 vS;
      uniform mat4 uSlab; uniform vec3 uLamp; uniform float uFocus, uSplit; uniform vec4 uBox;
      void main(){
        vS = src;
        vec3 p = (uSlab * vec4(src + dev * uFocus * uSplit, 0., 1.)).xyz;
        vec3 w = uLamp + (p - uLamp) * (uLamp.z / (uLamp.z - p.z));
        gl_Position = vec4((w.xy - uBox.xy) / uBox.zw, 0., 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vS; uniform vec3 uChan; uniform float uUnit;
      void main(){ vec2 a = dFdx(vS), b = dFdy(vS); float k = abs(a.x * b.y - a.y * b.x) * uUnit; gl_FragColor = vec4(uChan * min(k, 40.), 1.); }`,
  });
  // AdditiveBlending de three multiplie par alpha : alpha = 1, rien n'est perdu.
  const raysMesh = new Mesh(rays, rayMat);
  raysMesh.frustumCulled = false;
  const rayScene = new Scene();
  rayScene.add(raysMesh);

  // --- Mur
  const wall = new Mesh(
    new PlaneGeometry(80, 80),
    new ShaderMaterial({
      uniforms: u,
      vertexShader: `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying vec2 vP; ${WALL} ${DITHER} ${TO_SRGB} void main(){ gl_FragColor = vec4(px_dither(px_srgb(wall(vP, 0.))), 1.); }`,
    }),
  );
  wall.frustumCulled = false;
  scene.add(wall);

  // --- Plaque : la face avant porte le relief, le reste est poli.
  const relief = new Float32Array(lens.W * lens.H * 4);
  for (let i = 0; i < lens.W * lens.H; i++) {
    relief[i * 4] = lens.slope[i * 2];
    relief[i * 4 + 1] = -lens.slope[i * 2 + 1];
    relief[i * 4 + 3] = 1;
  }
  const canLinear = renderer.extensions.has("OES_texture_float_linear");
  const slopeTex = new DataTexture(relief, lens.W, lens.H, RGBAFormat, FloatType);
  slopeTex.minFilter = slopeTex.magFilter = LinearFilter;
  if (!canLinear) {
    // repli 8 bits signés : suffisant pour un relief qui ne sert ici qu'à l'œil
    const b = new Uint8Array(relief.length);
    for (let i = 0; i < relief.length; i++) b[i] = Math.max(0, Math.min(255, relief[i] * 255 + 127.5));
    slopeTex.image = { data: b, width: lens.W, height: lens.H };
    slopeTex.type = 1009;
  }
  slopeTex.needsUpdate = true;
  u.uSlope.value = slopeTex;

  const sh = new Shape();
  const [hx, hy, r] = [0.5, RATIO / 2, 0.045];
  sh.moveTo(-hx + r, -hy);
  sh.lineTo(hx - r, -hy); sh.absarc(hx - r, -hy + r, r, -Math.PI / 2, 0);
  sh.lineTo(hx, hy - r); sh.absarc(hx - r, hy - r, r, 0, Math.PI / 2);
  sh.lineTo(-hx + r, hy); sh.absarc(-hx + r, hy - r, r, Math.PI / 2, Math.PI);
  sh.lineTo(-hx, -hy + r); sh.absarc(-hx + r, -hy + r, r, Math.PI, Math.PI * 1.5);
  const bev = 0.012;
  const slabGeo = new ExtrudeGeometry(sh, { depth: THICK - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: 4, curveSegments: 10 });
  slabGeo.translate(0, 0, -THICK / 2 + bev);
  const glass = new ShaderMaterial({
    uniforms: u,
    defines: canLinear ? {} : { PACKED: 1 },
    vertexShader: `varying vec3 vL, vN, vW; void main(){ vL = position; vN = normal; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vL, vN, vW; uniform mat4 uSlab; uniform sampler2D uSlope; uniform float uRelief;
      ${WALL} ${DITHER} ${TO_SRGB}
      const float T = ${(THICK / 2).toFixed(4)};
      vec2 slope(vec2 p){ vec2 s = texture2D(uSlope, vec2(p.x + .5, .5 - p.y / ${RATIO.toFixed(3)})).rg;
        #ifdef PACKED
          s = s - .5;
        #endif
        return s; }
      vec3 dirW(vec3 d){ return mat3(uSlab) * d; }
      // Studio : la lampe, une bande haute, un filet au ras du sol. Peu de choses, pour des reflets lisibles.
      vec3 env(vec3 d){
        vec3 l = normalize(uLamp - vW); float s = dot(d, l);
        vec3 c = mix(uInk * .5, uInk2 * 1.2, smoothstep(-.5, .9, d.y));
        c += uBone * smoothstep(.9962, .9990, s) * 11.;
        // grande boîte à lumière dégradée : ses bords traversent la plaque et le relief les fait onduler
        vec3 a = normalize(vec3(-.86, .16, .52)), ux = normalize(cross(vec3(0, 1, 0), a)), uy = cross(a, ux);
        vec2 q = vec2(dot(d, ux), dot(d, uy)) / max(dot(d, a), .001);
        q.x += q.y * .35;
        float win = smoothstep(.30, .0, abs(q.x + .06)) * smoothstep(-.45, .62, q.y) * smoothstep(1.1, .6, q.y) * step(0., dot(d, a));
        c += mix(uBone, uSignal, .5) * win * win * 8.;
        // deux réflecteurs faibles, pour que le verre reste lisible une fois tourné
        c += uSignal * pow(max(0., dot(d, normalize(vec3(.62, .30, .72)))), 5.) * 1.3;
        c += mix(uSignal, uBone, .5) * smoothstep(.05, .0, abs(d.y - .62 + d.x * .25)) * 1.6;
        c += uSignal * smoothstep(.10, .0, abs(d.x - .55)) * smoothstep(-.6, .6, d.y) * .9;
        return c;
      }
      // Suit un rayon dans le verre jusqu'à la sortie, avec réflexions internes, puis jusqu'au mur.
      vec3 through(vec3 o, vec3 d, out float path){
        vec3 H = vec3(.5, ${(RATIO / 2).toFixed(4)}, T); path = 0.; vec3 n = vec3(0.);
        for (int i = 0; i < 4; i++){
          vec3 inv = 1. / d, tt = (sign(d) * H - o) * inv; float t = min(tt.x, min(tt.y, tt.z)); o += d * t; path += t;
          n = t == tt.x ? vec3(sign(d.x), 0, 0) : t == tt.y ? vec3(0, sign(d.y), 0) : vec3(0, 0, sign(d.z));
          vec3 ex = refract(d, -n, 1.5);
          if (dot(ex, ex) > .01) { d = ex; break; }
          d = reflect(d, -n);
        }
        vec3 wo = (uSlab * vec4(o, 1.)).xyz, wd = dirW(d);
        if (wd.z < -.03) { vec2 p = wo.xy - wd.xy * (wo.z / wd.z); float far = length(p - wo.xy); return wall(p, .6) * exp(-far * .10); }
        return env(wd);
      }
      void main(){
        vec3 cam = (uToSlab * vec4(cameraPosition, 1.)).xyz, v = normalize(vL - cam), n = normalize(vN);
        float front = smoothstep(.98, .999, abs(n.z));
        if (n.z > 0.) n = normalize(n - vec3(slope(vL.xy) * uRelief * front, 0.));
        float c0 = clamp(-dot(v, n), 0., 1.), F = .04 + .96 * pow(1. - c0, 5.);
        float path; vec3 o = vL + refract(v, n, 1. / 1.5) * .0005;
        vec3 c = through(clamp(o, -vec3(.4999, ${(RATIO / 2 - 0.0001).toFixed(4)}, T - .0001), vec3(.4999, ${(RATIO / 2 - 0.0001).toFixed(4)}, T - .0001)), refract(v, n, 1. / 1.5), path);
        // absorption : le verre n'est vert que dans l'épaisseur
        vec3 tint = uSignal / max(uSignal.g, .001);
        c *= pow(mix(tint, vec3(1.), .42), vec3(path * 1.7));
        c += uSignal * path * .012;
        vec3 rf = dirW(reflect(v, n));
        c = mix(c, env(rf), F);
        // chanfrein poli : il ramasse la lampe
        float bevel = 1. - smoothstep(.0, .35, abs(max(abs(n.x), abs(n.y)) - .70)) ; bevel *= 1. - front;
        c += mix(uSignal, uBone, .55) * bevel * (.07 + .75 * pow(max(0., dot(dirW(n), normalize(uLamp - vW))), 3.));
        gl_FragColor = vec4(px_dither(px_srgb(c)), 1.);
      }`,
  });
  const slab = new Mesh(slabGeo, glass);
  slab.frustumCulled = false;
  scene.add(slab);

  const applyPalette = (p) => {
    u.uInk.value.copy(p.ink);
    u.uInk2.value.copy(p.ink3);
    u.uBone.value.copy(p.bone);
    u.uSignal.value.copy(p.signal);
    u.uEmber.value.copy(p.ember);
  };
  applyPalette(palette);

  const g = { cx: 0, cy: 0, S: 1, perPx: 1 };
  const C = new Vector3();
  const G = new Vector3();
  const v = new Vector3();

  return {
    resize({ w, h, slot, small: phone }) {
      const { S, cx, cy } = frameOf("c", slot, phone);
      camera.frame({ w, h, cx, cy, px: S, unit: UNIT });
      Object.assign(g, { cx, cy, S, perPx: UNIT / S });
      C.set(phone ? 0.22 : 0.4, phone ? -0.1 : -0.03, 0);
      G.set(phone ? -0.5 : -0.66, phone ? 0.2 : 0.07, 0.78);
    },
    render(t, pose) {
      const f = focus(t);
      // La lampe suit la mise au point : plus la figure est nette, plus elle est dans l'axe de la plaque.
      const off = f - 1;
      const lamp = u.uLamp.value.copy(G).sub(C).multiplyScalar(2.1).add(G);
      lamp.x += off * 0.22;
      lamp.y += off * 0.34;

      slab.position.copy(G);
      slab.rotation.set(-0.05 + pose.pitch, -0.5 + pose.yaw + off * 0.05, 0.0, "YXZ");
      slab.updateMatrixWorld();
      u.uSlab.value.copy(slab.matrixWorld);
      u.uToSlab.value.copy(slab.matrixWorld).invert();
      // Tourner la plaque à la main la sort du point.
      const turned = Math.min(1.6, Math.abs(Math.sin(pose.yaw)) * 1.5 + Math.abs(pose.pitch) * 0.9);
      u.uFocus.value = f + turned;
      u.uRelief.value = 0.5;

      // Cadre de la cible : là où tombe la plaque vue de la lampe, avec de la marge pour les voiles.
      v.copy(G).sub(lamp).multiplyScalar(lamp.z / (lamp.z - G.z)).add(lamp);
      const mag = lamp.z / (lamp.z - G.z);
      const box = u.uBox.value;
      box.x = v.x;
      box.y = v.y;
      box.z = box.w = mag * 1.02;
      // Unité de lumière : 1 = ce que recevrait le mur à travers une vitre plane.
      u.uUnit.value = ((size / 2) ** 2 / (box.z * box.w)) * mag * mag * Math.max(0.12, Math.abs(Math.cos(slab.rotation.y)));

      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      u.uChan.value.set(1, small ? 1 : 0, 0);
      u.uSplit.value = 1;
      renderer.render(rayScene, camera);
      if (!small) {
        // dispersion : le vert dévie un peu plus que le reste
        u.uChan.value.set(0, 1, 0);
        u.uSplit.value = 1.012 + 0.012 * Math.min(1, off);
        renderer.render(rayScene, camera);
      }
      renderer.autoClear = auto;
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);

      const lx = g.cx + v.x / g.perPx;
      const ly = g.cy - v.y / g.perPx;
      const net = 1 / (1 + off * 1.2);
      return { x: lx, y: ly, reach: g.S * 0.75, power: 0.55 + 0.75 * net };
    },
    setPalette: applyPalette,
    dispose() {
      rays.dispose();
      slabGeo.dispose();
      wall.geometry.dispose();
      wall.material.dispose();
      [rayMat, glass, slopeTex, rt].forEach((x) => x.dispose());
    },
  };
}

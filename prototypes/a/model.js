// Lit la géométrie cuite par tools/bake-sextant.mjs et lui donne sa matière.
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  RGFormat,
  SRGBColorSpace,
  Vector3,
  Vector4,
} from "three";
import { loadGz } from "../shared/gl";
import url from "./sextant.bin?url";

const D = Math.PI / 180;

/** Décode les deltas : positions en 1/100 mm, normales sur 8 bits, matière et occlusion. */
function decode(buf) {
  const hl = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  const o = 4 + hl;
  const { optic, face, ...meshes } = head;
  const out = { optic, face: { ...face, data: new Uint8Array(buf.slice(o + face.o, o + face.o + face.w * face.h * 2)) } };
  for (const [name, h] of Object.entries(meshes)) {
    const n = h.n;
    const P = new Int16Array(buf, o + h.p, n * 3);
    const N = new Int8Array(buf, o + h.nn, n * 3);
    const X = new Uint8Array(buf, o + h.x, n * 2);
    const I = new Uint16Array(buf, o + h.ix, h.i);
    const pos = new Float32Array(n * 3);
    const nor = new Int8Array(n * 4);
    for (let c = 0; c < 3; c++) {
      let p = 0;
      let m = 0;
      for (let i = 0; i < n; i++) {
        p += P[c * n + i];
        m = ((m + N[c * n + i] + 128) & 255) - 128;
        pos[i * 3 + c] = p / 100;
        nor[i * 4 + c] = m;
      }
    }
    const idx = new Uint16Array(h.i);
    for (let i = 0, hi = 0; i < h.i; i++) {
      idx[i] = hi - I[i];
      if (idx[i] === hi) hi++;
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setAttribute("normal", new BufferAttribute(nor, 4, true));
    const ax = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      ax[i * 2] = X[i * 2];
      ax[i * 2 + 1] = X[i * 2 + 1] / 255;
    }
    g.setAttribute("ax", new BufferAttribute(ax, 2));
    if (h.uv !== undefined) g.setAttribute("uv", new BufferAttribute(new Uint16Array(buf.slice(o + h.uv, o + h.uv + n * 4)), 2, true));
    g.setIndex(new BufferAttribute(idx, 1));
    out[name] = g;
  }
  return out;
}

/** Limbe gravé : une division par degré lu, chiffres tous les dix, nom du propriétaire. */
function engraving({ a0, a1 }, small) {
  const W = small ? 2048 : 4096;
  const H = W / 16;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const x = c.getContext("2d");
  x.fillStyle = "#fff";
  x.fillRect(0, 0, W, H);
  x.fillStyle = "#000";
  const mm = H / 18.8;
  const at = (reading) => ((-60 - reading / 2 - a0) / (a1 - a0)) * W;
  for (let r = -5; r <= 125; r++) {
    const l = r % 10 === 0 ? 7.4 : r % 5 === 0 ? 5.6 : 3.6;
    const w = (r % 5 === 0 ? 0.42 : 0.3) * mm;
    x.fillRect(at(r) - w / 2, H - (l + 0.9) * mm, w, l * mm);
  }
  x.fillRect(0, H - 1.05 * mm, W, 0.2 * mm);
  x.textAlign = "center";
  x.textBaseline = "alphabetic";
  x.font = `500 ${4.3 * mm}px "IBM Plex Mono", monospace`;
  for (let r = 0; r <= 120; r += 10) x.fillText(String(r), at(r), H - 9.6 * mm);
  x.font = `500 ${2.1 * mm}px "IBM Plex Mono", monospace`;
  x.letterSpacing = `${0.9 * mm}px`;
  x.fillText("ELIOT BEDEL", at(95), 2.9 * mm);
  x.fillText("NANTES", at(15), 2.9 * mm);
  const t = new CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const NOISE = /* glsl */ `
  float sx_h(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float sx_n(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(mix(sx_h(i), sx_h(i + vec3(1,0,0)), f.x), mix(sx_h(i + vec3(0,1,0)), sx_h(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(sx_h(i + vec3(0,0,1)), sx_h(i + vec3(1,0,1)), f.x), mix(sx_h(i + vec3(0,1,1)), sx_h(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;

/** Une seule matière pour tout le métal : la table est indexée par sommet, donc un seul appel de dessin. */
function metalMaterial(uniforms, { limb = null } = {}) {
  const m = new MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.4, map: limb });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec2 ax; varying vec2 vAx; varying vec3 vO; varying vec3 vON;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvAx = ax; vO = position; vON = normal;`);
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec2 vAx; varying vec3 vO; varying vec3 vON;
        uniform vec3 uMetal; uniform vec3 uInk; uniform sampler2D uFace; uniform vec4 uFaceBox;
        float sxR, sxM, sxGrave;
        ${NOISE}`,
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        int id = int(vAx.x + .5);
        float ao = vAx.y;
        if (id == 0) { // faces planes du cadre : occlusion lue dans l'image, avant ou arriere
          vec2 fa = texture2D(uFace, (vO.xy - uFaceBox.xy) / uFaceBox.zw).rg;
          ao = mix(ao, vON.z > 0. ? fa.r : fa.g, smoothstep(.55, .95, abs(vON.z)));
        }
        float cloud = sx_n(vO * .055) * .6 + sx_n(vO * .19 + 7.) * .4;
        float grain = sx_n(vO * vec3(1.3, 1.3, 2.2));
        // Les chanfreins du cadre sont ce que les doigts polissent.
        float edge = smoothstep(.12, .45, abs(vON.z)) * (1. - smoothstep(.8, .97, abs(vON.z)));
        float dirt = 1. - smoothstep(.18, .78, ao);
        vec3 c = uMetal; sxR = .3; sxM = 1.; sxGrave = 0.;
        if (id == 0) { // cadre : laiton satine, patine
          // brosse en arcs autour du pivot, quelques rayures franches, des zones ternies
          float rr = length(vO.xy), an = atan(vO.y, vO.x) * rr;
          float brush = sx_n(vec3(rr * 3.2, an * .035, vO.z)) * .6 + sx_n(vec3(rr * 7., an * .09, 4.)) * .4;
          float hair = smoothstep(.93, .985, sx_n(vec3((vO.x + vO.y * .42) * 1.9, (vO.y - vO.x * .42) * .03, 9.))) + smoothstep(.95, .99, sx_n(vec3((vO.x - vO.y * .8) * 1.5, (vO.y + vO.x * .8) * .04, 21.)));
          float tarn = smoothstep(.42, .72, sx_n(vO * .032 + 3.) * .65 + sx_n(vO * .12 + 1.) * .35);
          c = mix(uMetal * vec3(.74, .66, .52), uMetal * 1.04, cloud * .6 + brush * .4); c = mix(c, uMetal * vec3(.60, .50, .38), tarn * .55);
          sxR = mix(.44, .25, cloud * .5 + brush * .5) + grain * .04 + tarn * .12 - hair * .10; c += uMetal * hair * .16;
          sxR = mix(sxR, .17, edge * .85); c = mix(c, uMetal * 1.12, edge * .7);
        } else if (id == 1) { // laiton tourne, poli
          sxR = .17 + grain * .06 + cloud * .06; c = mix(uMetal, uMetal * vec3(.95, .9, .8), cloud);
        } else if (id == 2) { // argent
          c = vec3(.60, .61, .58); sxR = .5 + grain * .05;
          #ifdef USE_MAP
            sxGrave = smoothstep(.10, .55, 1. - texture2D(map, vMapUv).r); c = mix(c, uInk * .6, sxGrave * .96); sxR = mix(sxR, .75, sxGrave);
          #endif
        } else if (id == 3) { c = vec3(.56, .57, .56); sxR = .24 + grain * .08; }
        else if (id == 4) { // ebene
          float veine = sx_n(vO * vec3(.9, .05, .9)); c = mix(uInk * .55, uInk * 1.5 + .004, veine); sxR = .38 + veine * .12; sxM = 0.; }
        else { c = vec3(.006); sxR = .7; sxM = 0.; }
        // Oxydation dans les creux, la ou le chiffon ne passe pas.
        if (id < 3) { c = mix(c, c * vec3(.34, .30, .22), dirt * .85); sxR = mix(sxR, .62, dirt * .8); }
        diffuseColor.rgb = c;`,
      )
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor = clamp(sxR, .05, 1.);`)
      .replace("#include <metalnessmap_fragment>", `float metalnessFactor = sxM * (1. - sxGrave * .8);`)
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        { // une face usinee n'est jamais parfaitement plane : le reflet doit vivre un peu
          vec3 q = vO * .045;
          vec3 w = vec3(sx_n(q), sx_n(q + 11.), sx_n(q + 23.)) - .5;
          vec3 f = vec3(sx_n(vO * 2.6), sx_n(vO * 2.6 + 5.), sx_n(vO * 2.6 + 9.)) - .5;
          normal = normalize(normal + w * .12 + f * .022);
        }`,
      )
      .replace(
        "#include <aomap_fragment>",
        /* glsl */ `
        reflectedLight.indirectDiffuse *= ao;
        { float nv = saturate(dot(geometryNormal, geometryViewDir));
          reflectedLight.indirectSpecular *= saturate(pow(nv + ao, exp2(-12. * sxR - 1.)) - 1. + ao) * mix(.55, 1., ao); }`,
      );
  };
  return m;
}

export async function loadSextant({ small }) {
  const [buf] = await Promise.all([
    loadGz(url).then(decode),
    document.fonts?.load('500 40px "IBM Plex Mono"').catch(() => {}),
  ]);
  const { w, h, x0, y0, step, data } = buf.face;
  const face = new DataTexture(data, w, h, RGFormat);
  face.minFilter = face.magFilter = LinearFilter;
  face.unpackAlignment = 1;
  face.needsUpdate = true;
  const uniforms = {
    uMetal: { value: new Color() },
    uInk: { value: new Color() },
    uFace: { value: face },
    uFaceBox: { value: new Vector4(x0, y0, w * step, h * step) },
  };
  const grave = engraving(buf.optic, small);
  const metal = metalMaterial(uniforms);
  const limb = metalMaterial(uniforms, { limb: grave });
  const mirror = new MeshStandardMaterial({ color: 0xdfe6e2, metalness: 1, roughness: 0.035 });
  const glass = new MeshStandardMaterial({
    color: 0xffffff,
    metalness: 0,
    roughness: 0.04,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const tints = Array.from({ length: 5 }, () => ({ value: new Color() }));
  glass.onBeforeCompile = (s) => {
    s.uniforms.uTint = { value: tints.map((t) => t.value) };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec2 ax; varying float vT;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvT = ax.x;`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying float vT; uniform vec3 uTint[5];`)
      .replace(
        "#include <map_fragment>",
        /* glsl */ `int ti = int(vT + .5);
        vec3 tint = ti == 0 ? uTint[0] : ti == 1 ? uTint[1] : ti == 2 ? uTint[2] : ti == 3 ? uTint[3] : uTint[4];
        float fr = pow(1. - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.);
        diffuseColor.rgb = tint; diffuseColor.a = (ti == 4 ? .82 : .52) + fr * .4;`,
      );
  };

  const group = new Group();
  const add = (parent, geo, mat, shadow = true) => {
    const mesh = new Mesh(geo, mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    parent.add(mesh);
    return mesh;
  };
  add(group, buf.body, metal);
  add(group, buf.limb, limb).castShadow = false;
  add(group, buf.mirrorH, mirror);
  const arm = new Group();
  add(arm, buf.arm, metal);
  add(arm, buf.mirrorI, mirror);
  group.add(arm);
  add(group, buf.glass, glass, false).renderOrder = 3;

  // Repère de la glace d'index (u : hors du cadre, v : largeur, n : face réfléchissante), comme dans l'outil de cuisson.
  const [hx, hy] = buf.optic.H;
  const hl = Math.hypot(hx, hy);
  const normal = new Vector3(hx / hl - 1, hy / hl, 0).normalize().applyAxisAngle(new Vector3(0, 0, 1), -30 * D);
  const mirrorFrame = new Matrix4()
    .makeBasis(new Vector3(0, 0, 1), new Vector3(-normal.y, normal.x, 0), normal)
    .setPosition(normal.x * 0.1, normal.y * 0.1, buf.optic.z + 3);

  return {
    group,
    optic: buf.optic,
    tints: tints.map((t) => t.value),
    indexMirror: (out) => out.multiplyMatrices(arm.matrixWorld, mirrorFrame),
    /** Remplace les matières pour la passe d'ombre ; renvoie de quoi les remettre. */
    asCaster(solid, tinted) {
      const was = [];
      group.traverse((o) => {
        if (!o.isMesh) return;
        was.push([o, o.material]);
        o.material = o.material === glass ? tinted : solid;
      });
      return () => was.forEach(([o, m]) => (o.material = m));
    },
    /** Hauteur lue, en degrés : le bras tourne de la moitié, comme sur l'instrument réel. */
    setAltitude(h) {
      arm.rotation.z = (30 - h / 2) * D;
    },
    setPalette(p) {
      uniforms.uMetal.value.copy(p.metal);
      uniforms.uInk.value.copy(p.ink3);
      tints[0].value.copy(p.signal);
      tints[1].value.copy(p.metal).multiplyScalar(0.8);
      tints[2].value.copy(p.ink3).multiplyScalar(0.6);
      tints[3].value.copy(p.signal).multiplyScalar(0.35);
      tints[4].value.copy(p.ink3).lerp(p.signal, 0.12).multiplyScalar(0.35);
    },
    dispose() {
      for (const g of Object.values(buf)) g.dispose?.();
      [metal, limb, mirror, glass, grave, face].forEach((m) => m.dispose());
    },
  };
}

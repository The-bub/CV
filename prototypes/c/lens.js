// Relit le potentiel calculé par tools/caustic.py. Sa pente est à la fois la forme du verre et la déviation de la lumière.
import { loadGz } from "../shared/gl";
import url from "./lens.bin?url";

export async function loadLens() {
  const buf = await loadGz(url);
  const v = new DataView(buf);
  const W = v.getUint16(0, true);
  const H = v.getUint16(2, true);
  const step = v.getFloat32(4, true);
  const q = new Float64Array(W * H);
  let o = 8;
  for (let x = 0; x < W; x++, o += 4) q[x] = v.getInt32(o, true);
  for (let y = 0; y < H; y++, o += 4) q[y * W] = v.getInt32(o, true);
  const n = (W - 1) * (H - 1);
  const hi = new Uint8Array(buf, o, n);
  const lo = new Uint8Array(buf, o + n, n);
  for (let y = 1, i = 0; y < H; y++)
    for (let x = 1; x < W; x++, i++) {
      const z = (hi[i] << 8) | lo[i];
      q[y * W + x] = (z >>> 1) ^ -(z & 1);
    }
  // le fichier contient les restes d'une prédiction plane : deux sommes cumulées les défont
  for (let y = 0; y < H; y++) for (let x = 1; x < W; x++) q[y * W + x] += q[y * W + x - 1];
  for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) q[y * W + x] += q[(y - 1) * W + x];

  /** Pente en unités de largeur de plaque. */
  const slope = new Float32Array(W * H * 2);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const l = x ? q[i - 1] : q[i];
      const r = x < W - 1 ? q[i + 1] : q[i];
      const u = y ? q[i - W] : q[i];
      const d = y < H - 1 ? q[i + W] : q[i];
      slope[i * 2] = ((r - l) * step) / 2 / W;
      slope[i * 2 + 1] = ((d - u) * step) / 2 / W;
    }
  return { W, H, slope };
}

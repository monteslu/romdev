// GBA & indexed Mac use spare palette entries for the sun's path and
// shallow-water refraction. Reuse the common horizon and actor inks.
import { palette, sea } from './sea.js';
const stops = [
  0x09144a, 0x11276e, 0x0e3997, 0x0a55bc, 0x0778d6, 0x049cdd, 0x1fc6e2, 0x68e5ef, 0xb7f7fd, 0xfffef3,
];
function mix(a, b, p) {
  let c = 0;
  for (let i = 0; i < 24; i += 8) c |= Math.round(((a >> i) & 255) * (1 - p) + ((b >> i) & 255) * p) << i;
  return c;
}
export const color = [
  ...palette,
  ...Array.from({ length: 240 }, (_, k) => {
    let v = (k * 9) / 239,
      n = Math.floor(v);
    return mix(stops[n], stops[n + 1] || stops[n], v - n);
  }),
];
const { sin, cos, max, min, abs } = Math;
export function light(w, h, phase) {
  const f = sea(w, h, phase),
    t = phase * Math.PI * 2;
  for (let j = 0; j < h; j++) {
    const y = (j * 192) / h,
      z = (y - 54) / 138;
    if (z < 0) continue;
    const q = 37 * Math.log(0.14 + z);
    for (let i = 0; i < w; i++) {
      const x = (i * 256) / w;
      if (y < 59 && (x < 83 || x > 196)) continue;
      const u = (x - 128) / (z * 0.84 + 0.64);
      const a = sin(q * 0.67 + t + u * 0.077) + sin(q * 0.31 - 2 * t - u * 0.102) * 0.8;
      const b = cos(q * 0.74 - t - u * 0.056 + a) + 0.63 * cos(q * 0.44 + t + u * 0.16);
      const v = q + a * 0.82 + b * 0.49;
      const facet =
        sin(v * 0.97 - 1.8 * a + t * 2 + 0.042 * u) +
        cos(u * 0.19 + v * 1.64 + b + 2 * t) +
        sin(v * 2.87 - 1.42 * b + t * 3);
      const normal =
        sin(v * 0.64 + u * 0.021 + t) + 0.27 * facet + 0.26 * b + 0.11 * sin(3.9 * v + u * 0.105 + t * 3);
      const sparkle = max(0, 1 - abs(x - 171 + normal * (z * 16 + 4) + b * 4) / (8 + z * 35));
      const sun = sparkle * sparkle * (3.55 + max(0, facet + 1) * 2.6);
      const caustic = abs(
        sin(v * 0.52 + u * 0.155 + 0.93 * a + t) + cos(v * 0.67 - u * 0.068 - 0.8 * b + t) + 0.24 * facet,
      );
      const lace = max(0, z - 0.2) * (max(0, 1 - caustic * 3) * 2.9 + max(0, 1 - caustic * 7) * 2.4);
      const shadow = max(0, 1 - z * 3.3) * max(0, 1.45 - min(x, 256 - x) * 0.024);
      const l = 1.98 + z * 4.65 + normal * 0.59 + sun + lace - shadow;
      f[j * w + i] = 16 + Math.round(max(0, min(239, 26.55 * l)));
    }
  }
  return f;
}

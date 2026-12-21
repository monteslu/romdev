import { light } from './gba-light.js';
import { foreground, palette } from './sea.js';
import { quantize } from './amiga-tiles.js';
const { abs, round, sin, cos, min, max, hypot, exp } = Math;
const deep = [
  0, 0x07164a, 0x10246a, 0x163596, 0x0846b7, 0x0c68c9, 0x1281d7, 0x20a3dd, 0x25b5ee, 0x23c7ec, 0x4ad5e8,
  0x6adff7, 0x8deefc, 0xabfdff, 0xd4faff, 0xffffff,
];
export const colors = [
  ...palette,
  ...deep,
  ...deep.map((_, i) => deep[min(15, i + 1)]),
  ...deep.map((_, i) => deep[max(1, i - 1)]),
];
function sky(x, y, c) {
  let a = (x * 256) / 320,
    b = (y * 192) / 224;
  let land = foreground(Math.floor(a), Math.floor(b));
  if (land >= 0) return land;
  if (c === 1 && a > 80 && a < 121) return 1;
  const d = hypot(x - 213, y - 32);
  if (d < 12) return d < 10.7 ? 9 : 13;
  const glow = exp((-d * d) / 890);
  let v = 4.02 + y * 0.05 + glow * 2.28;
  for (const [u, z, w, h] of [
    [72, 27, 47, 22],
    [104, 30, 35, 10],
    [154, 39, 26, 7],
    [261, 19, 31, 15],
    [14, 17, 25, 7],
  ]) {
    const t = (x - u) / w;
    if (abs(t) > 1 || y > z) continue;
    const edge = z - h * (1 - t * t) * (0.67 + 0.21 * cos(8 * t) + 0.08 * sin(17 * t) + 0.04 * cos(42 * t));
    if (y >= edge) v = 6.98 + max(0, 1.9 - 0.39 * (y - edge)) + 0.53 * t + 0.22 * cos(0.4 * x + 0.65 * y);
  }
  if (
    y >
    56 -
      11 * exp(-(((x - 159) / 28) ** 2)) -
      6 * exp(-(((x - 110) / 20) ** 2)) +
      sin(x * 0.37) +
      0.4 * cos(x * 1.24)
  )
    v = 4.95 + glow;
  if (y > 61 - 7 * exp(-(((x - 114) / 24) ** 2)) + sin(x * 0.22) + 0.33 * sin(x * 1.57)) v = 4;
  if (y >= 63) v = 3;
  return min(9, round(v + ((x ^ y) & 1) * 0.31 - 0.155));
}
export function waves() {
  const frames = [],
    sample = [];
  for (let n = 0; n < 48; n++) {
    const img = light(320, 240, n / 48);
    const tiles = [];
    for (let j = 0; j < 1200; j++) {
      const t = Uint8Array.from({ length: 64 }, (_, i) => {
        const x = 8 * (j % 40) + (i & 7),
          y = 8 * Math.floor(j / 40) + (i >> 3);
        const c = img[y * 320 + x];
        if (j < 320) return n ? 0 : sky(x, y, c);
        if (c < 16) return c === 13 ? 9 : c === 10 ? 2 : 4;
        const shadow = max(0, 1 - (y - 64) / 33) * max(0, 1 - min(abs(x - 33), abs(x - 300)) / 60);
        return min(15, max(1, round((c - 13) / 16.6 - shadow * 1.8)));
      });
      tiles.push(t);
      if (j >= 320 && n % 3 === 0) sample.push(t);
    }
    frames.push(tiles);
  }
  // Keep common water shapes resident. Spend the per-frame DMA budget
  // on high contrast glints, reflections and the changing caustics.
  const common = quantize(sample, 660);
  for (const frame of frames) {
    const water = frame.slice(320);
    for (const tile of water) {
      let best = Infinity;
      for (let k = 0; k < common.length; k++) {
        let error = 0,
          ref = common[k];
        for (let j = 0; j < 64 && error < best; j++) error += (tile[j] - ref[j]) ** 2;
        if (error < best) {
          best = error;
          tile.id = 300 + k;
        }
        if (!best) break;
      }
      tile.error = best;
    }
    const moving = water.sort((a, b) => b.error - a.error).slice(0, 150);
    moving.forEach((tile, i) => (tile.id = i));
    frame.moving = moving;
  }
  return { frames, common };
}
export function crest(x, y, i, depth) {
  const scale = [0.82, 0.94, 1][depth];
  x /= scale;
  y /= scale * (0.86 + 0.07 * depth);
  const r = hypot(x, y * 2.36);
  const theta = Math.atan2(y * 2.36, x);
  const f = sin(theta * 8 + 0.16 * i) + cos(theta * 13 - 0.18 * i);
  const z = (r - 7 - i * 3.27 + 0.38 * f) / (1 + 0.24 * sin(theta) ** 2);
  const g = (d, w) => exp(-((d / w) ** 2));
  const intensity =
    g(z, 3.9) * (6 + 0.85 * f) +
    g(z + 0.65, 1.2) * 3.1 -
    g(z + 6, 3.6) * 6 +
    g(z + 12.1, 3.4) * (4 + f * 0.53) -
    g(z + 17, 3.2) * 2;
  if (abs(intensity) < 0.68 || r < 4) return 0;
  const fade = min(1, (31 - i) / 8);
  if (abs(intensity) * fade < 0.62 + 0.19 * f) return 0;
  const v = 8 + intensity * fade + 0.44 * sin(y * 0.82 + x * 0.41 + i * 0.38);
  return min(15, max(1, round(v)));
}

// Animated contact patch, tapering into broken lines of reflected light.
export function wake(n, x, y) {
  const jit = 1.9 * sin(n * 0.39 + y * 1.28) + sin(n * 0.78 - y * 0.49);
  const u = x - 15.5 - jit * 0.55,
    v = y - 4;
  const radius = hypot(u, v * 2.9);
  if (abs(radius - 13) < 1.8 && sin(x * 0.73 + y * 0.74 + n * 0.43) > 0.25) return 15;
  if (radius < 13 && radius > 10 && v > 0) return 11;
  if (radius < 11 && v >= 0) return 4 + ((x + y + n) % 3);
  if (v > 2 && abs(u + jit) < 11 - v * 0.62 && sin(y * 2.9 + n * 0.4) > 0.02) return abs(u) < 4 ? 6 : 3;
  return 0;
}

// Short capillary rings left by a stroke. Distort the lit and shadow edges
// independently, then break the late crest into fading beads.
export function stroke(frame, x, y) {
  const r = hypot(x, 2.08 * y);
  const a = Math.atan2(y * 2.08, x);
  const motion = sin(5 * a + frame * 0.38) + cos(9 * a - frame * 0.36);
  const d = r - 8 - frame * 1.48 + motion * 0.36;
  const fade = min(1, (16 - frame) / 4);
  if (d > 2.3 || d < -5 || (frame > 11 && sin(a * 13 + frame * 0.4) + cos(x * 0.7 + y * 0.4) > fade * 2))
    return 0;
  const light = 8 * exp(-((d / 2.1) ** 2)) - 5 * exp(-(((d + 2.9) / 1.77) ** 2));
  if (abs(light) * fade < 0.86) return 0;
  return min(15, max(1, round(8.7 + fade * (light + motion * 0.7))));
}

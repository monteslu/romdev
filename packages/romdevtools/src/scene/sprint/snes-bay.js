// Keep the same landmarks as the GBA but fit each sky tile into one of
// three 4bpp palettes. The glint over the sea uses a fourth palette.
import { light } from './gba-light.js';
import { inks } from './gba-sky.js';
import { palette, foreground } from './sea.js';

const { round, abs, sin, cos, max, min, hypot, exp } = Math;
const ramp = (start, end) => [
  0,
  ...Array.from({ length: 15 }, (_, i) => inks[round(start + ((end - start) * i) / 14)]),
];
export const colors = [
  ...palette,
  ...ramp(16, 47),
  ...ramp(48, 255),
  0,
  0x03092e,
  0x041444,
  0x08265e,
  0x093379,
  0x084592,
  0x095da5,
  0x1084bb,
  0x14a3cc,
  0x47e0ee,
  0x91f8ff,
  0xcaffff,
  0xaff7ff,
  0xd6ffff,
  0xeaffff,
  0xffffff,
];
// Backlit north face, bright advancing lip.
colors.push(
  0,
  0x061033,
  0x091c51,
  0x022a7a,
  0x063e9a,
  0x0e63bf,
  0x0f86d8,
  0x1fa1ea,
  0x40bde5,
  0x8ff2ff,
  0xc5ffff,
  0xeeffff,
  0xeeffff,
  0xfffdf2,
  0xfffefc,
  0xffffff,
);
const cloudBanks = [
  [19, 15, 31, 9],
  [58, 25, 39, 16],
  [86, 24, 13, 6],
  [109, 40, 22, 8],
  [215, 17, 27, 10],
  [193, 21, 10, 5],
  [0, 29, 19, 5],
];
function skyInk(x, y) {
  const c = foreground(x, Math.floor((y * 54) / 64));
  if (c >= 0) return c;
  for (const [cx, cy, w] of [
    [103, 18, 4],
    [111, 13, 3],
    [94, 21, 3],
  ]) {
    const u = abs(x - cx) / w;
    if (u < 1 && abs(y - cy + sin(u * 2.9) * 1.7) < 0.6) return 1;
  }
  const d = hypot(x - 171, y - 29);
  let ink = 18.5 + 0.22 * y + 11.2 * exp((-d * d) / 1270);
  if (d < 10.5) ink = 47;
  for (const [cx, cy, w, h] of cloudBanks) {
    const u = (x - cx) / w;
    if (abs(u) > 1) continue;
    const edge =
      cy - h * (1 - u * u) * (0.75 + 0.15 * cos(8 * u) + 0.11 * sin(15 * u) + 0.07 * sin(24 * u));
    if (y >= edge && y <= cy)
      ink = 32 + 4 * u + 8 * exp((edge - y) * 0.55) + 1.2 * sin(0.35 * x + y * 0.77);
  }
  if (y >= 59 - 9 * exp(-(((x - 131) / 18) ** 2)) - 5 * exp(-(((x - 82) / 15) ** 2)) + sin(0.31 * x))
    ink = 24 + 6 * exp((-d * d) / 2100);
  if (y >= 63 - 4 * exp(-(((x - 92) / 28) ** 2)) + cos(0.19 * x)) ink = 21;
  return min(47, max(16, round(ink)));
}
export function skylineTile(j) {
  const t = Uint8Array.from({ length: 64 }, (_, i) =>
    skyInk((j % 32) * 8 + (i % 8), (j >> 5) * 8 + (i >> 3)),
  );
  const mixed = t.some((v) => v < 16);
  return {
    index: mixed ? 0 : 1,
    data: t.map((v) =>
      v < 16 ? v : mixed ? min(9, round((v - 16) / 5 + 4)) : 1 + round(((v - 16) * 14) / 31),
    ),
  };
}
export function oceanFrame(n) {
  const frame = light(256, 240, n / 64);
  const time = (n * Math.PI) / 32;
  for (let y = 64; y < 240; y++)
    for (let x = 0; x < 256; x++) {
      const pos = y * 256 + x,
        v = frame[pos];
      const shadow = max(0, 1 - (y - 64) / 48) * max(0, 1 - min(x, 256 - x) / 76);
      const tower = max(0, 1 - abs(x - 42 + 8 * cos(y * 1.22 + time)) / 5) * max(0, 1 - (y - 64) / 31);
      const focus = max(0, 1 - abs(x - 171 + sin(y * 0.67 + time) * 6) / 16);
      const lum =
        (v < 16 ? 52 + 19 * sin(x * 0.31 + y * 1.7 + time) : v) - 32 * shadow + 27 * tower + 22 * focus;
      frame[pos] = min(15, max(1, 1 + round(((lum - 33) * 14) / 222)));
    }
  return frame;
}

// A single quadrant of each wave is transferred to BG2 during VBlank.
// The tilemap mirrors it around the point of impact. Zero is translucent.
export function quadrant(n) {
  const radius = 6 + n * 1.81,
    f = new Uint8Array(128 * 72);
  const fade = min(1, (63 - n) / 14);
  for (let y = 0; y < 72; y++)
    for (let x = 0; x < 128; x++) {
      const u = x + 0.5,
        v = (y + 0.5) * 2.16,
        d = hypot(u, v);
      const angle = Math.atan2(v, u);
      const ripple = 0.44 * cos(8 * angle) * sin(n * 0.15) + 0.31 * cos(16 * angle + n * 0.11);
      const z = (d - radius + ripple) / (1 + 0.28 * sin(angle) ** 2);
      if (z > 7 || z < -23) continue;
      const g = (k, w) => exp(-(((z - k) / w) ** 2));
      const shimmer =
        0.72 * sin(x * 0.41 + y * 0.86 + n * 0.33) + 0.52 * cos(x * 0.19 - y * 0.32 - n * 0.26);
      const l =
        fade *
        ((8 + shimmer * 1.8) * g(0, 3.2) - 7 * g(-5.9, 4.5) + 4.8 * g(-12.7, 3.1) - 2.3 * g(-17, 3.55));
      if (abs(l) > 0.85) f[y * 128 + x] = max(1, min(15, round(8 + l)));
    }
  return f;
}

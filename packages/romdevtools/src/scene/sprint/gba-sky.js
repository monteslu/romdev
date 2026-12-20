import { foreground } from './sea.js';
// Keep water indices 48..255 for the ocean. Reserve 32 shades for the sky.
import { color } from './gba-light.js';
const { sin, cos, round, hypot, min, max, exp, abs } = Math;
function gradient(stops, count) {
  return Array.from({ length: count }, (_, i) => {
    const s = ((stops.length - 1) * i) / (count - 1),
      j = min(stops.length - 2, Math.floor(s)),
      f = s - j;
    return [0, 8, 16].reduce(
      (c, b) => c | (round(((stops[j] >> b) & 255) * (1 - f) + ((stops[j + 1] >> b) & 255) * f) << b),
      0,
    );
  });
}
export const inks = [...color];
inks.splice(16, 32, ...gradient([0x12449d, 0x218cda, 0x50c9f2, 0xa0ecf7, 0xffdf9c, 0xfffcec], 32));
const clamp = (x, a, b) => min(b, max(a, x));
const clouds = [
  [18, 14, 26, 6],
  [55, 22, 29, 14],
  [74, 22, 15, 6],
  [121, 30, 17, 5],
  [213, 12, 31, 10],
  [185, 15, 12, 3],
  [8, 26, 19, 4],
];
const land = Int16Array.from({ length: 240 * 45 }, (_, i) =>
  foreground(Math.floor(((i % 240) * 256) / 240), Math.floor((Math.floor(i / 240) * 192) / 160)),
);

// Azimuth strip with extra pixels past north so a DMA row can wrap.
export function horizon() {
  const pixels = Buffer.alloc(1280 * 45);
  for (let y = 0; y < 45; y++)
    for (let i = 0; i < 1280; i++) {
      const x = i % 1024,
        a = (x * Math.PI) / 512;
      const d = hypot(x - 160, y - 22);
      let col = round(18 + 0.32 * y + 12 * exp((-d * d) / 630) + 4 * exp(-((x - 160) ** 2) / 3200));
      if (d < 9.2) col = 47;
      for (const [cx, b, w, h] of [
        ...clouds,
        [351, 26, 46, 11],
        [472, 13, 28, 6],
        [525, 16, 58, 12],
        [711, 22, 39, 14],
        [849, 25, 59, 8],
        [929, 21, 31, 12],
      ]) {
        const u = (x - cx) / w;
        if (abs(u) > 1) continue;
        let edge =
          y - b + h * (1 - u * u) * (0.72 + 0.16 * cos(8 * u) + 0.09 * sin(17 * u) + 0.06 * sin(37 * u));
        if (edge >= 0 && y <= b)
          col = round(33 + 5 * u + 10 * exp(-edge * 0.6) + 2 * sin(0.28 * x + y * 0.57));
      }
      const m = abs(sin(4 * a + 0.23)) ** 5 * 12 + abs(cos(3 * a - 0.5)) ** 16 * 9;
      const ridge = 43 - m + sin(a * 23) * 2 + sin(a * 63) + 0.8 * sin(1.53 * x);
      if (y >= ridge) col = round(23 + 3 * cos(a * 3) + 2 * sin(a * 91 - y * 0.9));
      if (y >= ridge + 5) col = y < ridge + 7 ? 11 : 10;
      // Keep both coastal silhouettes intact as the view wraps through north.
      if (x < 78 || (x >= 194 && x < 240)) {
        let c = land[y * 240 + x];
        if (c >= 0) col = c;
      }
      if ((x >= 240 && x < 288) || x > 990) {
        const u = x > 990 ? 1024 - x : x - 239;
        let shore = 32 + Math.floor(u * 0.33 + 1.2 * sin(x * 0.45) + 0.63 * sin(x * 2.1));
        if (y >= shore) col = y === shore ? 12 : y < shore + 3 ? 11 : 10;
      }
      if (y === 44 && col >= 16) col = 6;
      pixels[y * 1280 + i] = clamp(col, 0, 47);
    }
  return pixels;
}

// Bake from the horizon towards the camera. Project the actual height
// of each point so the near face can hide water beyond the peak.
export function surface(f) {
  const pic = Buffer.alloc(240 * 160);
  const t = (f * Math.PI) / 128;
  for (let x = 0; x < 240; x++) {
    let prev = 44,
      ink = 91;
    for (let r = 1; r <= 138; r += 0.5) {
      const d = 7300 / r,
        u = ((x - 120) * d) / 120,
        v = d - 99;
      const z = Math.min(1, r / 100),
        fade = min(1, (r * r) / 1200);
      // At u=0 the long swells match swellHeight() under the ski.
      const a = (v * Math.PI) / 128 + t;
      const big = 2 * a + 0.013 * u + 0.44 * sin(0.037 * u);
      const small = 3 * a + (45 * Math.PI) / 128 - 0.025 * u;
      const wind = 0.07 * u + 0.096 * v + 2 * t + 0.9 * sin(0.054 * u - 0.03 * v + t);
      const chop = 0.18 * v - 0.044 * u + 3 * t + sin(0.092 * u + v * 0.028 - t);
      const scatter = sin(0.151 * u + 0.09 * v + t) + 0.6 * cos(0.314 * u - 0.23 * v + t * 2);
      const cross = 0.5 * v + 0.079 * u + 4 * t + 1.42 * sin(0.072 * u - 0.14 * v - t) + 0.55 * scatter;
      const riffle = 0.84 * v - 0.134 * u + 3 * t + 1.57 * sin(wind) + 0.58 * sin(cross);
      const ripple = sin(cross) + 0.58 * cos(riffle) + 0.23 * sin(1.53 * v + 0.18 * u - 2 * t);
      const h = sin(big) + 0.5 * sin(small),
        curl = sin(wind) + 0.52 * sin(chop);
      const elev = 4 * h + (curl + 0.3 * ripple) * min(1, abs(u) / 25) * fade;
      const y = round(45 + r - (elev * r) / 74);
      const slope = cos(big) + 0.75 * cos(small) + fade * (0.36 * cos(wind) + 0.32 * cos(chop));
      const cap = h + 0.28 * curl + 0.1 * scatter;
      // Split sun glints across steep facets. Only breaking tips reach white.
      const facet = abs(slope + 0.45 + 0.25 * scatter + 0.48 * ripple);
      const glint = max(0, 1 - facet * 3.5) * max(0, 1 - abs(x - 162) / 120);
      const crest = max(0, cap - 0.65);
      const shade =
        91 +
        z * 45 +
        fade * (21 * h + 23 * slope + 9 * curl + 4 * scatter + glint * 54 + crest * 24) +
        z * (14 * ripple + 6 * sin(riffle + scatter));
      const color = clamp(round(shade), 48, 218);
      const edge = abs(slope + 0.35 * ripple - 0.22);
      const froth = cap + 0.15 * ripple + 0.14 * sin(0.53 * u - 0.66 * v + t * 3 + 0.81 * scatter);
      const c = froth > 1.19 && edge < 0.34 && fade > 0.36 ? round(237 + 10 * scatter) : color;
      for (let row = max(45, prev + 1); row <= min(159, y); row++)
        pic[row * 240 + x] = round(ink + ((c - ink) * (row - prev)) / (y - prev));
      prev = y;
      ink = c;
    }
  }
  return pic;
}

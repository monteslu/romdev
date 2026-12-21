import { rider } from './art.js';
import { source as read } from './common.js';
import { track } from './bay.js';
export function source(name, views = 120, fullRate = false) {
  if (name !== 'slalom.s') return read(name);
  const { direction, lead } = track(16);
  return (
    read(name)
      .replace('DISTANCE_SCALE', fullRate ? '1' : '2')
      .replace('CLIMB_MASK', fullRate ? '3' : '1')
      .replace('GLIDE_MASK', fullRate ? '7' : '3') +
    table('headings', 192, (i) => direction[i]) +
    table('progressView', 192, (i) => Math.floor((i * views) / 192)) +
    table('bends', 192, (i) => Math.round(lead[i] * 0.51))
  );
}
export function surfSprite(n, w, h) {
  const phase = [1, 2, 4, 5].indexOf(n & 7);
  if (phase < 0) return riderSprite(n, w, h);
  return landingSprite(phase, w, h);
}
export function landingSprite(phase, w, h) {
  const data = riderSprite(3, w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = Math.abs(x + 0.5 - w / 2) / w,
        v = (h - y) / h;
      const crest = [0.36, 0.64, 0.53, 0.28][phase] * (1 + Math.sin(x * 4.2 + phase) * 0.22);
      if (
        u > 0.09 &&
        v < crest &&
        v > 0.05 &&
        u > 0.12 + v * 0.4 &&
        ((x * 7 + y * 13 + phase) % 11 > 1 || v < 0.18)
      )
        data[y * w + x] = v > crest - 0.09 || u > 0.31 ? 3 : 1;
    }
  return data;
}
export const table = (name, n, f) =>
  name + ': .byte ' + Array.from({ length: n }, (_, i) => f(i) & 255).join(',') + '\n';
export function riderSprite(n, w, h) {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const j = Math.floor((y * 34) / h),
        i = Math.floor((x * 29) / w - 3 - ((n & 7) - 3) * (1 - j / 29));
      const c = rider[j]?.[i];
      if (c && c !== ' ') data[y * w + x] = '0123f'.includes(c) ? 1 : 'ed'.includes(c) ? 2 : 3;
      else if (j >= 21) {
        // The plume trails the outside of a carve. Break the edge into spray.
        const phase = (n >> 3) & 1,
          t = (j - 21) / 12;
        const trail = (x + 0.5) / w - 0.5 - ((n & 7) - 3) * 0.042 * t * t;
        const d = Math.abs(trail),
          salt = ((x * 17) ^ (y * 31) ^ (x * y * 3) ^ (phase * 47)) & 31;
        const crest = 0.26 + 0.26 * t + 0.038 * Math.sin(j * 1.4 + trail * 5 + phase * 3);
        if (
          (Math.abs(d - crest) < 0.045 + 0.07 * t && salt > 3) ||
          (t > 0.55 && d < 0.075 + (t - 0.55) * 0.3 && salt > 6) ||
          (d > crest && salt > 27)
        )
          data[y * w + x] = 3;
      }
    }
  return data;
}
// Paired pylons expand in perspective. Last two poses are the results.
export function ring(x, y, n, ratio = 1) {
  y *= ratio;
  n = Math.round(n);
  if (n === 15) return Math.abs(Math.abs(x) - Math.abs(y)) <= 2 && Math.abs(x) < 13 ? 3 : 0;
  if (n === 14)
    return (y < -1 && y > -14 && Math.abs(x) < 9 - y * 0.42) ||
      (Math.abs(x) < 2 && Math.abs(y) < 9) ||
      (y >= 8 && y <= 11 && Math.abs(x) < 9)
      ? 3
      : 0;
  const k = 0.32 + n * 0.056,
    dx = Math.abs(Math.abs(x) / k - 24),
    dy = y / k;
  // Floating kicker. The rails spread toward the camera, framing a white chevron.
  const u = Math.abs(x) / k;
  if (dy >= -11 && dy <= 8 && u < 19 + dy * 0.36)
    return dy < -9 ||
      dy > 6 ||
      u > 17 + dy * 0.36 ||
      Math.abs(dy + 6 - u * 0.45) < 1.65 ||
      (u < 8 && Math.abs(dy - 1 - u * 0.42) < 1.3)
      ? 3
      : 2;
  if (dy > -15 && dy < 10 && dx < (dy < 6 ? 3.1 + 0.12 * (dy + 14) : 6))
    return dy < -11 || (dy > -5 && dy < -1) || dy >= 6 ? 3 : 2;
  if (dx < 7 && dy >= 10 && dy < 13) return 3;
  return 0;
}

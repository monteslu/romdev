import { rider } from './art.js';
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

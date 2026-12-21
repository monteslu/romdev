import { channel } from './channel.js';
import { source, ring, surfSprite } from './slalom.js';
import { palette, sea } from './sea.js';
function crest(phase) {
  const data = Buffer.alloc(59 * 31 + 1);
  for (let j = 0; j < 59; j++) {
    data[j * 31] = 31;
    for (let i = 0; i < 116; i++) {
      const x = i - 58,
        y = (j - 29) * 2,
        r = Math.hypot(x, y),
        a = Math.atan2(x, y);
      const v =
        r - 7 - 3.2 * phase + Math.sin(5 * a + phase * 0.3) + 0.57 * Math.cos(12 * a + phase * 0.24);
      const c = ring(x * 0.85, y * 0.78, phase);
      data[j * 31 + 1 + (i >> 2)] |= c << (6 - (i & 3) * 2);
    }
  }
  return data;
}
export function makeProject() {
  const data = Buffer.alloc(524288);
  for (let n = 0; n < 48; n++) {
    const f = channel(sea(160, 102, n / 48), 160, 102, n / 48, 51),
      start = 32768 + n * 10240;
    for (let i = 0; i < 8160; i++) data[start + i] = 16 * f[2 * i] + f[2 * i + 1];
    crest(n % 16).copy(data, start + 8192);
  }
  const pal = Buffer.from([
    ...palette.map((c) => (c >> 12) & 15),
    ...palette.map((c) => (c >> 20) | (c & 240)),
  ]);
  return {
    ext: 'lnx',
    sources: {
      'main.s':
        source('lynx.s') +
        '\n' +
        source('slalom.s', 128)
          .replaceAll('$a', '$c')
          .replace(/\b(tick|face|frame|buttons|init|score|advance|stop|power)\b/g, 'race_$1'),
    },
    files: { 'music.inc': source('lynx-music.inc'), 'palette.bin': pal, 'craft.bin': actors() },
    banks: data,
  };
}
function actors() {
  const data = Buffer.alloc(12 * 54);
  for (let n = 0; n < 12; n++)
    surfSprite(n >= 8 ? [1, 2, 4, 5][n - 8] : [3, 6, 3, 0][n & 3] + (n & 4 ? 8 : 0), 12, 18).forEach(
      (c, i) => (data[n * 54 + (i >> 2)] |= c << (6 - 2 * (i & 3))),
    );
  return data;
}

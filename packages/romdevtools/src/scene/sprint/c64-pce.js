import { channel } from './channel.js';
import { source, surfSprite, ring, table } from './slalom.js';
import { sea, palette } from './sea.js';
import { quantize } from './ridge-tiles.js';
export function bake(platform) {
  const c = platform === 'c64',
    out = Buffer.alloc((c ? 122 : 127) * 8192);
  const tiles = [];
  for (let n = 0; n < 60; n++) {
    const w = c ? 160 : 256,
      h = c ? 200 : 224,
      buf = channel(sea(w, h, n / 60), w, h, n / 60, c ? 72 : 112);
    const base = n * 16384 + (c ? 16384 : 57344);
    if (c) {
      const patterns = [];
      for (let i = 0; i < 1000; i++) {
        const tile = new Uint8Array(64);
        for (let k = 0; k < 32; k++) {
          const color = buf[(((i / 40) | 0) * 8 + (k >> 2)) * w + (i % 40) * 4 + (k & 3)];
          tile[k] = [0, 0, 0, 1, 1, 1, 2, 2, 3, 3, 0, 1, 2, 3, 1, 0][color];
        }
        patterns.push(tile);
      }
      const sky = quantize(patterns.slice(0, 360), 64);
      const ocean = quantize(patterns.slice(360), 192);
      ocean.forEach((t, i) => (sky[64 + i] = t));
      sky.forEach((t, i) => {
        if (!t) return;
        for (let k = 0; k < 32; k++) out[base + i * 8 + (k >> 2)] |= t[k] << (6 - 2 * (k & 3));
      });
      patterns.forEach((t, i) => (out[base + 2048 + i] = (i < 360 ? 0 : 64) + t.id));
    } else {
      for (let i = 0; i < 896; i++) {
        const tile = Uint8Array.from(
          { length: 64 },
          (_, k) => buf[(i >> 5) * 2048 + (k >> 3) * 256 + (i & 31) * 8 + (k & 7)],
        );
        tiles.push(tile);
      }
    }
  }
  if (!c) {
    const encode = (t, id) => {
      for (const [k, v] of t.entries())
        for (let p = 0; p < 4; p++)
          out[id * 32 + (k >> 3) * 2 + (p & 1) + (p >> 1) * 16] |= ((v >> p) & 1) << (7 - (k & 7));
    };
    const coastTiles = tiles.filter((_, i) => i % 896 < 448);
    quantize(coastTiles, 320).forEach(encode);
    const seaTiles = tiles.filter((_, i) => i % 896 >= 448);
    quantize(seaTiles, 940).forEach((t, i) => encode(t, i + 320));
    for (let n = 0; n < 60; n++) {
      for (let i = 0; i < 896; i++)
        out.writeUInt16LE(
          512 + (i < 448 ? coastTiles[n * 448 + i].id : 320 + seaTiles[n * 448 + i - 448].id),
          57344 + n * 16384 + i * 2,
        );
    }
  }
  function sprite(offset, w, h, pixel) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = pixel(x, y);
        if (c) out[offset + 3 * y + (x >> 2)] |= v << (6 - 2 * (x & 3));
        else
          for (let p = 0; p < 2; p++)
            out[offset + 128 * (y >> 4) + p * 32 + 2 * (y % 16) + 1 - (x >> 3)] |=
              ((v >> p) & 1) << (7 - (x & 7));
      }
  }
  for (let n = 0; n < 32; n++) {
    const w = c ? 12 : 16,
      h = c ? 21 : 32,
      b = surfSprite(n, w, h);
    sprite(c ? n * 64 : 49152 + n * 256, w, h, (x, y) => b[y * w + x]);
  }
  for (let n = 0; n < 16; n++) {
    for (let k = 0; k < (c ? 6 : 60); k++) {
      if (c)
        sprite(2048 + (6 * n + k) * 64, 12, 21, (x, y) =>
          ring((x + 12 * (k % 3) - 18) * 1.95, y + 21 * ((k / 3) | 0) - 21, n, 1.58),
        );
      else
        sprite(57344 + n * 16384 + 2048 + k * 128, 16, 16, (x, y) => {
          const dx = x + (k % 12) * 16 - 96,
            dy = y + ((k / 12) | 0) * 16 - 40;
          return ring(dx * 0.4, dy, n, 0.83);
        });
    }
  }
  const colors = palette.map((v) => ((v >> 13) & 7) * 64 + ((v >> 21) & 7) * 8 + ((v >> 5) & 7));
  return {
    files: { 'views.bin': out },
    game: source('slalom.s', 120, !c),
    main: source(platform + '.s').replace('COLORS', colors.join(',')),
    table:
      table('screenX', 160, (i) => (c ? i * 2 : Math.round(i * 1.6))) +
      table('screenHi', 160, (i) => (c ? i >> 7 : 0)),
  };
}

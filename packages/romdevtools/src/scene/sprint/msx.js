import { track } from './bay.js';
import { readFileSync } from 'node:fs';
import { bake, table, palette, actor } from './water-tiles.js';
const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const rgbs = palette.slice();
rgbs[0] = 0;
rgbs[15] = palette[0];
const fixed = [1, 4, 4, 4, 5, 7, 7, 7, 15, 15, 12, 2, 3, 11, 9, 6];
const inks = [15, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
// Choose the best pair of inks independently on each SCREEN 2 scanline.
function write(data, id, tile, plus) {
  const ink = plus ? inks : fixed;
  for (let j = 0; j < 8; j++) {
    let row = tile.slice(j * 8, j * 8 + 8);
    if (id >= 256 && !plus && row.every((c) => c < 10)) {
      // A TMS9918 has just three blue inks. Dither between the two
      // closest ones on gentle gradients, retaining the brighter crest.
      const level = [0, 0, 0, 0.28, 1, 1.66, 2, 2.25, 2.66, 3];
      const pair = [3, 4, 6, 9];
      const low = Math.floor(Math.min(...Array.from(row, (i) => level[i]))),
        high = Math.ceil(Math.max(...Array.from(row, (i) => level[i])));
      const a = fixed[pair[low]],
        b = fixed[pair[high]];
      let mask = 0;
      for (let x = 0; x < 8; x++) {
        const threshold = [0.15, 0.7, 0.9, 0.4][(x & 1) + (j & 1) * 2];
        mask = mask * 2 + Number(level[row[x]] - low > (high - low) * threshold);
      }
      data[id * 8 + j] = mask;
      data[6144 + id * 8 + j] = b * 16 + a;
      continue;
    }
    const set = [...new Set(row)];
    let best = Infinity;
    for (const a of set)
      for (const b of set) {
        let bits = 0,
          err = 0;
        for (const c of row) {
          const cost = (i) => (c === i ? 0 : c < 10 && i < 10 ? (c - i) ** 2 : 24);
          const x = cost(a),
            y = cost(b);
          err += Math.min(x, y);
          bits = bits * 2 + Number(y < x);
        }
        if (err < best) {
          best = err;
          data[id * 8 + j] = bits;
          data[6144 + id * 8 + j] = ink[b] * 16 + ink[a];
        }
      }
  }
}
export function makeProject(plus = false) {
  const { banks, maps, stamps } = bake(256, 192, 'msx');
  const rom = Buffer.alloc(1 << 20),
    patterns = rom.subarray(61 * 16384);
  banks.forEach((bank, n) => bank.forEach((tile, i) => write(patterns, n * 256 + i, tile, plus)));
  const actors = Buffer.alloc(12 * 192);
  for (let n = 0; n < 12; n++) {
    const pixels = actor(((n / 3) | 0) * 2, n % 3);
    pixels.forEach((c, i) => {
      if (!c) return;
      const x = i % 16,
        y = i >> 4,
        layer = c === 4 ? 2 : c - 1;
      actors[192 * n + (y >> 4) * 96 + layer * 32 + (y & 15) + (x >> 3) * 16] |= 128 >> (x & 7);
    });
  }
  maps.forEach((m, i) => {
    const base = (i + 1) * 16384;
    rom.set(m, base);
    rom.set(actors, base + 1024);
  });

  stamps.forEach((s, i) => {
    if (s.length / 3 > 255) throw Error('too many ripple tiles');
    rom.set([s.length / 3, ...s], (i + 1) * 16384 + 4096);
  });
  const paletteBytes = rgbs.flatMap((c) => [((c >> 17) & 112) | ((c >> 5) & 7), (c >> 13) & 7]);
  return {
    language: 'c',
    ext: 'rom',
    sources: {
      'msx_crt0.s': read('msx_crt0.s'),
      'main.c':
        '#define PLUS ' +
        Number(plus) +
        '\n' +
        table('palette', paletteBytes) +
        table(
          'yawTable',
          track(48).direction.map((_, i) => Math.floor(i / 12)),
        ) +
        table(
          'drift',
          track(48).force.map((i) => i & 255),
        ) +
        table(
          'leadIn',
          track(48).lead.map((i) => i & 255),
        ) +
        read('msx.c').replace('/*PAD*/', read('water-pad.c')),
    },
    banks: rom,
  };
}

import { track } from './bay.js';
import { readFileSync } from 'node:fs';
import { palette, bake, tileActor, table } from './water-tiles.js';
const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const rgb = [
  ...palette,
  ...[0, 1, 2, 2, 3, 4, 5, 7, 8, 9, 0, 0].map((i) => palette[i]),
  0x120e24,
  0xff5914,
  0xfff9dd,
  0x3adcf0,
];
const sega = [
  0x10, 0x20, 0x24, 0x34, 0x38, 0x39, 0x3d, 0x3e, 0x3f, 0x3f, 0x14, 0x18, 0x1e, 0x2f, 0x07, 0x12, 0, 0x20,
  0x20, 0x24, 0x34, 0x38, 0x39, 0x3d, 0x3f, 0x3f, 0x10, 0x14, 0, 7, 63, 62,
];
export function makeProject(gg = false) {
  const {
    banks: [tiles],
    maps,
    stamps,
  } = gg ? bake(160, 144, 'sega') : bake(256, 192, 'sega');
  const rom = Buffer.alloc(1 << 20),
    patterns = rom.subarray((gg ? 51 : 59) * 16384);
  function pack(tile, id) {
    tile.forEach((p, j) => {
      for (let b = 0; b < 4; b++) patterns[id * 32 + (j >> 3) * 4 + b] |= ((p >> b) & 1) << (7 - (j & 7));
    });
  }
  tiles.forEach(pack);
  // Mode 4 leaves sixteen patterns between the two name tables.
  if (!gg)
    for (let phase = 0; phase < 6; phase++)
      for (let side = 0; side < 2; side++) {
        const reflection = Array.from({ length: 64 }, (_, k) => {
          const y = k >> 3,
            u = 8 * side + (k & 7) - 7.5 + 1.9 * Math.sin(y * 2 + phase * 1.047);
          if (y & 1 || Math.abs(u) > 7 - y * 0.53) return 0;
          return y < 4 && Math.abs(u) < 3 ? 3 : 10;
        });
        pack(reflection, 432 + phase * 2 + side);
      }
  if (!gg)
    for (let i = 0; i < 4; i++)
      pack(
        Array.from({ length: 64 }, (_, k) => {
          const x = (k & 7) - 3.5,
            y = (k >> 3) - 3.5;
          return x * x + y * y * 0.63 < 6 - i * 1.68 ? 14 : (k === 7 || k === 41) && i < 3 ? 8 : 0;
        }),
        444 + i,
      );
  // Four stages of two moving points of reflected light.
  if (!gg)
    for (let i = 0; i < 4; i++)
      pack(
        Array.from({ length: 64 }, (_, k) => {
          const x = Math.abs((k & 7) - 3),
            y = Math.abs((k >> 3) - 3);
          const r = [0, 1, 3, 1][i];
          if (!r) return 0;
          if ((x === 0 && y <= r) || (y === 0 && x <= r)) return 14;
          return r === 3 && x + y <= 2 ? 7 : 0;
        }),
        496 + i,
      );
  const actors = Buffer.alloc(72 * 32);
  for (let n = 0; n < 12; n++)
    tileActor(((n / 3) | 0) * 2, n % 3, (t, j) => {
      t.forEach((p, i) => {
        for (let b = 0; b < 4; b++)
          actors[32 * (n * 6 + j) + (i >> 3) * 4 + b] |=
            (((!gg && n % 3 === 2 && p === 4 ? 4 : p ? p + 11 : 0) >> b) & 1) << (7 - (i & 7));
      });
    });
  for (let i = 0; i < 48; i++) {
    const off = (i + 2) * 16384;
    maps[i].forEach((t, j) =>
      rom.writeUInt16LE(t, off + 2 * (gg ? 102 + ((j / 20) | 0) * 32 + (j % 20) : j)),
    );
  }

  stamps.forEach((s, i) => {
    const stride = 3;
    if (s.length / stride > 255) throw Error('too many ripple tiles');
    rom.set([s.length / stride, ...s], (i + 2) * 16384 + 4096);
  });
  const colors = gg ? rgb.flatMap((v) => [((v >> 20) & 15) | ((v >> 8) & 240), (v >> 4) & 15]) : sega;
  return {
    language: 'c',
    ext: gg ? 'gg' : 'sms',
    sources: {
      'main.c':
        '#define GEAR ' +
        Number(gg) +
        '\n' +
        table('colors', colors) +
        table('craft', actors) +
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
        read('sms.c').replace('/*PAD*/', read('water-pad.c')),
    },
    banks: rom,
  };
}

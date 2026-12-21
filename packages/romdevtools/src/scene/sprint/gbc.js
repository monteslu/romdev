import { track } from './bay.js';
import { readFileSync } from 'node:fs';
import { bake, palette, tileActor } from './water-tiles.js';
const ramps = [
  [1, 3, 6, 9],
  [10, 11, 12, 9],
  [1, 5, 7, 9],
  [1, 14, 13, 9],
  [3, 5, 6, 7],
  [1, 11, 6, 7],
  [1, 3, 5, 7],
  [3, 5, 7, 9],
];
const monoTone = [0, 0.25, 0.6, 1, 1.3, 1.6, 2, 2.3, 2.7, 3, 0.1, 0.7, 1.5, 2.5, 1, 0.2];
const packColor = (c) => [((c >> 19) & 31) | ((c >> 6) & 224), ((c >> 14) & 3) | ((c >> 1) & 124)];
const channels = (c) => [c >> 16, (c >> 8) & 255, c & 255];
const difference = (a, b) => channels(a).reduce((sum, c, i) => sum + (c - channels(b)[i]) ** 2, 0);
function pack(tile, dst, id) {
  tile.forEach((c, i) => {
    for (let p = 0; p < 2; p++) dst[id * 16 + (i >> 3) * 2 + p] |= ((c >> p) & 1) << (7 - (i & 7));
  });
}
export function makeProject(mono = false) {
  const {
    banks: [tiles],
    maps,
    stamps,
  } = bake(160, 144, 'gb');
  const pattern = Buffer.alloc(4096),
    attr = Buffer.alloc(576),
    sprite = Buffer.alloc(1152);
  const colors = Buffer.from([
    ...ramps.flat().flatMap((i) => packColor(palette[i])),
    ...[0, 0x0d1021, 0xff5a19, 0xfffada, 0, 0x102852, 0x2988be, 0x7ae8ff].flatMap(packColor),
  ]);
  const bright = tiles.map((t, id) => {
    let best = Infinity,
      slot = 0,
      indices;
    for (const [i, ramp] of ramps.entries()) {
      let cost = 0;
      const s = t.map((c) => {
        const d = ramp.map((k) => difference(palette[c], palette[k]));
        const e = Math.min(...d);
        cost += e;
        return d.indexOf(e);
      });
      if (cost < best) {
        best = cost;
        slot = i;
        indices = s;
      }
    }
    if (mono || id >= 72)
      indices = t.map((c, i) => {
        const l = mono ? monoTone[c] : Math.max(0, (c - 1) * 0.4);
        const threshold = [0.125, 0.625, 0.875, 0.375][(i & 1) + ((i >> 2) & 2)];
        return Math.min(3, Math.floor(l + threshold));
      });
    pack(indices, pattern, id ^ 128);
    return slot;
  });
  for (let j = 0; j < 360; j++) attr[((j / 20) | 0) * 32 + (j % 20)] = 0;
  for (let n = 0; n < 12; n++)
    tileActor(((n / 3) | 0) * 2, n % 3, (t, j) =>
      pack(
        t.map((v) => (v === 4 ? 2 : v)),
        sprite,
        n * 6 + j,
      ),
    );
  let asm = (mono ? 'DEF DMG EQU 1\n' : '') + readFileSync(new URL('gbc.asm', import.meta.url), 'utf8');
  const world = Buffer.alloc(48 * 16384);
  for (let j = 0; j < 48; j++) {
    const start = j * 16384;
    maps[j].forEach((v, k) => (world[start + 32 * ((k / 20) | 0) + (k % 20)] = v));
    maps[j]
      .slice(0, 120)
      .forEach((v, k) => (world[start + 576 + 32 * Math.floor(k / 20) + (k % 20)] = bright[v]));
    const s = stamps[j];
    world.set([s.length / 3, ...s], start + 1024);
    asm +=
      '\nSECTION "Phase' +
      j +
      '",ROMX[$4000],BANK[' +
      (j + 1) +
      ']\n INCBIN "ocean.bin",' +
      start +
      ',16384\n';
  }
  return {
    ext: mono ? 'gb' : 'gbc',
    asm:
      asm +
      '\nSECTION "Helm", ROM0\nTurnTable: db ' +
      track(24).direction.map((_, i) => Math.floor(i / 6) + 1) +
      '\nPushTable: db ' +
      track(24).force.map((i) => i & 255) +
      '\nLookTable: db ' +
      track(24).lead.map((i) => i & 255) +
      '\n',
    files: {
      'patterns.bin': pattern,
      'ocean.bin': world,
      'actors.bin': sprite,
      'colors.bin': colors,
      'attributes.bin': attr,
    },
  };
}

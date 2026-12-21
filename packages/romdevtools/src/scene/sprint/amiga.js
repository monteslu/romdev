import course from './atoll.json' with { type: 'json' };
import { inlet } from './inlet.js';
import { rider, buoy, ramp } from './art.js';
import { horizonView } from './bay.js';
import { engine, source } from './common.js';
import { sea, palette } from './sea.js';
import { quantize } from './amiga-tiles.js';
export function makeProject() {
  // Pre-shift each lean pose into interleaved keep masks and four planes.
  const hero = Buffer.alloc(13 * 37 * 60);
  for (let lean = -12; lean <= 12; lean += 2)
    for (let y = 0; y < 37; y++) {
      const base = (((lean + 12) / 2) * 37 + y) * 60;
      hero.fill(255, base, base + 12);
      const row = rider[Math.floor((y * 29) / 37)];
      for (let x = 0; x < 29; x++) {
        const c = parseInt(row[Math.floor((x * 23) / 29)], 16);
        if (Number.isNaN(c)) continue;
        const px = 48 + Math.trunc(lean / 2) - 14 + x + Math.floor((lean * (37 - y)) / 37);
        const off = base + (px >> 3),
          bit = 128 >> (px & 7);
        hero[off] &= ~bit;
        for (let plane = 0; plane < 4; plane++) if (c & (1 << plane)) hero[off + (plane + 1) * 12] |= bit;
      }
    }
  // Pack each row as a keep mask plus four interleaved plane bytes.
  // Several scales share the same source rows, even on the largest jump.
  const strips = [], addresses = [];
  for (const [art, paint] of [[buoy, 14], [buoy, 13], [ramp, 14],
      ...[12, 5, 13, 6, 11].map(c => [rider, c])]) {
    const w = art === ramp ? 24 : art === rider ? 23 : 14;
    for (let blocks = 1; blocks <= (art === ramp ? 21 : 6); blocks++) {
      addresses.push(strips.length);
      for (let y = 0; y < art.length; y++) {
        const row = art[y].padEnd(w);
        for (let b = 0; b < blocks; b++) {
          const bytes = [255, 0, 0, 0, 0];
          for (let i = 0; i < 8; i++) {
            const x = Math.floor((8 * b + i + 0.5) * w / (8 * blocks));
            let c = parseInt(row[art === buoy && paint === 13 ? w - 1 - x : x], 16);
            if (Number.isNaN(c)) continue;
            if (c === 14) c = paint;
            else if (c === 15 && paint !== 14) c = paint === 13 ? 14 : 1;
            bytes[0] &= ~(128 >> i);
            for (let k = 0; k < 4; k++) if (c & (1 << k)) bytes[k + 1] |= 128 >> i;
          }
          strips.push(...bytes);
        }
      }
    }
  }
  const tiles = [],
    sky = [];
  for (let i = 0; i < 24; i++) {
    const f = horizonView(sea(320, 200, i / 24), 320, 200, i / 24);
    for (let t = 0; t < 1000; t++) {
      // A 32x2 tile transfers one full longword per plane per line.
      const loc = 32 * (t % 10) + 640 * ((t / 10) | 0);
      const tile = Uint8Array.from({ length: 64 }, (_, k) => f[loc + (k >> 5) * 320 + (k & 31)]);
      if (t < 320) {
        sky.push(tile);
      } else tiles.push(tile);
    }
  }
  const maps = Buffer.alloc(48000),
    atlas = Buffer.alloc(32768);
  const pats = quantize(sky, 320).concat(quantize(tiles, 704));
  for (let i = 0; i < 24000; i++) {
    let j = i % 1000;
    maps.writeUInt16BE(
      32 *
        (j < 320 ? sky[((i / 1000) | 0) * 320 + j].id : 320 + tiles[((i / 1000) | 0) * 680 + j - 320].id),
      i * 2,
    );
  }
  pats.forEach((p, i) =>
    p.forEach((c, n) => {
      for (let j = 0; j < 4; j++)
        atlas[32 * i + (n >> 5) * 16 + j * 4 + ((n >> 3) & 3)] |= ((c >> j) & 1) << (7 - (n & 7));
    }),
  );
  const pal = palette.map((c) => ((c >> 12) & 3840) | ((c >> 8) & 240) | ((c >> 4) & 15));
  const { buf, defs } = inlet('amiga');
  // Store only occupied bytes of the course outline. The moving pips
  // still follow the same projected track coordinates as the other builds.
  const outline = new Map();
  for (const [x, z] of course.track) {
    const u = 40 + 197 + ((x + 2320) >> 8), v = 11 + 130 + ((z + 3560) >> 8);
    const at = 160 * v + (u >> 3);
    outline.set(at, (outline.get(at) || 0) | (128 >> (u & 7)));
  }
  const code = source('amiga.c')
    .replace('// OUTLINE', [...outline].map(([at, mask]) =>
      `page[${at}] &= ${255 ^ mask}; page[${at+40}] &= ${255 ^ mask}; page[${at+80}] &= ${255 ^ mask}; page[${at+120}] |= ${mask};`).join('\n'))
    .replace('// PALETTE', 'static const unsigned short palette[]={' + pal + '};')
    .replace('// GAME', source('m68k.h') + 'static const U rowOffsets[]={' + addresses + '};\n' + defs + engine() + source('inlet.h'));
  return {
    language: 'c',
    ext: 'adf',
    sources: { 'main.c': code, 'assets.s': source('amiga.s') },
    files: {
      'hero.bin': hero,
      'strips.bin': Buffer.from(strips),
      'inlet.bin': buf,
      'maps.bin': maps,
      'atlas.bin': atlas,
      'stamp.bin': Buffer.from(
        Array.from({ length: 512 }, (_, n) => ((n >> 2) & (1 << (n & 3)) ? 128 >> (n >> 6) : 0)),
      ),
    },
  };
}

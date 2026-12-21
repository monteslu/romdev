import { channel } from './channel.js';
import { source, surfSprite, ring, table } from './slalom.js';
import { sea } from './sea.js';
export function makeProject() {
  const views = Buffer.alloc(31 * 16384);
  const fixed = Buffer.alloc(12288);
  for (let n = 0; n < 30; n++) {
    const b = views.subarray(n * 16384);
    const pix = channel(sea(160, 208, n / 30), 160, 208, n / 30, 88);
    for (let i = 0; i < 26; i++) {
      const at = ((i / 6) | 0) * 2048 + 40 * (i % 6);
      for (let j = 0; j < 8; j++) {
        let land = 0;
        for (let y = 0; y < 8; y++)
          for (let x = 0; x < 20; x++) if (pix[(8 * i + y) * 160 + j * 20 + x] >= 10) land++;
        // Keep one sky palette across the entire horizon. Switching a
        // 20x8 cell to the land palette made clouds flash green on turns.
        const pal = i < 6 ? 3 : land >= 12 ? 4 : i < 17 ? 0 : 1;
        b[0xb00 + 8192 + i * 8 + j] = (pal << 5) + 27;
        const lut = [
          [0, 0, 0, 1, 1, 2, 2, 3, 3, 3],
          [0, 0, 0, 0, 1, 1, 2, 2, 3, 3],
          [0, 0, 0, 1, 1, 1, 2, 2, 3, 3],
          [0, 0, 0, 2, 2, 2, 2, 2, 3, 3, 0, 1, 1, 3, 3, 0],
          [0, 0, 0, 1, 1, 1, 3, 3, 3, 3, 0, 2, 2, 3, 3, 0],
        ][pal];
        for (let y = 0; y < 8; y++)
          for (let x = 0; x < 20; x++) {
            let index = pix[(8 * i + y) * 160 + j * 20 + x];
            b[at + 256 * (7 - y) + 5 * j + (x >> 2)] |= (lut[index] ?? 1) << (6 - 2 * (x & 3));
          }
      }
    }
    for (let y = 0; y < 56; y++)
      for (let x = 0; x < 120; x++) {
        const val = ring((x - 60) * 0.53, y - 28, n % 16, 1.26);
        b[0x3000 + 256 * (7 - (y & 7)) + 30 * (y >> 3) + (x >> 2)] |= val << (6 - 2 * (x & 3));
      }
  }
  for (let i = 0; i < 64; i++) {
    const pixels = surfSprite(i & 7, 16, 32);
    for (let j = 0; j < 512; j++) {
      const y = (j >> 4) + (i >> 3);
      fixed[2048 * ((i / 12) | 0) + 20 * (i % 12) + (y >> 3) * 4 + 256 * (7 - (y & 7)) + ((j & 15) >> 2)] |=
        pixels[j] << (6 - 2 * (j & 3));
    }
  }
  let asm =
    '.segment "HEADER"\n.byte 1,"ATARI7800       "\n.byte "REEF RUSH  "\n.res 21,0\n.byte 0,8,0,0,16,0,1,1\n';
  for (let i = 0; i < 31; i++)
    asm += '.segment "V' + i + '"\n.incbin "views.bin", ' + i * 16384 + ',16384\n';
  asm +=
    source('atari7800.s') +
    source('slalom.s', 128, true) +
    table('sprLo', 64, (i) => (i % 12) * 20) +
    table('sprHi', 64, (i) => 192 + ((i / 12) | 0) * 8);
  return {
    asm,
    cfg: source('atari7800.cfg'),
    ext: 'a78',
    files: { 'fixed.bin': fixed, 'views.bin': views },
  };
}

import { channel } from './channel.js';
import { source, surfSprite, ring, table } from './slalom.js';
import { sea } from './sea.js';
export function makeProject() {
  const views = Buffer.alloc(15 * 32768);
  for (let i = 0; i < 60; i++) {
    const pix = channel(sea(160, 96, i / 60), 160, 96, i / 60, 38);
    for (let k = 0; k < pix.length; k++) {
      const val = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 0, 1, 2, 3, 1, 0][pix[k]];
      views[i * 8192 + (k >> 2)] |= val << (6 - 2 * (k & 3));
    }
    if (i >= 16) continue;
    for (let y = 0; y < 26; y++)
      for (let x = 0; x < 128; x++) {
        const v = ring((x - 64) * 0.5, y - 13, i, 2.38),
          b = 6 - 2 * (x & 3);
        const ad = i * 8192 + 4096 + y * 32 + (x >> 2);
        if (v) views[ad] |= 3 << b;
        views[ad + 1024] |= [0, 0, 0, 3][v] << b;
      }
  }
  const sprites = Buffer.alloc(32 * 128);
  for (let i = 0; i < 32; i++) {
    const data = surfSprite(i, 12, 28);
    for (let y = 0; y < 28; y++)
      for (let x = 0; x < 12; x++) {
        const c = data[y * 12 + x];
        if (!c) continue;
        const layer = x < 2 || x > 9 || c === 1 ? (x < 8 ? 2 : 3) : 3 - c;
        sprites[i * 128 + 32 * layer + y] |= 128 >> (x - [2, 2, 0, 8][layer]);
      }
  }
  views.set(sprites, 20 * 8192 + 4096);
  const banks = Array.from({ length: 15 }, (_, i) => i);
  const cfg =
    'MEMORY {\n' +
    banks.map((i) => 'B' + i + ': start=$4000,size=$8000,file=%O;').join('\n') +
    '\nRAM:start=$0400,size=$2c00,file=""; ROM:start=$4000,size=$8000,file=%O,fill=yes,fillval=$ff; }\nSEGMENTS {\n' +
    banks.map((i) => 'V' + i + ':load=B' + i + ',type=ro;').join('\n') +
    '\nGAME:load=ROM,run=RAM,type=ro,align=$100; BOOT:load=ROM,type=ro; FOOTER:load=ROM,type=ro,start=$bffd; }';
  const asm =
    banks.map((i) => '.segment "V' + i + '"\n.incbin "views.bin",' + i * 32768 + ',32768').join('\n') +
    '\n' +
    source('atari5200.s') +
    '\n' +
    table('rowLo', 96, (i) => 40 * i) +
    table('rowHi', 96, (i) => (40 * i) >> 8) +
    '\n';
  return {
    cfg,
    asm,
    ext: 'a52',
    files: {
      'views.bin': views,
      'craft.bin': sprites,
      'swim.inc': source('slalom.s'),
    },
  };
}

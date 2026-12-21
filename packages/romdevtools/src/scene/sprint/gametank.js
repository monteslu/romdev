import { channel } from './channel.js';
import { source as read, surfSprite, ring, table } from './slalom.js';
import { sea } from './sea.js';
export function makeProject() {
  const palette = [
    0x88, 0xb9, 0xba, 0xbb, 0xbc, 0xbd, 0xbe, 0xbf, 0x06, 0x07, 0xc9, 0xfa, 0xfd, 0x2f, 0x3e, 0x3b,
  ];
  const data = Buffer.alloc(127 * 16384);
  for (let n = 0; n < 24; n++) {
    data.set(
      channel(sea(128, 128, n / 24), 128, 128, n / 24, 53).map((v) => palette[v]),
      (n + 96) * 16384,
    );
  }
  for (let n = 0; n < 32; n++)
    data.set(
      surfSprite(n, 16, 32).map((v) => (n < 16 ? [0, 0x88, 0x3e, 7] : [0, 0xb9, 0xbb, 0xbe])[v]),
      120 * 16384 + n * 512,
    );
  for (let n = 0; n < 16; n++) {
    let i = n * 16384;
    for (let y = -24; y < 24; y++) {
      let row = [];
      for (let x = -58; x <= 58; x++) {
        const val = ring(x * 0.56, y, n, 1.4);
        if (val) row.push(x & 255, [0, 0xba, 0x3e, 7][val]);
      }
      data[i++] = row.length;
      data.set(row, i);
      i += row.length;
    }
  }
  const source =
    read('gametank.s') +
    read('slalom.s', 128) +
    table('scaleX', 160, (n) => Math.floor(n * 0.8)) +
    table('scaleY', 192, (n) => Math.floor(n * 0.64)) +
    table('wave', 256, (i) => Math.round(23 * Math.sin((i * Math.PI) / 128)));
  return {
    ext: 'gtr',
    sources: {
      'main.s': source,
      'game.cfg':
        'MEMORY { ROM: start=$c000,size=$4000,file=%O,fill=yes; } SEGMENTS { CODE: load=ROM,type=ro; VECTORS: load=ROM,type=ro,start=$fffa; }',
    },
    banks: data,
  };
}

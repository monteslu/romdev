import { rock, shore } from './coast.js';
import { engine, source } from './common.js';
import { surface, inks, horizon } from './gba-sky.js';
export function makeProject() {
  const { data: cliffs, points } = shore();
  return {
    language: 'c',
    ext: 'gba',
    sources: {
      'main.c':
        '__asm__(' +
        JSON.stringify(source('gba-bank.s')) +
        ');\n' +
        source('gba.c').replace(
          '// GAME',
          engine() +
            '\nstatic const short coast[][3]={' +
            points.map((p) => '{' + p + '}').join(',') +
            '};\n' +
            source('coast.h'),
        ),
    },
    banks: buildBanks(cliffs),
  };
}

function buildBanks(cliffs) {
  const data = Buffer.alloc(16 << 20);
  data.set(horizon(), 0x11000);
  data.set(cliffs, 0xa00000);
  for (let n = 1; n < 4096; n++) data.writeUInt32LE(Math.floor(0x1000000 / n), 0xb00000 + n * 4);
  inks
    .slice(0, 48)
    .concat(
      Array.from({ length: 192 }, (_, i) => inks[48 + Math.round((i * 207) / 191)]),
      rock,
    )
    .forEach((c, i) =>
      data.writeUInt16LE(((c >> 19) & 31) | ((c >> 6) & 992) | ((c << 7) & 31744), 65536 + i * 2),
    );
  for (let f = 0; f < 256; f++)
    data.set(
      surface(f).map((v) => (v < 48 ? v : 48 + Math.round(((v - 48) * 191) / 207))),
      131072 + 38400 * f,
    );
  return data;
}

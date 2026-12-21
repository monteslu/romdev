import { channel } from './channel.js';
import { source } from './slalom.js';
import { sea } from './sea.js';
export function makeProject() {
  // Seven gates on the TIA. Match the heading to the direction in
  // which the player must carve. Ease into and out of each corner.
  const route = [0, 0, -13, 8, 25, 9, -6, 0];
  const turn = Array.from({ length: 77 }, (_, i) => {
    const gate = Math.floor(i / 11),
      t = (i % 11) / 10;
    return (88 + Math.round(route[gate] + (route[gate + 1] - route[gate]) * t * t * (3 - 2 * t))) % 88;
  });
  const image = Buffer.alloc(44 * 2048);
  for (let a = 0; a < 88; a++) {
    const p = channel(sea(40, 84, (a >> 1) / 32), 40, 84, a / 88, 30, turn[Math.floor((a * 77) / 88)] / 88);
    const tones = p.map((v, i) => {
      const y = (i / 40) | 0;
      if (y < 12) return v >= 8 ? 3 : v >= 7 ? 1 : 0;
      if (y < 30) return v === 10 ? 2 : v >= 11 || (v >= 7 && y > 16) ? 3 : 0;
      if (y < 34) return v > 6 ? 2 : 0;
      const light = v - 2.6 - (3.5 * (y - 24)) / 60;
      return light > 1.2 ? 3 : light > 0.25 ? 2 : light > -0.25 ? 1 : 0;
    });
    for (let y = 0; y < 84; y++) {
      for (let x = 0; x < 40; x++) {
        const bit = x % 20;
        const mask = bit < 4 ? 16 << bit : bit < 12 ? 128 >> (bit - 4) : 1 << (bit - 12);
        for (let plane = 0; plane < 2; plane++) {
          // Four 256-byte pages per phase. Each stores the six TIA
          // playfield registers in columns of 42 bytes for indexed reads.
          const strip = (x >= 20 ? 3 : 0) + (bit < 4 ? 0 : bit < 12 ? 1 : 2);
          const offset = a * 1024 + (2 * (y % 2) + plane) * 256 + strip * 42 + (y >> 1);
          if (tones[y * 40 + x] & (1 << plane)) image[offset] |= mask;
        }
      }
    }
  }
  // Last trophy starts at 608. The kernel reads through offset 668.
  const rings = Buffer.alloc(672);
  // Player 1 is stretched to four clocks per bit. Rows are read
  // bottom-up. Grow the foot of the ramp and cut a chevron into it.
  const decks = [
    [0x3c, 0x18],
    [0x7e, 0x7e, 0x3c, 0x18],
    [0xff, 0xff, 0x7e, 0x66, 0x3c, 0x18],
    [0xff, 0xff, 0xdb, 0x66, 0x7e, 0x7e, 0x3c, 0x3c],
    [0xff, 0xff, 0xff, 0xbd, 0x99, 0x66, 0x66, 0x7e, 0x3c, 0x3c],
  ];
  for (let n = 0; n < 13; n++) {
    const base = 256 * ((n / 5) | 0) + 48 * (n % 5) + 42;
    if (n < 11) {
      const deck = decks[Math.floor(n * decks.length / 11)];
      rings.set(deck, base - deck.length / 2);
      continue;
    }
    for (let y = -5; y <= 5; y++)
      for (let x = 0; x < 8; x++) {
        if (
          n === 11
            ? Math.abs(Math.abs(x - 3.5) - Math.abs(y)) < 0.6
            : (y > 0 && y < 4 && x >= 1 && x <= 6) ||
              (x === 3 && y >= -2) ||
              (y === -3 && x >= 2 && x < 6)
        )
          rings[base + y] |= 128 >> x;
      }
  }
  const data = [];
  for (let i = 0; i < rings.length; i += 16) data.push('    .byte ' + rings.subarray(i, i + 16).join(','));
  // PF1 displays the icon, a blank column, then a three-cell numeral.
  const digits = ['75557', '26227', '71747', '71717', '55711', '74717', '74757', '71122'];
  const counter = (icon) => digits.flatMap((rows) =>
    [...rows].flatMap((row, y) => Array(2).fill((icon[y] << 4) | Number(row))),
  ).join(',');
  const lines = ['    processor 6502', '    org 0'];
  for (let i = 0; i < image.length; i += 32) lines.push('    .byte ' + image.subarray(i, i + 32).join(','));
  lines.push(
    source('atari2600.asm')
      .replace('TURNLINE', turn.map((_, i) => Math.floor((i * 88) / 77)).join(','))
      .replace('HITDATA', counter([0, 1, 1, 10, 4]))
      .replace('MISSDATA', counter([10, 10, 4, 10, 10]))
      .replace('RINGDATA', data.join('\n')),
  );
  return {
    files: {},
    asm: lines.join('\n'),
    ext: 'bin',
  };
}

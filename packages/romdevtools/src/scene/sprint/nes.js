import { quantize } from './ridge-tiles.js';
import { channel } from './channel.js';
import { courseView } from './bay.js';
import { ocean, surface } from './nes-ocean.js';
import { source, table } from './slalom.js';
import { font, rider } from './art.js';
export function makeProject() {
  const chr = Buffer.alloc(1048576),
    maps = Buffer.alloc(507904);
  function put(id, fn) {
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const v = fn(x, y);
        for (let p = 0; p < 2; p++) chr[16 * id + 8 * p + y] |= ((v >> p) & 1) << (7 - x);
      }
  }
  // The nametable supplies the low 8 pattern bits. Each matching
  // cell can select from 60 background banks through ExRAM, leaving
  // banks 0..3 for riders, gates and the moving dock.
  const slots = Array.from({ length: 256 }, () => ({ water: new Map(), coast: [[],[],[]] }));
  const water = [];
  for (let f = 0; f < 12; f++) {
    const { ink, pal } = ocean(f / 12);
    water.push(ink);
    for (let x = 0; x < 64; x++)
      maps[f * 1024 + 960 + x] = Math.round(8 - 6 * surface(x * 4, 184, (f * Math.PI) / 6));
    for (let j = 480; j < 960; j++) {
      const slot = slots[j & 255], base = (j % 32) * 8 + (j >> 5) * 2048;
      const raw = Buffer.from(Array.from({length:64}, (_, k) => ink[base + (k >> 3) * 256 + (k & 7)]));
      const key = raw.toString('hex');
      if (!slot.water.has(key)) {
        const bank = 4 + slot.water.size;
        slot.water.set(key, bank);
        put(bank * 256 + (j & 255), (x, y) => raw[y * 8 + x]);
      }
      maps[f * 1024 + j] = slot.water.get(key) + 64 * pal[j];
    }
  }
  // Two stepped elevations above the normal chase camera. Preserve
  // all 72 headings during flight so the banks never jump sideways.
  for (let h = 0; h < 216; h++) {
    const camera = {lift: Math.floor(h / 72) / 2, edge: new Uint8Array(256)};
    const inlet = channel(new Uint8Array(256 * 120), 256, 120, (h % 72) / 72, 120, undefined, camera);
    const offset = 65536 + h * 512;
    for (let col = 0; col < 32; col++)
      maps[offset + 480 + col] = camera.edge[col * 8 + 4];
    for (let j = 0; j < 480; j++) {
      const t = Array.from(
        { length: 64 },
        (_, k) => inlet[((j >> 5) * 8 + (k >> 3)) * 256 + (j % 32) * 8 + (k & 7)],
      );
      const beach = t.includes(13) && j >= 224;
      const pal = beach ? 2 : t.some((c) => c === 14 || c === 15) ? 3 : t.some((c) => c >= 10 || c < 3) ? 2 : 0;
      const raw = Uint8Array.from(t, (v, k) => {
        const x = (j & 31) * 8 + (k & 7), y = (j >> 5) * 8 + (k >> 3);
        // Carry the distant swell into the headlands. Use the local
        // coastline depth to keep the glints out of the beach.
        if (!pal && y >= 76 && y > camera.edge[x] + 1) {
          const level = water[h % 12][y * 256 + x];
          const mix = Math.min(1, (y - 76) / 32);
          return Math.round(level * mix + (v > 4 ? 1 : 0) * (1 - mix));
        }
        if (beach) return v === 9 || v === 13 ? 3 : v >= 11 ? 2 : v === 10 ? 1 : 0;
        return pal === 2
          ? v === 13 || v === 9
            ? 3
            : v === 11 || v === 12
              ? (v === 11 && ((Math.imul(x + y * 257, 0x4c957f2d) >>> 24) ^ ((x * y * 13) & 255)) < 49 ? 1 : 2)
              : v === 10 || v < 3
                ? 1
                : 0
          : pal === 3
            ? v === 14 || v === 15
              ? 2
              : v === 9
                ? 3
                : v < 3
                  ? 0
                  : 1
            : Math.max(0, Math.min(3, Math.round((v - 3) / 2)));
      });
      raw.address = offset + j;
      maps[raw.address] = pal << 6;
      slots[j & 255].coast[h % 3].push(raw);
    }
  }
  for (const [index, slot] of slots.entries()) {
    // Switch CHR once per frame at the waterline. All three upper
    // quadrants share the same water, so the full set of phases is
    // stored just once. Mirror the seam row for interrupt latency.
    for (let q=0; q<3; q++) {
      const first = index >= 224 ? 4 + slot.water.size : 0;
      const start = (q + 1) * 16384;
      if (first) for (const bank of slot.water.values()) {
        const at = 16 * (bank * 256 + index);
        chr.copy(chr, start * 16 + at, at, at + 16);
      }
      const atlas = quantize(slot.coast[q], 64 - first);
      atlas.forEach((raw, i) => put(start + (first + i) * 256 + index, (x,y) => raw[y * 8 + x]));
      for (const tile of slot.coast[q]) maps[tile.address] |= first + tile.id;
    }
  }
  // The near dock occupies bank 3, with eight vertical scroll phases.
  for (let i = 0; i < 256; i++)
      put(3 * 256 + i, (x, y) => {
        const v = ((i >> 3) & 3) * 8 + y - (i >> 5) - 11.5;
        const u = Math.abs((i & 7) * 8 + x - 31.5);
        const edge = 27 + v * 0.42;
        if (Math.abs(v) > 11.5 || u > edge)
          return Math.abs(v) < 13 && u < edge + 1.5 ? 3 : Math.cos(x * 0.7 + y * 2 + i) > 0.6 ? 1 : 0;
        if (u > edge - 4) return Math.floor((v + 12) / 4) & 1 ? 0 : 3;
        if (v > 9) return 1;
        if (v > 7 || v < -9) return 3;
        if (u > edge - 6) return 0;
        if (u > edge - 8) return 1;
        return Math.abs(v + 6 - u * 0.33) < 1.9 || Math.abs(v - 0.5 - u * 0.33) < 1.7 ? 3 : 2;
      });
  for (let n = 0; n < 16; n++) {
    // 120 tiles in two sprite banks. Five riding poses, then tuck,
    // extended hang and nose-down approach. Keep foam off the flying hull.
    if (n < 8) {
      const lean = n < 5 ? n - 2 : 0;
      const tuck = [0,0,0,0,0,5,1,3][n];
      for (let j = 0; j < 15; j++)
        put(n * 15 + j, (x,y) => {
          const v = y + Math.floor(j / 3) * 8;
          const tilt = lean * (1 - v / 36) * 1.9;
          const roll = n === 6 ? 0.21 : n === 5 ? 0.09 : n === 7 ? -0.05 : 0;
          const u = x + (j % 3) * 8 - 11.5 - tilt - (v - 19) * roll;
          const height = v - tuck - Math.round(u * (lean * 0.09 - roll));
          if (height < 0) return 0;
          const row = Math.floor(height * 29 / (38 - tuck));
          const col = Math.round(11 + u * (row < 9 ? 0.98 : 0.87));
          if (row >= 21 && row <= 24 && (col === 5 || col === 17)) return 3;
          if (n === 5 && row >= 25 && row < 29 && Math.abs(col-11) < 5) {
            return row === 26 ? 2 : 1;
          }
          const pixel = rider[row]?.[col];
          if (!pixel || pixel === ' ') return 0;
          if (row < 7 && col >= 10 && col <= 11 && row < 4) return 3;
          if (row === 26 && col === 11) return 3;
          return '0123f'.includes(pixel) ? 1 : 'ed'.includes(pixel) ? 2 : 3;
        });
    }
    // A full-width dock and the pylons occupy separate tiles in the same bank.
    for (let j = 0; j < 24; j++)
      put((4 + (n >> 1)) * 64 + 16 + (n & 1) * 24 + j, (x, y) => {
        let k = 0.23 + 0.77 * (Math.min(13, n) / 13) ** 1.6;
        const u = Math.abs(x + (j % 8) * 8 - 31.5) / k,
          v = (y + Math.floor(j / 8) * 8 - 11.5) / k;
        const edge = 27 + v * 0.42;
        if (Math.abs(v) > 11.5 || u > edge) return 0;
        if (v > 9 || v < -10 || u > edge - 1) return 1;
        if (u > edge - 4) return Math.floor((v + 12) / 4) & 1 ? 1 : 3;
        if (v > 7 || v < -9) return 3;
        if (u > edge - 8) return 1;
        return Math.abs(v + 6 - u * 0.33) < 1.9 || Math.abs(v - 0.5 - u * 0.33) < 1.7 ? 3 : 2;
      });
    const h = 5 + n * 1.65;
    for (let j = 0; j < 8; j++)
      put((4 + (n >> 1)) * 64 + (n & 1) * 8 + j, (x, y) => {
        const u = Math.abs(x + (j & 1) * 8 - 7.5),
          v = 31 - y - (j >> 1) * 8;
        if (v >= h || u > h * (v < 4 ? 0.28 : 0.22)) return 0;
        return v > h - 3 || v < 3 || (v > h * 0.35 && v < h * 0.5) ? 3 : u > h * 0.16 ? 1 : 2;
      });
  }
  // Small paired leading beacons and foam spray below the transom.
  for (let j = 0; j < 3; j++)
    put(224+j, (x,y) => {
      const radius = ((x+j*8-11.5)/11)**2 + ((y-3)/3)**2;
      return radius < 0.68 ? 1 : radius < 1 && (x+y)%3 ? 2 : 0;
    });
  for (let i=0; i<12; i++)
    put(227+i,(x,y)=>{
      const spray = Math.sin(i*41.3+x*9.7+y*33.1+x*y*1.63);
      const edge = x - 0.79*y - 1 + Math.sin(y*0.61 + i*2.3);
      if (Math.abs(edge)>2.6+spray || spray < -0.86) return 0;
      return edge>1.4 ? 1 : spray<0.04 ? 2 : 3;
    });
  put(214, (x, y) => (x < 1 || x > 6 || Math.abs(x - 3.5) > 1.5 + y / 4 ? 0 : y === 1 || y === 5 ? 3 : 2));
  for (let n = 0; n < 8; n++)
    put(215 + n, (x, y) => {
      const d = x - 1 - y * 0.71;
      return Math.abs(d) < 2 + (n % 3) * 0.5 ? ((x * 13 + y * 11 + n * 7) % 9 < 5 ? 3 : 2) : 0;
    });
  const chars = '0123456789WINLOSE/GAT';
  for (let n = 0; n < chars.length; n++)
    put(192 + n, (x, y) =>
      y > 0 && y < 6 && x < 6 ? (+font[chars[n]][y - 1] & (4 >> (x >> 1)) ? 3 : 1) : 1,
    );
  // 32 depth slices. Index by signed lateral distance from the hull.
  for (let d = 0; d < 32; d++)
    for (let x = 0; x < 256; x++) {
      const dx = x < 128 ? x : x - 256;
      maps[57344 + d * 256 + x] = Math.max(
        -66,
        Math.min(66, Math.round((dx * 1.6) / (1 + (3 * (31 - d)) / 31))),
      );
    }
  for (let i = 0; i < 12; i++)
    put(242 + i, (x, y) => {
      const u = x - 3.5,
        v = y - 3.5;
      if (i >= 8) return Math.hypot(u, v) < 1 + (i & 3) * 0.66 ? (y < 4 ? 3 : 2) : 0;
      const edge = u - v * 0.52 + Math.sin(y * 1.7 + i) * 0.85;
      if (Math.abs(edge) > 3.7 - 0.32 * y || (x * 31 + y * 17 + i * 19) % 17 < 2) return 0;
      return edge < 0.8 ? 3 : 2;
    });
  put(254, (x, y) =>
    (Math.abs(y - 3.5) < 1.5 && x < 7) || Math.abs(x - 6 + Math.abs(y - 3.5)) < 1.3 ? 3 : 0,
  );
  const views = Array.from({ length: 384 }, (_, i) => courseView(i / 32));
  const asm =
    '.segment "HEADER"\n.byte $4e,$45,$53,$1a,32,128,$50,0,0,0,0,0,0,0,0,0\n.segment "WATER"\n.incbin "maps.bin"\n.segment "CHR"\n.incbin "water.chr"\n.segment "AUX"\n' +
    source('nes-race.s') +
    table('pose', 32, (i) => Math.max(0, Math.min(4, Math.round((i - 8) / 4)))) +
    table('impactRise', 21, (i) => Math.round(i * (20 - i) * 0.36)) +
    table('impactSpread', 21, (i) => Math.round(13 + 1.9 * (20 - i))) +
    table('drift', 384, (i) => Math.round(views[i].a * 128) & 127) +
    table('azimuth', 384, (i) => Math.floor((i * 72) / 384)) +
    table('bearingBank', 216, (i) => 136 + Math.floor(i / 16)) +
    table('bearingPage', 216, (i) => (i % 16) * 2 + 160) +
    table('quadrant', 216, i => 1 + (i % 3)) +
    table('bend', 384, (i) => Math.round(views[i].points[2][0] * 38 * Math.min(1, (32 - (i % 32)) / 10))) +
    table('ahead', 384, (i) => Math.round(views[i].points[3][0] * 65)) +
    table('farther', 384, (i) => Math.round(views[i].points[4][0] * 66)) +
    source('nes.s');
  const cfg = `MEMORY {
 HEADER:start=0,size=16,file=%O;
 WATER:start=0,size=507904,file=%O,fill=yes;
 AUX:start=$c000,size=8192,file=%O,fill=yes;
 FIXED:start=$e000,size=8186,file=%O,fill=yes;
 VECTORS:start=$fffa,size=6,file=%O;
 CHR:start=0,size=1048576,file=%O;
 }
 SEGMENTS {
 HEADER:load=HEADER,type=ro;
 WATER:load=WATER,type=ro;
 AUX:load=AUX,type=ro;
 FIXED:load=FIXED,type=ro;
 VECTORS:load=VECTORS,type=ro;
 CHR:load=CHR,type=ro;
 }`;
  return { asm, cfg, files: { 'maps.bin': maps, 'water.chr': chr }, ext: 'nes' };
}

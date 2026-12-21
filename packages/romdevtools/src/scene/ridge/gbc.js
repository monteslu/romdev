import { readFile } from "node:fs/promises";
import { quantize } from "./ridge-tiles.js";
import { view, heights, points, cell } from "./world.js";
// Luminous cold shadows turn to warm highlights at the top of the canopy.
// The same tones recur across adjacent ramps to avoid abrupt palette changes.
const ramps = [
  [0, 1, 2, 3],
  [2, 13, 6, 9],
  [2, 14, 9, 11],
  [4, 6, 7, 8],
  [6, 7, 8, 10],
  [7, 8, 9, 10],
  [8, 9, 10, 12],
  [4, 6, 8, 11],
];
const rgb = [
  0x155182, 0x2076a9, 0x2a93be, 0x63c8d7, 0x0b3440, 0x154445, 0x1d634b,
  0x2b824f, 0x479953, 0x72b54b, 0x9bd455, 0xc6e980, 0xe5f999, 0x258977, 0x52b99c,
];
const colors = Buffer.alloc(96);
[
  ...ramps.flat().map((i) => rgb[i]),
  0,
  0x241730,
  0xff6520,
  0xfff6df,
  0,
  0x6d193c,
  0xffbf23,
  0xffffd8,
  0,
  0x21203e,
  0xed421d,
  0xffd997,
  0,
  0x0b5065,
  0x5ae6ed,
  0xd5ffff,
].forEach((v, i) =>
  colors.writeUInt16LE(
    (v >> 19) | (((v >> 11) & 31) << 5) | (((v >> 3) & 31) << 10),
    2 * i,
  ),
);
function pack(a, b, o) {
  for (let j = 0; j < 64; j++) {
    b[o + (j >> 3) * 2] |= (a[j] & 1) << (7 - (j % 8));
    b[o + (j >> 3) * 2 + 1] |= (a[j] >> 1) << (7 - (j % 8));
  }
}
// Quantize physical luminance. Keep the sign separate until a palette has
// been chosen so saturated water cannot turn into dull vegetation.
const Q = 16;
// Values above the light ramps encode coverage in 36 subpixels.
// Each mixed palette has room for one blue-green transition color.
const partial=13*Q;
const distance=ramps.map(r=>r.map(x=>Int32Array.from({length:partial+37},(_,i)=>{
  const wet=x<4?36:x>=13?18:0;
  const target=i>=partial?i-partial:i<4*Q?36:0;
  const tone=i<partial&&x<13&&wet===target?(Q*x-i)**2:0;
  return 28*(wet-target)**2+tone;
})));
const luts=distance.map(r=>Array.from({length:partial+37},(_,i)=>
  r.reduce((best,v,j)=>v[i]<r[best][i]?j:best,0)));
const weights = Uint8Array.from({ length: 64 }, (_, j) =>
  j % 8 === 0 || j % 8 === 7 || j < 8 || j >= 56 ? 2 : 1,
);
const flips = [0, 7, 56, 63];
function encode(tiles, limit, offset, data) {
  // Orient similar contours alike, then refine using the native horizontal
  // and vertical flips. Each edge has double weight to protect silhouettes.
  const seeds = tiles.map((t) => {
    const a = new Uint8Array(64);
    let x = 0,
      y = 0;
    for (let j = 0; j < 64; j++) {
      const v = luts[t.pal][t[j]];
      x += ((j % 8) - 3.5) * v;
      y += ((j >> 3) - 3.5) * v;
    }
    t.flip = (x < 0 ? 7 : 0) | (y < 0 ? 56 : 0);
    for (let j = 0; j < 64; j++) a[j ^ t.flip] = luts[t.pal][t[j]];
    t.seed = a;
    return a;
  });
  let code = quantize(seeds, limit).map((v) => Uint8Array.from(v));
  for (const t of tiles) t.id = t.seed.id;
  const error = (t, pattern, f, d, best) => {
    let e = 0;
    for (let j = 0; j < 64; j++) {
      e += weights[j] * d[pattern[j ^ f]][t[j]];
      if (e >= best) return e;
    }
    return e;
  };
  for (let pass = 0; pass < 3; pass++) {
    const votes = code.map(() => new Float64Array(256));
    for (const t of tiles) {
      let d = distance[t.pal],
        best = error(t, code[t.id], t.flip, d, Infinity);
      const min = t.min;
      for (let k = 0; k < code.length && best > min; k++) {
        const pat = code[k];
        for (const f of flips) {
          const e = error(t, pat, f, d, best);
          if (e < best) {
            t.flip = f;
            t.id = k;
            best = e;
          }
        }
      }
      if (pass === 2) continue;
      const vote = votes[t.id];
      for (let j = 0; j < 64; j++)
        for (let c = 0; c < 4; c++) vote[4 * (j ^ t.flip) + c] += d[c][t[j]];
    }
    if (pass !== 2)
      for (let i = 0; i < code.length; i++) {
        const v = votes[i],
          p = code[i];
        for (let j = 0; j < 64; j++)
          for (let c = 0; c < 4; c++)
            if (v[j * 4 + c] < v[j * 4 + p[j]]) p[j] = c;
      }
  }
  code.forEach((p, j) => pack(p, data, offset + 16 * j));
}
function bakeTerrain(n, light, base, data, coverage) {
  const tiles = [],
    shores = [],
    land = [],
    water = [];
  for (let i = 0; i < 768; i++) {
    const a = new Uint8Array(64);
    let wet = 0;
    for (let j = 0; j < 64; j++) {
      const x = (i % 32) * 8 + (j % 8),
        y = (i >> 5) * 8 + (j >> 3);
      const p = Math.floor((y * 512) / 192) * 768 + x * 3;
      let w = 0,
        l = 0,
        area = 0, count = 0;
      for (let yy = 0; yy < 3; yy++)
        for (let xx = 0; xx < 3; xx++) {
          const index = p + 768 * yy + xx;
          const v = light[index];
          area += coverage[index];
          if (v < 0) {
            w -= v;
            count++;
          } else l += v;
        }
      wet+=area;
      if(area>=7&&area<=29){
        a[j]=partial+area;
      }else if (area>29) {
        const tone = 1.7 + (w / count - 1.2) * 1.55;
        a[j] = Math.round(Q * Math.max(0, Math.min(3, tone)));
      } else a[j] = Math.round(Q * (4 + (1.6 * l) / (9 - count)));
    }
    const from = wet >= 64*36-12 ? 0 : wet>12 ? 1 : 3,
      to = from === 0 ? 1 : from === 1 ? 3 : 8;
    a.min = Infinity;
    for (let k = from; k < to; k++) {
      let e = 0;
      for (let j = 0; j < 64; j++)
        e += weights[j] * distance[k][luts[k][a[j]]][a[j]];
      if (e < a.min) {
        a.pal = k;
        a.min = e;
      }
    }
    tiles.push(a);
    (from === 0 ? water : from === 1 ? shores : land).push(a);
  }
  const edge = Math.min(89, shores.length),
    river = Math.min(12, water.length);
  encode(shores, edge, base, data);
  encode(water, river, base + edge * 16, data);
  encode(land, 224 - edge - river, base + (edge + river) * 16, data);
  tiles.forEach((t, i) => {
    data[base + 0xe00 + i] =
      32 + t.id + (t.pal === 0 ? edge : t.pal < 3 ? 0 : edge + river);
    data[base + 0x1100 + i] =
      t.pal + 8 * (n % 2) + (t.flip & 7 ? 32 : 0) + (t.flip & 56 ? 64 : 0);
  });
}

export async function makeProject(options, mono = null) {
  const data = Buffer.alloc(64 * 16384);
  const coverage=mono?null:new Uint8Array(768*512);
  for (let n = 0; n < 64; n++) {
    const { light, project } = view(n, 64, true, coverage, null, 1.7),
      base = n * 16384;
    if (mono) mono.add(light);
    else bakeTerrain(n, light, base, data, coverage);
    for (const [i, p] of project.entries())
      if (p) {
        data[base + 0x2000 + i] = Math.round(p.x / 3);
        data[base + 0x2400 + i] = Math.round((p.y * 192) / 512);
        data[base + 0x2800 + i] = heights[i] === 0 ? 1 : 0;
        data[base + 0x2c00 + i] = p.masks[1];
      }
    data.set(heights, base + 0x3000);
  }

  const actors = handheldActors();
  const spots = points.map(cell);
  const tables =
    "spotLo: db " +
    spots.map((i) => i & 255) +
    "\nspotHi: db " +
    spots.map((i) => i >> 8) +
    "\nbits: db 0,1,2,4,8,16,32,64\ndirections: db " +
    Array.from({ length: 64 }, (_, i) =>
      [2, 6, 0, 4].map(
        (d) => [32, 33, 1, -31, -32, -33, -1, 31][(d + Math.round(i / 8)) % 8],
      ),
    ).flat() +
    "\n";
  let asm =
    (await readFile(new URL("gbc.asm", import.meta.url), "utf8")) + tables;
  for (let i = 0; i < 64; i++)
    asm += `\nSECTION "View${i}",ROMX[$4000],BANK[${i + 1}]\n INCBIN "world.bin",${i * 16384},16384\n`;
  if(options?.foxHollow)asm="DEF FOX_HOLLOW EQU 1\n"+asm;
  let inks = colors;
  if (options?.foxHollow && !mono) {
    // Keep river and fox inks stable. Shift grass to autumn and twilight.
    const seasons = Buffer.alloc(128);
    for (let i=0; i<64; i+=2) {
      const v=colors.readUInt16LE(i), red=v&31, green=(v>>5)&31, blue=v>>10;
      seasons.writeUInt16LE(i<8?v:green|(red<<5)|(blue<<10),i);
      seasons.writeUInt16LE(i<8?v:red|(blue<<5)|(green<<10),64+i);
    }
    inks=Buffer.concat([colors,seasons]);
  }
  const terrain = mono ? {"patterns.bin":mono.encode(data)} : {"colors.bin":inks};
  return {
    files: { "world.bin": data, "actors.bin": actors, ...terrain },
    asm: mono ? "DEF DMG EQU 1\n" + asm : asm,
    ext: mono ? "gb" : "gbc",
    views: 64,
    controls:
      "D-pad walk, A jump, B/Select rotate, Start restart. Collect seven gems.",
  };
}

export function handheldActors() {
  // Four poses per facing. Draw directly at the Color's 16 x 24 sprite
  // resolution to preserve the dark keyline, ear notches and eye highlights.
  const front = [
    "..#..........#..",
    "..##........##..",
    "..#O#......#O#..",
    "..#@O######O@#..",
    "..#@@OOOOOO@@#..",
    "..#OOOOOOOOOO#..",
    ".#OOOOOOOOOOOO#.",
    ".#OOO#OOOO#OOO#.",
    ".#OOO#OOOO#OOO#.",
    ".#@@O#O@@O#O@@#.",
    "..#@@@@##@@@@#..",
    "...#@@@@@@@@#...",
    "....########....",
    "...#OOO@@OOO#...",
    "..#OOO@@@@OOO#..",
    "..#OOO@@@@OOO#..",
    "..#@@O@@@@O@@#..",
    "..#@@O@@@@O@@#..",
    "...##OOOOOO##...",
    "....#OOOOOO#....",
    "....########....",
    "....###..###....",
    "...####..####...",
    "...####..####...",
  ];
  const side = [
    ".......#....#...",
    "......##...##...",
    "......#O###O#...",
    ".....#O@#OOO#...",
    ".....#O@OOOOO#..",
    ".....#OOOOOOO#..",
    "....#OOOOOOOO#..",
    "....#OOOOOO#O#..",
    "....#OOOOOO#O##.",
    ".....#OOO@@@@@##",
    ".....#OO@@@@@@#.",
    "......#@@@@@@#..",
    ".......######...",
    "......#OOO@@#...",
    "..##..#OOO@@#...",
    ".#@@##OOOO@@#...",
    ".#@@O#OOO#@@#...",
    ".#OOO#@@@#@@#...",
    "..#OO#@@@#OO#...",
    "...###OOO###....",
    ".....######.....",
    ".....###.###....",
    ".....####.###...",
    ".....####.###...",
  ];
  const rear = [
    ...front.slice(0, 3),
    "..#OO######OO#..",
    "..#OOOOOOOOOO#..",
    "..#OOOOOOOOOO#..",
    ".#OOOOOOOOOOOO#.",
    ".#OOOOOOOOOOOO#.",
    ".#OOOOOOOOOOOO#.",
    ".#OOOOOOOOOOOO#.",
    "..#OOOOOOOOOO#..",
    "...#OOOOOOOO#...",
    "....########....",
    "...#OOOOOOOO#...",
    "..#OOOOOOOOOO#..",
    "..#OOOOOOOOOO#..",
    "..#OOO###OOOO#..",
    "..#@@#@@@#O@@#..",
    "...###@@@#O##...",
    "....#O#OOO##....",
    "....###OOO##....",
    "....###..###....",
    "...####..####...",
    "...####..####...",
  ];
  const actors = Buffer.alloc(32 * 128 + 16);
  for (let wet = 0; wet < 2; wet++)
    for (let dir = 0; dir < 4; dir++)
      for (let pose = 0; pose < 4; pose++) {
        const stride = pose === 1 || pose === 3,
          jump = pose === 2;
        const rows = [...(dir === 2 ? front : dir === 3 ? rear : side)];
        if (stride) {
          rows.splice(
            20,
            4,
            "....########....",
            "...####...###...",
            "..#####...####..",
            "..####..........",
          );
          if (dir < 2)
            rows.splice(
              20,
              4,
              ".....#######....",
              "....####..###...",
              "...####....####.",
              "...####....####.",
            );
        }
        if (jump) {
          rows.splice(
            20,
            4,
            "...##########...",
            "..####....####..",
            "..####....####..",
            "................",
          );
          if (dir >= 2)
            rows.splice(
              12,
              6,
              ".##.########.##.",
              "#@@#OOO@@OOO#@@#",
              "#@@OOO@@@@OOO@@#",
              ".##OOO@@@@OOO##.",
              "...#OO@@@@OO#...",
              "...#OO@@@@OO#...",
            );
        }
        const frame = wet * 16 + dir * 4 + pose;
        for (let t = 0; t < 8; t++) {
          const a = Uint8Array.from({ length: 64 }, (_, j) => {
            let x = (t % 2) * 8 + (j % 8),
              y = (t >> 1) * 8 + (j >> 3);
            if (t >= 6) {
              y -= 24;
              if (wet) {
                const dist = ((x - 7.5) / 7.5) ** 2 + ((y - 3.5) / 1.8) ** 2;
                if (dist > 0.7 && dist < 1.45)
                  return (x + pose) % 4 === 0 ? 3 : 2;
              } else if (((x - 7.5) / 6) ** 2 + ((y - 3.5) / 1.6) ** 2 < 1)
                return 1;
              return 0;
            }
            if (wet && y >= 20) return 0;
            if ((dir === 1) !== (pose === 3 && y >= 20)) x = 15 - x;
            return ".#O@".indexOf(rows[y][x]);
          });
          pack(a, actors, frame * 128 + t * 16);
        }
      }
  pack(
    [..."0001100000133100013332101323222112222221012222100012100000010000"].map(
      Number,
    ),
    actors,
    4096,
  );
  return actors;
}

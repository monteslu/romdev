import { hollow6502 } from "./fox6502.js";
import { readFileSync } from "node:fs";
const sourceFile = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
import { view, fox, heights, points, cell } from "./world.js";
function bake() {
  const image = Buffer.alloc(31 * 16384);
  const aux = image.subarray(30 * 16384);
  const fixed = Buffer.alloc(8192);
  const patterns = new Map(),
    maps = [];
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const levels = [
    [0, 0.65, 1.32, 2.2],
    [0, 0.58, 1.29, 2.25],
    [0, 1.4, 2.36, 3.5],
    [0, 2.22, 3.6, 4.93],
    [0, 1.38, 2, 4.5],
  ];
  for (let n = 0; n < 30; n++) {
    const { project, light } = view(n, 30);
    const bank = image.subarray(n * 16384);
    let k = 12288;
    project.forEach((p, i) => {
      aux[8192 + i] = k;
      aux[9216 + i] = p ? 128 + (k >> 8) : 0;
      aux[10240 + i] = heights[i];
      if (!p) return;
      const x = Math.round((p.x * 2) / 3);
      bank[k++] = x;
      bank[k++] = p.y;
      bank[k++] = (x >> 8) | ((p.y >> 8) << 1) | (p.size << 2);
      for (const m of p.masks) bank[k++] = m;
    });
    if (k > 16384) throw Error("projection");
    const map = [];
    for (let t = 0; t < 4096; t++) {
      const raw = new Float32Array(64);
      let wet = 0,
        peak = 0;
      for (let j = 0; j < 64; j++) {
        const x = (t % 64) * 8 + (j % 8),
          y = (t >> 6) * 8 + (j >> 3),
          i = 768 * y + Math.floor(1.5 * x);
        const a = light[i],
          b = light[i + 1],
          v = a * b < 0 ? a : (x % 2 ? a + 2 * b : 2 * a + b) / 3;
        if (v < 0) wet++;
        peak = Math.max(peak, v);
        raw[j] = v;
      }
      const pal = wet === 64 ? 0 : wet ? 4 : peak <= 2.3 ? 1 : peak <= 3.59 ? 2 : 3;
      const ramp = levels[pal],
        packed = Buffer.alloc(16),
        pixels = new Uint8Array(64);
      let sum = 0;
      for (let j = 0; j < 64; j++) {
        const v = Math.abs(raw[j]),
          i = v < ramp[1] ? 0 : v < ramp[2] ? 1 : 2;
        const c =
          pal === 4
            ? raw[j] < 0
              ? 1
              : v < 0.7
                ? 0
                : v < 3.18
                  ? 2
                  : 3
            : i +
              Number((v - ramp[i]) / (ramp[i + 1] - ramp[i]) > (bayer[(j & 3) + ((j >> 1) & 12)] + 0.5) / 16);
        pixels[j] = c;
        sum += c;
        packed[j >> 2] |= c << (6 - 2 * (j % 4));
      }
      const key = packed.toString("hex");
      if (!patterns.has(key)) patterns.set(key, { packed, pixels, sum, count: 0 });
      const p = patterns.get(key);
      p.count++;
      map.push({ p, pal });
    }
    maps.push(map);
  }
  const list = [...patterns.values()].sort((a, b) => b.count - a.count);
  const lib = list.slice(0, 288);
  // Cover infrequent silhouettes by recursively splitting on the pixel of highest variance.
  let groups = [list.slice(288)];
  while (groups.length < 480) {
    groups.sort((a, b) => b.length - a.length);
    const g = groups.shift();
    const sums = new Float64Array(64),
      sq = sums.slice();
    for (const p of g)
      for (let i = 0; i < 64; i++) {
        sums[i] += p.pixels[i];
        sq[i] += p.pixels[i] ** 2;
      }
    let v = -1,
      k = 0;
    for (let i = 0; i < 64; i++) {
      const e = sq[i] - sums[i] ** 2 / g.length;
      if (e > v) {
        v = e;
        k = i;
      }
    }
    g.sort((a, b) => a.pixels[k] - b.pixels[k]);
    const cut = g.findIndex((p) => p.pixels[k] > sums[k] / g.length);
    if (cut < 1) throw Error("split");
    groups.push(g.slice(0, cut), g.slice(cut));
  }
  for (const g of groups.slice(0, 480)) {
    const pix = new Uint8Array(64),
      packed = Buffer.alloc(16);
    let sum = 0;
    for (let i = 0; i < 64; i++) {
      pix[i] = Math.round(g.reduce((s, p) => s + p.pixels[i], 0) / g.length);
      packed[i >> 2] |= pix[i] << (6 - 2 * (i % 4));
      sum += pix[i];
    }
    lib.push({ packed, pixels: pix, sum });
  }
  function stamp(dst, base, pitch, pixels, width) {
    for (let j = 0; j < pixels.length; j++) {
      const x = j % width,
        y = Math.floor(j / width);
      dst[base + (y >> 3) * pitch + ((7 - (y % 8)) << 8) + (x >> 2)] |= pixels[j] << (6 - 2 * (x % 4));
    }
  }
  lib.forEach((p, i) => {
    const offset = 2048 * (i % 512 >> 7) + (i % 128) * 2;
    stamp(i < 512 ? aux : fixed, offset, 2, p.pixels, 8);
    p.addr = offset + (i < 512 ? 0x6000 : 0xc000);
  });
  for (const p of list.slice(288)) {
    let best = 1e6;
    for (const q of lib) {
      if (Math.abs(q.sum - p.sum) >= best) continue;
      let d = 0;
      for (let i = 0; i < 64 && d < best; i++) d += (p.pixels[i] - q.pixels[i]) ** 2;
      if (d < best) {
        p.addr = q.addr;
        best = d;
      }
    }
  }
  maps.forEach((map, n) =>
    map.forEach(({ p, pal }, i) => {
      const off = n * 16384 + i;
      image[off] = p.addr;
      image[off + 4096] = 30 + 32 * pal;
      image[off + 8192] = p.addr >> 8;
    }),
  );
  for (let a = 0; a < 3; a++)
    for (let d = 0; d < 8; d++) {
      const raw = fox(10, a, d);
      const pixels = Uint8Array.from(
        { length: 640 },
        (_, j) => raw[(j >> 4) * 24 + Math.max(0, Math.min(23, Math.floor(((j % 16) - 7.5) * 1.8 + 12)))],
      );
      stamp(fixed, 4096 + 2048 * Math.floor((a * 8 + d) / 12) + 20 * ((a * 8 + d) % 12), 4, pixels, 16);
    }
  const gem = [
    "00011000",
    "00133100",
    "01333210",
    "13232221",
    "12322221",
    "01222110",
    "00121000",
    "00010000",
  ];
  stamp(fixed, 4096 + 240, 2, Uint8Array.from(gem.join(""), Number), 8);
  for (let i = 0; i < 4; i++) {
    const w = Uint8Array.from({ length: 128 }, (_, j) => {
      const d = Math.hypot(((j % 16) - 7.5) / (5 + i * 0.75), (Math.floor(j / 16) - 4) / (1 + i * 0.45));
      return Math.abs(d - 1) < 0.19 ? (j % 3 ? 2 : 3) : 0;
    });
    stamp(fixed, 6144 + 240 + i * 4, 4, w, 16);
  }

  return { "views.bin": image, "fixed.bin": fixed };
}
export function makeProject({ foxHollow = false } = {}) {
  let source =
    '.segment "HEADER"\n.byte 1,"ATARI7800       "\n.byte "RIDGE      "\n.res 21,0\n.byte 0,8,0,0,16,0,1,1\n';
  for (let i = 0; i < 31; i++)
    source += '.segment "V' + i + '"\n.incbin "views.bin", ' + i * 16384 + ",16384\n";
  source += hollow6502("atari7800", sourceFile("atari7800.s"), foxHollow);
  const table = (name, arr) =>
    (source +=
      "\n" +
      name +
      ":\n" +
      arr
        .flatMap((_, i) =>
          i % 16
            ? []
            : [
                ".byte " +
                  arr
                    .slice(i, i + 16)
                    .map((v) => v & 255)
                    .join(","),
              ],
        )
        .join("\n") +
      "\n");
  const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const gems = points.slice(1).map(cell);
  table("gemLo", gems);
  table(
    "gemHi",
    gems.map((v) => v >> 8),
  );
  const delta = [32, 33, 1, -31, -32, -33, -1, 31];
  table("directions", [0, 4, 0, 0, 6, 5, 7, 6, 2, 3, 1, 2, 0, 4, 0, 0]);
  table("delta", delta);
  table(
    "camera",
    range(30, (n) => Math.round((n * 8) / 30)),
  );
  table(
    "actorLo",
    range(24, (i) => (i % 12) * 20),
  );
  table(
    "actorHi",
    range(24, (i) => 208 + 8 * Math.floor(i / 12)),
  );
  table(
    "colLo",
    range(64, (i) => (i % 4) * 64),
  );
  table(
    "colHi",
    range(64, (i) => 128 + (i >> 2)),
  );
  table(
    "lineLo",
    range(32, (i) => (i % 2) * 128),
  );
  table(
    "lineHi",
    range(32, (i) => i >> 1),
  );
  table(
    "bitmask",
    range(8, (i) => 1 << i),
  );
  table(
    "lerp",
    range(1024, (i) => Math.round(((i % 128 >= 64 ? (i % 128) - 128 : i % 128) * (i >> 7)) / 8)),
  );

  return {
    files: bake(),
    asm: source,
    cfg: sourceFile("atari7800.cfg"),
    ext: "a78",
    views: 30,
    controls: "D-pad moves, A jumps, B turns, Left+B reverses, A+B resets.",
  };
}

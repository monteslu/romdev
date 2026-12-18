import { hollow6502 } from "./fox6502.js";
import { readFileSync } from "node:fs";
import { view, fox, heights, points, cell } from "./world.js";
import { quantize } from "./ridge-tiles.js";
const views = 96;
const clamp = (x, m) => Math.min(Math.max(x, 0), m);
function bake() {
  const image = Buffer.alloc(127 * 16384),
    tiles = [];
  // Each flash page pairs a field of blitter coordinates with cell projections.
  for (let a = 0; a < views; a++) {
    const cov = new Uint8Array(768 * 512);
    const { project, light } = view(a, views, true, cov);
    const bank = image.subarray(a * 16384);
    project.forEach((p, i) => {
      if (!p) return;
      const x = p.x >> 1,
        y = p.y >> 1,
        cx = clamp(x - 64, 255),
        cy = clamp(y - 75, 127);
      const off = i * 10;
      bank.set([x, x >> 8, y, ...p.masks, p.size, cx, cy], off);
    });
    for (let j = 0; j < 32; j++)
      for (let i = 0; i < 48; i++) {
        let t = new Uint8Array(64);
        for (let k = 0; k < 64; k++) {
          let p = (j * 8 + (k >> 3)) * 1536 + i * 16 + (k & 7) * 2;
          let w = 0,
            f = 0,
            b = 0,
            n = 0;
          for (const q of [p, p + 1, p + 768, p + 769]) {
            w += cov[q];
            if (light[q] > 0) {
              f += light[q];
              n++;
            } else b -= light[q];
          }
          t[k] =
            w >= 11
              ? Math.round(clamp((b / (4 - n)) * 16, 40))
              : w >= 6
                ? 65
                : 96 + Math.round(clamp((f / n) * 16, 80));
        }
        tiles.push(t);
      }
  }
  // Use shared gradient centroids across the full orbit. Layout the library
  // as 24 CPU-accessible 128x128 quadrants of six 256x256 GRAM sheets.
  const palette = [0xb9, 0xba, 0xbb, 0xbc, 0xbd, 0xbe, 0xbf];
  const grass = [
    0xc8, 0xd8, 0xf9, 0xfa, 0xfb, 0xfc, 0xfd, 0xfe, 0xff, 0x1f, 0x0f,
  ];
  const dith = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const patterns = quantize(tiles, 6144);
  for (const [i, t] of patterns.entries()) {
    for (const [k, v] of t.entries()) {
      const x = k & 7,
        y = k >> 3,
        d = dith[(x & 3) + 4 * (y & 3)] / 16;
      const color =
        v < 53
          ? palette[clamp(Math.floor(v / 7 + d), 6)]
          : v < 80
            ? 0xdd
            : grass[clamp(Math.floor((v - 96) / 8 + d), 10)];
      image[
        (views + (i >> 8)) * 16384 +
          (i & 15) * 8 +
          ((i >> 4) & 15) * 1024 +
          x +
          y * 128
      ] = color;
    }
  }
  tiles.forEach(({ id }, k) => {
    const off = ((k / 1536) | 0) * 16384 + 10240 + (k % 1536) * 3;
    image.set(
      [
        (id & 15) * 8 + ((id & 256) >> 1),
        ((id >> 4) & 15) * 8 + ((id & 512) >> 2),
        id >> 10,
      ],
      off,
    );
  });
  for (let size = 0; size < 8; size++)
    for (let action = 0; action < 3; action++)
      for (let dir = 0; dir < 8; dir++) {
        const pic = fox(size * 2 + 1, action, dir);
        const off =
          (120 + (size >> 2) * 3 + action) * 16384 +
          ((size & 3) * 8 + dir) * 512;
        for (let i = 0; i < 512; i++) {
          const x = i % 16,
            y = i >> 4;
          const ink =
            pic[
              Math.floor(y * 1.25 + 0.6) * 24 +
                Math.floor((x - 7.5) * 1.32 + 12)
            ];
          const highlight = x + Math.floor(y / 3) - 4;
          const orange = highlight < 3 ? 0x3f : highlight < 9 ? 0x3e : 0x3d;
          image[off + i] = [0, 0x88, orange, 0x07][ink];
        }
      }
  return image;
}
export function makeProject({ foxHollow = false } = {}) {
  let source = hollow6502("gametank", readFileSync(new URL("gametank.s", import.meta.url), "utf8"), foxHollow);
  const table = (name, arr) => {
    source += "\n" + name + ":\n";
    for (let j = 0; j < arr.length; j += 16)
      source +=
        " .byte " +
        Array.from(arr.slice(j, j + 16), (n) => n & 255).join(",") +
        "\n";
  };
  const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  table("heights", heights);
  table("gemlo", points.slice(1).map(cell));
  table(
    "gemhi",
    points.slice(1).map((p) => cell(p) >> 8),
  );
  table(
    "ptrlo",
    seq(1024, (i) => 10 * i),
  );
  table(
    "ptrhi",
    seq(1024, (i) => 0x80 + ((10 * i) >> 8)),
  );
  table(
    "wave",
    seq(256, (i) => Math.round(23 * Math.sin((i * Math.PI) / 128))),
  );
  const data = bake();
  return {
    ext: "gtr",
    sources: {
      "main.s": source,
      "game.cfg":
        "MEMORY { ROM: start=$c000,size=$4000,file=%O,fill=yes; } SEGMENTS { CODE: load=ROM,type=ro; VECTORS: load=ROM,type=ro,start=$fffa; }",
    },
    banks: data,

  };
}

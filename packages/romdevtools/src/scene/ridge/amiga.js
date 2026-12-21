import { foxProject } from "./fox-ports.js";
import { match, joinEdges } from "./fit.js";
import { readFile } from "node:fs/promises";
import { view, fox, points, cell, heights } from "./world.js";
import { quantize } from "./ridge-tiles.js";

// A shared planar atlas and ten bits per terrain tile keep all 32 views
// resident in chip RAM. Pack X's ninth bit alongside the occlusion mask.
export async function makeProject(options) {
  const cells = Buffer.alloc(2048);
  let size = 0;
  heights.forEach((h, i) => {
    if (h !== 255) {
      cells.writeUInt16BE(size, 2 * i);
      size += 3;
    }
  });
  const tiles = [],
    poses = Buffer.alloc(32 * size),
    actors = Buffer.alloc(24 * 40 * 9);
  for (let n = 0; n < 32; n++) {
    const { light, project } = view(n, 32, true, null, null, 2.1);
    project.forEach((p, i) => {
      if (!p) return;
      const x = p.x >> 1;
      poses.set([x, p.y >> 1, (p.masks[1] & 127) | ((x >> 1) & 128)], n * size + cells.readUInt16BE(i * 2));
    });
    for (let y = 0; y < 256; y += 8)
      for (let x = 0; x < 384; x += 8) {
        const t = new Uint8Array(64);
        for (let j = 0; j < 64; j++) {
          const a = (y + (j >> 3)) * 1536 + 2 * (x + (j & 7));
          let wet = 0,
            l = 0,
            w = 0;
          for (const d of [0, 1, 768, 769]) {
            const v = light[a + d];
            if (v < 0) {
              wet++;
              w -= v;
            } else l += v;
          }
          t[j] = Math.round(wet >= 2 ? Math.min(58, 4 + (20 * w) / wet) : 80 + (18 * l) / (4 - wet));
        }
        tiles.push(t);
      }
  }
  const atlas = Buffer.alloc(32768);
  const table = quantize(tiles, 1024);
  for (const tile of tiles) tile.id = match(tile, table).id;
  for (let i = 0; i < tiles.length; i += 1536) joinEdges(tiles.slice(i, i + 1536), table, 48);
  table.forEach((tile, i) => {
    tile.forEach((v, j) => {
      const c =
        v < 66
          ? 1 + Math.min(3, Math.floor(v / 16))
          : 5 + Math.min(6, Math.max(0, Math.round((v - 80) / 15)));
      for (let p = 0; p < 4; p++) atlas[i * 32 + (j >> 3) * 4 + p] |= ((c >> p) & 1) << (7 - (j & 7));
    });
  });
  for (let pose = 0; pose < 24; pose++) {
    const model = fox(8, pose >> 3, pose & 7);
    for (let row = 0; row < 40; row++) {
      let ink = 0,
        fur = 0,
        white = 0;
      for (let x = 0; x < 24; x++) {
        const v = model[row * 24 + x],
          b = 1 << (23 - x);
        if (v === 1) ink |= b;
        if (v === 2) fur |= b;
        if (v === 3) white |= b;
      }
      // Color indices 0, 12 and 15. Store coverage, then two color masks.
      const base = pose * 360 + row * 9;
      for (const [k, bits] of [ink | fur | white, fur | white, white].entries())
        actors.writeUIntBE(bits, base + 3 * k, 3);
    }
  }
  const maps = Buffer.alloc(32 * 1920);
  tiles.forEach(({ id }, i) => {
    const base = (i >> 2) * 5;
    maps[base] |= (id >> 8) << (6 - 2 * (i & 3));
    maps[base + 1 + (i & 3)] = id & 255;
  });
  const read = (name) => readFile(new URL(name, import.meta.url), "utf8");
  const banks = Array.from({ length: 32 }, (_, n) => " .long maps+" + n * 1920 + ",poses+" + n * size).join(
    "\n",
  );
  const asm =
    (await read("amiga.s")) +
    "\n.section .rodata\n.balign 4\n.globl banks,atlas,heights,actors,spots,cells\nbanks:\n" +
    banks +
    "\nspots: .word " +
    points.map(cell).join(",") +
    '\ncells: .incbin "cells.bin"\nheights: .incbin "heights.bin"\natlas: .incbin "atlas.bin"\nmaps: .incbin "maps.bin"\nposes: .incbin "poses.bin"\nactors: .incbin "actors.bin"\n';
  return foxProject(options, {
    sources: { "main.c": await read("amiga.c"), "assets.s": asm },
    files: {
      "maps.bin": maps,
      "cells.bin": cells,
      "heights.bin": Buffer.from(heights),
      "atlas.bin": atlas,
      "poses.bin": poses,
      "actors.bin": actors,
    },
    ext: "adf",
    language: "c",
    views: 32,
  }, 24);
}

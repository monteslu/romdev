import { view, points, cell, fox, heights } from "./world.js";
import { readFileSync } from "node:fs";

// Shared 6502 logic reads the same six indexed tables in both bank formats.
export function bake(platform) {
  const c = platform === "c64",
    w = c ? 640 : 512,
    h = c ? 400 : 512,
    start = c ? 16384 : 57344,
    out = Buffer.alloc(start + 60 * 16384);
  const tiles = new Map();
  for (let a = 0; a < 60; a++) {
    const { light, project } = view(a, 60, false, null, null, 1.37),
      off = start + a * 16384;
    for (let i = 0; i < 1024; i++) {
      const p = project[i];
      out[off + 0x3400 + i] = heights[i];
      if (!p) continue;
      let x = Math.round((p.x * w) / 768),
        y = Math.round((p.y * h) / 512);
      for (const [k, val] of [x, x >> 8, y, y >> 8, p.masks[1]].entries())
        out[off + 8192 + 1024 * k + i] = val;
    }
    for (let j = 0; j < h; j += 8)
      for (let i = 0; i < w; i += 8) {
        const tile = Buffer.alloc(c ? 32 : 64);
        for (let k = 0; k < tile.length; k++) {
          const x = i + (c ? (k % 4) * 2 : k % 8),
            y = j + (c ? k >> 2 : k >> 3);
          const pos =
            Math.floor(((y + 0.5) * 512) / h) * 768 +
            Math.floor(((x + 0.5) * 768) / w);
          const l = light[pos];
          if (c) {
            const d = (k & 1) ^ ((k >> 2) & 1) ? 0.37 : -0.37;
            tile[k] = l < 0 ? 0 : l + d < 1.52 ? 1 : l + d < 3.45 ? 3 : 2;
          } else
            tile[k] =
              l < 0
                ? Math.max(0, Math.min(4, Math.round((-l - 0.52) * 2.9)))
                : 5 + Math.round(l * 2);
        }
        const key = tile.toString("latin1");
        if (!tiles.has(key)) tiles.set(key, { tile, refs: [] });
        tiles
          .get(key)
          .refs.push(off + ((j >> 3) * (w >> 3) + (i >> 3)) * (c ? 1 : 2));
      }
  }
  let id = 0;
  // Split the combined dictionary along the pixel of greatest variance.
  function split(items, n) {
    const len = c ? 32 : 64,
      sums = new Float64Array(len),
      squares = sums.slice();
    let total = 0;
    for (const { tile, refs } of items) {
      const weight = Math.sqrt(refs.length);
      total += weight;
      for (let i = 0; i < len; i++) {
        const x = tile[i];
        sums[i] += x * weight;
        squares[i] += x * x * weight;
      }
    }
    if (n === 1 || items.length === 1) {
      for (let i = 0; i < len; i++) {
        let v = Math.round(sums[i] / total);
        if (c) out[id * 8 + (i >> 2)] |= v << (6 - 2 * (i % 4));
        else
          for (let p = 0; p < 4; p++)
            out[id * 32 + (i >> 3) * 2 + (p & 1) + (p >> 1) * 16] |=
              ((v >> p) & 1) << (7 - (i % 8));
      }
      for (const { refs } of items)
        for (const ref of refs)
          if (c) out[ref] = id;
          else out.writeUInt16LE(id + 512, ref);
      id++;
      return;
    }
    let pivot = 0,
      variance = -1;
    for (let i = 0; i < len; i++) {
      let v = squares[i] * total - sums[i] ** 2;
      if (v > variance) {
        pivot = i;
        variance = v;
      }
    }
    const left = [],
      right = [];
    let weight = 0;
    for (const entry of items)
      if (entry.tile[pivot] * total < sums[pivot]) {
        left.push(entry);
        weight += Math.sqrt(entry.refs.length);
      } else right.push(entry);
    const m = Math.max(
      1,
      n - right.length,
      Math.min(n - 1, left.length, Math.round((n * weight) / total)),
    );
    split(left, m);
    split(right, n - m);
  }
  if (c) split([...tiles.values()], 256);
  else {
    const list = [...tiles.values()];
    split(
      list.filter((it) => it.tile.every((x) => x < 5)),
      200,
    );
    split(
      list.filter((it) => it.tile.every((x) => x >= 5)),
      908,
    );
    split(
      list.filter(
        (it) => it.tile.some((x) => x < 5) && it.tile.some((x) => x >= 5),
      ),
      300,
    );
  }

  // Sprite data. Last sprite is a faceted collectible.
  for (let frame = 0; frame <= 24; frame++) {
    const data = fox(9, frame >> 3, frame & 7);
    for (let y = 0; y < (c ? 21 : 32); y++)
      for (let x = 0; x < (c ? 12 : 16); x++) {
        const sy = Math.floor((y * 40) / (c ? 21 : 32));
        const pixel = (dx) =>
          data[sy * 24 + Math.floor(x * (c ? 2 : 1.5)) + dx];
        let val = c ? Math.max(pixel(0), pixel(1)) : pixel(0);
        if (frame === 24) {
          const u = x - (c ? 5.5 : 7.5),
            v = y - 9,
            d = Math.abs(u) * (c ? 2 : 1.3) + Math.abs(v);
          val = d > 8 ? 0 : d > 6 ? 1 : v < 0 && u < 0 ? 3 : 2;
        }
        if (c)
          out[2048 + 64 * frame + y * 3 + (x >> 2)] |= val << (6 - 2 * (x % 4));
        else
          for (let p = 0; p < 2; p++)
            out[
              49152 +
                256 * frame +
                (y >> 4) * 128 +
                p * 32 +
                (y % 16) * 2 +
                (1 - (x >> 3))
            ] |= ((val >> p) & 1) << (7 - (x % 8));
      }
  }

  const dirs = Array.from(
    { length: 16 },
    (_, i) =>
      [255, 4, 2, 3, 0, 255, 1, 255, 6, 5, 255, 255, 7, 255, 255, 255][i],
  );
  const gems = points.slice(1).map(cell);
  const table =
    Object.entries({
      dirs,
      gLo: gems.map((x) => x & 255),
      gHi: gems.map((x) => x >> 8),
      angles: Array.from({ length: 60 }, (_, i) => Math.round((i * 8) / 60)),
      arc: Array.from({ length: 33 }, (_, i) =>
        Math.round(i * (32 - i) * 0.102),
      ),
    })
      .map(([name, d]) => name + ": .byte " + d.join(","))
      .join("\n") + "\n";
  const game = readFileSync(new URL("c64-pce.s", import.meta.url), "utf8");
  const main = readFileSync(new URL(platform + ".s", import.meta.url), "utf8");
  return { files: { "views.bin": out }, main, game, table };
}

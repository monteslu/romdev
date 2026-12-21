import { foxProject } from "./fox-ports.js";
import { readFileSync } from "node:fs";
import { view, fox, heights, points, cell } from "./world.js";
import { font } from "./mac.js";
const { min, max, round } = Math;
const clamp = (n, hi) => min(hi, max(0, n));
const colors = [
  0x142238, 0xfff7dc, 0xf26525, 0xffcc34, 0xfff190, 0x93eeff, 0x30516a,
  0x51788b, 0xb5c7c6, 0xe5e7d8, 0x233446, 0x00938e,
];
function ramp(start, stops) {
  for (let i = 0; i < 96; i++) {
    const f = (i * (stops.length - 1)) / 95,
      a = min(stops.length - 2, Math.floor(f));
    colors[start + i] = [16, 8, 0].reduce(
      (sum, k) =>
        sum * 256 +
        round(
          ((stops[a] >> k) & 255) * (1 - f + a) +
            ((stops[a + 1] >> k) & 255) * (f - a),
        ),
      0,
    );
  }
}
ramp(16, [0x1c326d, 0x195a9c, 0x208ed2, 0x32cce2, 0xbaf8ed]);
ramp(112, [0x0e2633, 0x105643, 0x248049, 0x63b747, 0xb9e45c, 0xfff7a1]);
// Intermediate shoreline colors blend river and land by subpixel coverage.
for (let i = 0; i < 48; i++) {
  const amount = (1 + (i >> 4)) / 4,
    level = i % 16;
  const blue = colors[16 + level * 6],
    green = colors[112 + level * 6];
  colors[208 + i] = [16, 8, 0].reduce(
    (sum, k) =>
      sum * 256 +
      round(((blue >> k) & 255) * amount + ((green >> k) & 255) * (1 - amount)),
    0,
  );
}
const shade = (v) =>
  v < 0 ? 16 + clamp(round(-v * 32), 95) : 112 + clamp(round(v * 19), 95);
// Shared four-corner gradients. Reserve unique detail tiles for mixed
// shoreline samples and silhouettes with a strong interior edge.
function gradient(key) {
  return Buffer.from(
    Array.from({ length: 16 }, (_, i) => {
      const x = ((i & 3) + 0.5) / 4,
        y = ((i >> 2) + 0.5) / 4;
      const c = (j) => (key >> (4 * j)) & 15;
      return (
        112 +
        round(
          (95 *
            ((c(0) * (1 - x) + c(1) * x) * (1 - y) +
              (c(2) * (1 - x) + c(3) * x) * y)) /
            15,
        )
      );
    }),
  );
}
const views = 48,
  w = 128,
  h = 86;
function bake() {
  const tiles = [],
    ids = new Map(),
    banks = [],
    details = [];
  function id(key, make) {
    if (!ids.has(key)) {
      ids.set(key, tiles.length);
      tiles.push(make());
    }
    return ids.get(key);
  }
  for (let v = 0; v < views; v++) {
    const coverage = new Uint8Array(768 * 512);
    const { light, project } = view(v, views, true, coverage, null, 1.4);
    const bank = Buffer.alloc(8192 + w * h * 2);
    banks.push(bank);
    project.forEach((p, i) => {
      if (!p) return;
      bank.writeUInt16BE(round(p.x / 1.5), 8 * i);
      bank.writeUInt16BE(round(p.y / 1.5), 8 * i + 2);
      bank.set([p.size, ...p.masks], 8 * i + 4);
    });
    const at = (x, y) => light[min(511, y) * 768 + min(767, x)];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const index = 8192 + (y * w + x) * 2;
        const corners = [0, 1, 2, 3].map((j) =>
          at(6 * (x + (j & 1)), 6 * (y + (j >> 1))),
        );
        const water = corners.filter((c) => c < 0).length >= 2;
        let key = 0;
        corners.forEach(
          (c, j) =>
            (key |= clamp(round(water ? -c * 5 : c * 3), 15) << (4 * j)),
        );
        const tile = id(key + (water ? 65536 : 0), () =>
          water ? gradient(key).map((n) => n - 96) : gradient(key),
        );
        bank.writeUInt16BE(tile, index);
        let error = 0;
        const exact = Buffer.alloc(16);
        for (let j = 0; j < 16; j++) {
          const u = x * 6 + Math.floor(((j % 4) + 0.5) * 1.5),
            t = min(511, y * 6 + Math.floor(((j >> 2) + 0.5) * 1.5));
          const wet = coverage[t * 768 + u];
          const sample =
            wet > 0 && wet < 4 ? 208 + (wet - 1) * 16 + 8 : shade(at(u, t));
          exact[j] = sample;
          const delta = sample - tiles[tile][j];
          error +=
            (wet > 0 && wet < 4 ? 30000 : 0) +
            delta * delta +
            (sample < 112 !== water ? 60000 : 0);
        }
        if (error > 3600) details.push({ error, exact, bank, index });
      }
  }
  details.sort((a, b) => b.error - a.error);
  for (const { exact, bank, index } of details) {
    if (tiles.length === 65536) break;
    bank.writeUInt16BE(
      id(exact.toString("hex"), () => exact),
      index,
    );
  }
  const poses = [];
  for (let size = 0; size < 16; size++)
    for (let action = 0; action < 3; action++)
      for (let dir = 0; dir < 8; dir++)
        poses.push(fox(size, action, dir).map((c) => [255, 0, 2, 1][c]));
  return Buffer.concat([Buffer.concat(tiles, 1048576), ...banks, ...poses]);
}
export function makeProject(options) {
  const table = (name, a, type = "B") =>
    "static const " + type + " " + name + "[]={" + Array.from(a) + "};\n";
  const data =
    table("font", font) +
    table("heights", heights) +
    table("gems", points.slice(1).map(cell), "U") +
    table(
      "palette",
      Array.from(colors, (n) => n || 0),
      "L",
    );
  return foxProject(options, {
    language: "c",
    ext: "bin",
    files: { "data.bin": bake() },
    sources: {
      "main.c": readFileSync(
        new URL("maccolor.c", import.meta.url),
        "utf8",
      ).replace("/*TABLES*/", data),
    },
  }, 4, "mac");
}

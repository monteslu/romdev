import { foxProject } from "./fox-ports.js";
import { readFileSync } from "node:fs";
import { terrain, forest, heights, points, cell } from "./orchard.js";
import { fox } from "./world.js";
const { sin, cos, round, hypot, max, min, PI } = Math;
// One byte per sample keeps terrain and executable inside the preview's
// near-model CODE limit. High bits store altitude, low two store light.
function texel(i) {
  let x = ((i % 128) - 64) / 2.5,
    z = ((i >> 7) - 64) / 2.5;
  let h = terrain(x, z),
    dx = terrain(x + 0.2, z) - terrain(x - 0.2, z),
    dz = terrain(x, z + 0.2) - terrain(x, z - 0.2);
  let shade =
    4.8 + 3 * dx - 2 * dz + 0.7 * sin(x + 0.6 * cos(z)) * cos(z * 0.6);
  if (!h) shade = 1.26 + 0.58 * sin(x * 1.9 + cos(z)) + 0.39 * sin(z * 5 + x);
  for (let [a, b, r, f] of forest) {
    let d = hypot(a - x, b - z),
      t = hypot(a + 0.52 * r - x, b + 0.3 * r - z);
    if (t < r * 1.24) shade *= 0.5;
    if (d < r) {
      let y = Math.sqrt(r * r - d * d);
      h = f + r + y;
      shade = 0.5 + (4 * (y + 0.42 * (a - x) + 0.52 * (b - z))) / r;
    }
  }
  return min(31, round(h * 2)) * 8 + min(3, max(0, round((shade - 0.8) / 1.6)));
}
// A 16x8 halftone resolves one of the 256 possible corner combinations.
function gradient(i) {
  let k = i >> 3,
    y = i & 7,
    w = 0;
  const d = [0.06, 0.4, 0.69, 0.95],
    bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let j = 0; j < 16; j++) {
    let x = (j + 0.5) / 16,
      t = (y + 0.5) / 8;
    let v =
      (1 - x) * ((1 - t) * d[k & 3] + t * d[(k >> 2) & 3]) +
      x * ((1 - t) * d[(k >> 4) & 3] + t * d[(k >> 6) & 3]);
    w = w * 2 + (v < (bayer[(j & 3) + (y & 3) * 4] + 0.5) / 16);
  }
  return w;
}
function poses() {
  const data = [];
  for (let action = 0; action < 3; action++)
    for (let d of [0, 2, 4, 6]) {
      const img = fox(12, action, d);
      for (let y = 0; y < 40; y++) {
        let black = 0,
          mask = 0;
        for (let x = 0; x < 24; x++) {
          const color = img[y * 24 + x];
          if (color) mask |= 1 << (27 - x);
          if (color === 1 || (color === 2 && (x + y) % 2 === 0))
            black |= 1 << (27 - x);
        }
        data.push((mask >>> 0) + "UL", (black >>> 0) + "UL");
      }
    }
  return data;
}
export function makeProject(options) {
  let views = 40;
  let array = (name, values, type = "B") =>
    "static const " +
    type +
    " " +
    name +
    "[]={" +
    [...values].join(",") +
    "};\n";
  let data =
    array("font", font) +
    array("sprites", poses(), "L") +
    array(
      "patterns",
      Array.from({ length: 2048 }, (_, i) => gradient(i)),
      "U",
    ) +
    array(
      "land",
      Uint8Array.from({ length: 16384 }, (_, i) => texel(i)),
    ) +
    array("heights", heights) +
    array("gems", points.slice(1).map(cell), "U") +
    array(
      "trig",
      Array.from({ length: views + 16 }, (_, i) =>
        round(256 * sin((2 * PI * i) / views)),
      ),
      "int",
    );
  return foxProject(options, {
    language: "c",
    ext: "bin",
    sources: {
      "main.c": readFileSync(new URL("mac.c", import.meta.url), "utf8").replace(
        "/*TABLES*/",
        data,
      ),
    },
  }, 3, "mac");
}

export const font = [
  14, 17, 17, 31, 17, 17, 17, 30, 17, 17, 30, 17, 17, 30, 14, 17, 16, 16, 16,
  17, 14, 30, 17, 17, 17, 17, 17, 30, 31, 16, 16, 30, 16, 16, 31, 31, 16, 16,
  30, 16, 16, 16, 14, 17, 16, 23, 17, 17, 15, 17, 17, 17, 31, 17, 17, 17, 31, 4,
  4, 4, 4, 4, 31, 7, 2, 2, 2, 2, 18, 12, 17, 18, 20, 24, 20, 18, 17, 16, 16, 16,
  16, 16, 16, 31, 17, 27, 21, 21, 17, 17, 17, 17, 25, 21, 19, 17, 17, 17, 14,
  17, 17, 17, 17, 17, 14, 30, 17, 17, 30, 16, 16, 16, 14, 17, 17, 17, 21, 18,
  13, 30, 17, 17, 30, 20, 18, 17, 15, 16, 16, 14, 1, 1, 30, 31, 4, 4, 4, 4, 4,
  4, 17, 17, 17, 17, 17, 17, 14, 17, 17, 17, 17, 17, 10, 4, 17, 17, 17, 21, 21,
  21, 10, 17, 17, 10, 4, 10, 17, 17, 17, 17, 10, 4, 4, 4, 4, 31, 1, 2, 4, 8, 16,
  31,
];

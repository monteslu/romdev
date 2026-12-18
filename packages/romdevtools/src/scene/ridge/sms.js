import { foxProject } from "./fox-ports.js";
import { readFile } from "node:fs/promises";
import { view, heights, points, cell } from "./world.js";
import { handheldActors } from "./gbc.js";
import { quantize } from "./ridge-tiles.js";

// Order the river and grass on separate ramps when averaging training
// samples. A mixed pixel can only become one of the two transition colors.
const coverage = [32, 32, 32, 32, 23, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const metric = [0, 1, 2, 3, 8, 24, 41, 40, 39, 38, 37, 36, 35, 34, 33, 32];
// Partition by silhouette. Compute brightness separately on each side,
// otherwise averaging blue with dark grass can produce a white pixel.
function shorelinePatterns(group, n) {
  const shapes = group.map((t) => t.map((v) => 32 - coverage[v]));
  const centers = quantize(shapes, n);
  const shades = centers.map(() => new Uint32Array(64));
  const count = centers.map(() => new Uint32Array(64));
  for (const [i, t] of group.entries()) {
    const id = shapes[i].id;
    for (let j = 0; j < 64; j++) {
      if (
        (t[j] <= 3 && centers[id][j] < 6) ||
        (t[j] >= 6 && centers[id][j] > 26)
      ) {
        shades[id][j] += t[j];
        count[id][j]++;
      }
    }
  }
  return centers.map((t, i) =>
    t.map((v, j) =>
      v >= 6 && v <= 26
        ? v < 16
          ? 4
          : 5
        : count[i][j]
          ? Math.round(shades[i][j] / count[i][j])
          : v < 6
            ? 2
            : 11,
    ),
  );
}
const cost = coverage.map((a, i) =>
  coverage.map((b, j) => {
    const diff = (a - b) / 2;
    const shade = (i <= 3 && j <= 3) || (i >= 6 && j >= 6) ? i - j : 0;
    return diff * diff + shade * shade;
  }),
);
const flips = [0, 7, 56, 63];
function writePattern(data, off, t) {
  for (let j = 0; j < 64; j++)
    for (let b = 0; b < 4; b++)
      data[off + (j >> 3) * 4 + b] |= ((t[j] >> b) & 1) << (7 - (j & 7));
}
function sample(light, i) {
  const a = new Uint8Array(64);
  let gx = 0,
    gy = 0;
  for (let j = 0; j < 64; j++) {
    const x = (i % 96) * 8 + (j & 7),
      y = Math.floor(i / 96) * 8 + (j >> 3);
    const off = Math.min(y, 510) * 768 + Math.min(x, 766);
    let wet = 0,
      w = 0,
      l = 0;
    for (let yy = 0; yy < 2; yy++)
      for (let xx = 0; xx < 2; xx++) {
        const v = light[off + 768 * yy + xx];
        if (v < 0) {
          wet++;
          w -= v;
        } else l += v;
      }
    const dither = (x ^ y) & 1 ? 0.17 : -0.17;
    let shade;
    if (wet === 0)
      shade = Math.max(6, Math.min(15, Math.round(5.3 + l * 0.4825 + dither)));
    else if (wet === 4)
      shade = Math.max(0, Math.min(3, Math.round(0.65 + w * 0.325 + dither)));
    else shade = wet >= 2 ? 4 : 5;
    // Compress the brightness range near water to keep tile boundaries
    // from alternating between the brightest and darkest grass.
    if (shade >= 6) {
      let dist = 7;
      for (let d = 1; d <= 5; d += 2) {
        const k = 768 * d;
        if (
          (off >= k && light[off - k] < 0) ||
          (off + k < light.length && light[off + k] < 0) ||
          (x >= d && light[off - d] < 0) ||
          (x + d < 768 && light[off + d] < 0)
        ) {
          dist = d;
          break;
        }
      }
      if (dist < 7) shade = Math.round(11 + ((shade - 11) * (dist + 1)) / 8);
    }
    a[j] = shade;
    gx += metric[shade] * ((j & 7) - 3.5);
    gy += metric[shade] * ((j >> 3) - 3.5);
  }
  const flip = (gx < 0 ? 7 : 0) | (gy < 0 ? 56 : 0);
  return {
    a,
    water: a.some((v) => v <= 4),
    land: a.some((v) => v > 4),
    seed: a.map((_, j) => a[j ^ flip]),
    err: Infinity,
  };
}
function fit(t, pattern, id) {
  for (let k = 0; k < 4; k++) {
    let e = 0,
      f = flips[k];
    for (let j = 0; j < 64; j++) {
      const x = t.a[j],
        y = pattern[j ^ f];
      const edge = (j & 7) === 0 || (j & 7) === 7 || j < 8 || j >= 56;
      e += cost[x][y] * (edge ? 2 : 1);
      if (e >= t.err) break;
    }
    if (e < t.err) {
      t.err = e;
      t.word = id | (k << 9);
    }
    if (!e) break;
  }
}
function terrain(data, camera) {
  const groups = [[], [], []];
  // Train on sixteen evenly spaced views, then pack one angle at a time.
  function render(n) {
    const { light, project } = camera(n);
    const base = 130 * 16384 + n * 8192;
    for (let i = 0; i < 1024; i++) {
      const p = project[i];
      if (!p) continue;
      data.writeUInt16LE(p.x, base + 2 * i);
      data.writeUInt16LE(p.y, base + 2048 + 2 * i);
      data[base + 4096 + i] = p.masks[1];
      data[base + 5120 + i] = p.masks[0];
      data[base + 6144 + i] = p.masks[2];
    }
    return Array.from({ length: 96 * 64 }, (_, i) => sample(light, i));
  }
  for (let n = 0; n < 128; n += 8)
    for (const { seed } of render(n)) {
      const wet = seed.some((v) => v <= 4);
      groups[wet ? (seed.some((v) => v > 4) ? 1 : 0) : 2].push(seed);
    }
  // A learned atlas can omit a solid shade. Preserve a complete ramp so
  // large shadows and pools never repeat a contour in place of flat color.
  const shared = Array.from({ length: 16 }, (_, i) =>
    new Uint8Array(64).fill(i),
  );
  for (let i = 0; i < 15; i++)
    if (i !== 3 && i !== 4 && i !== 5)
      shared.push(
        Uint8Array.from({ length: 64 }, (_, j) => i + ((j ^ (j >> 3)) & 1)),
      );
  shared.push(
    ...quantize(groups[0], 20),
    ...shorelinePatterns(groups[1], 86),
    ...quantize(groups[2], 122),
  );
  shared.forEach((p, k) => writePattern(data, 194 * 16384 + 32 * k, p));
  for (let n = 0; n < 128; n++) {
    const frame = render(n);
    const base = (n + 2) * 16384;
    for (const t of frame)
      for (let j = 0; j < shared.length && t.err; j++) {
        // Exclude pure ground patterns from water and vice versa.
        if (j >= 28 && j < 48 && !t.water) continue;
        if (j >= 134 && !t.land) continue;
        fit(t, shared[j], j);
      }
    // Preserve small features that would otherwise be averaged away.
    for (let j = 0; j < 48; j++) {
      const p = frame.reduce((a, b) => (a.err > b.err ? a : b)).a;
      writePattern(data, base + 32 * j, p);
      for (const t of frame) if (t.err) fit(t, p, 256 + (n & 1) * 48 + j);
    }

    frame.forEach((t, i) => data.writeUInt16LE(t.word, base + 1536 + 2 * i));
  }
}
export function makeProject(options) {
  return makeMode4(undefined,undefined,options);
}

export async function makeMode4(gearPalette, camera = (n) => view(n, 128, true), options) {
  const banks = Buffer.alloc(4 << 20);
  terrain(banks, camera);
  const art = handheldActors(),
    actors = Buffer.alloc(32 * 258);
  for (let i = 0; i < 258; i++) {
    const p = Uint8Array.from({ length: 64 }, (_, j) => {
      const at = 16 * Math.min(i, 256) + 2 * (j >> 3),
        b = 7 - (j & 7);
      const c = ((art[at] >> b) & 1) | (((art[at + 1] >> b) & 1) << 1);
      return i === 257
        ? [0, 1, 6, 6][c]
        : i === 256
          ? [0, 1, 4, 3][c]
          : i % 8 >= 6 && i >= 128
            ? [0, 1, 5, 3][c]
            : c;
    });
    writePattern(actors, 32 * i, p);
  }
  const table = (name, a) =>
    "const unsigned char " + name + "[]={" + Array.from(a).join(",") + "};\n";
  const defs =
    table("poses", actors) +
    table("height", heights) +
    "const unsigned int spots[]={" +
    points.map(cell).join(",") +
    "};\n";
  return foxProject(options, {
    language: "c",
    sources: {
      "main.c":
        (gearPalette ? "#define GEAR 1\n" + table("colors", gearPalette) : "") +
        defs + (await readFile(new URL("sms.c", import.meta.url), "utf8")),
    },
    ext: gearPalette ? "gg" : "sms",
    banks: banks,

  }, 24);
}

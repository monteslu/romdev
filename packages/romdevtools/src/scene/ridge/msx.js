import { foxProject } from "./fox-ports.js";
import { readFileSync } from "node:fs";
import { view, fox, heights, points, cell } from "./world.js";
import { quantize } from "./ridge-tiles.js";
const bank = 16384,
  count = 60;
const clip = (v, max) => Math.min(max, Math.max(0, v));
// Water and grass have disjoint luminance ramps. Train the shape of
// riverbanks at a higher weight than the contours within each ramp.
function tile(light, coverage, x, y) {
  const t = new Uint8Array(64);
  for (let j = 0; j < 64; j++) {
    const xx = x + (j & 7),
      yy = y + (j >> 3);
    let w = 0,
      c = 0,
      u = 0,
      d = 0,
      n = 0;
    for (
      let a = Math.floor((yy * 512) / 352);
      a < Math.floor(((yy + 1) * 512) / 352);
      a++
    )
      for (let b = Math.floor(xx * 1.5); b < Math.floor((xx + 1) * 1.5); b++) {
        const i = a * 768 + b,
          v = light[i];
        w += coverage[i];
        c += 4;
        if (v < 0) u -= v;
        else {
          d += v;
          n++;
        }
      }
    w /= c;
    t[j] =
      w > 0.32 && w < 0.68
        ? 58
        : w >= 0.68
          ? Math.round(clip((18 * u) / Math.max(1, c / 4 - n), 36))
          : 84 + Math.round(clip((12 * d) / Math.max(1, n), 60));
  }
  return t;
}
// Each TMS row has just two inks. Find the best pair and preserve
// sub-tone brightness with a small ordered dither on shallow ramps.
function encode(t, dst, i, stride, plus) {
  const tones = plus
    ? [4, 5, 6, 7, 13, 12, 2, 3, 10, 11, 14]
    : [4, 5, 7, 7, 12, 12, 12, 2, 3, 3, 11];
  const levels = [0, 13, 25, 36, 58, 84, 95, 107, 120, 132, 144];
  // Very flat tiles can occur hundreds of times on the same hillside.
  // Remove isolated specks at the palette boundary before encoding them.
  const lo = Math.min(...t),
    hi = Math.max(...t);
  if (hi - lo <= 9) {
    const mean = t.reduce((n, v) => n + v, 0) / 64;
    const shade = levels.reduce(
      (a, v, i) => (Math.abs(v - mean) < Math.abs(levels[a] - mean) ? i : a),
      0,
    );
    dst.fill(0, i * 8, i * 8 + 8);
    dst.fill(tones[shade] * 17, stride + i * 8, stride + i * 8 + 8);
    return;
  }
  for (let y = 0; y < 8; y++) {
    let l = 255,
      h = 0;
    for (let j = y * 8; j < y * 8 + 8; j++) {
      l = Math.min(l, t[j]);
      h = Math.max(h, t[j]);
    }
    let a = 0,
      b = 10;
    while (a < 10 && levels[a + 1] <= l) a++;
    while (b > 0 && levels[b - 1] >= h) b--;
    if (h - l > 18) {
      let s = 0,
        m = 0,
        n = 0;
      for (let j = y * 8; j < y * 8 + 8; j++) {
        if (t[j] < (l + h) / 2) {
          s += t[j];
          n++;
        } else m += t[j];
      }
      while (a + 1 < b && s / n > (levels[a] + levels[a + 1]) / 2) a++;
      while (b - 1 > a && m / (8 - n) < (levels[b] + levels[b - 1]) / 2) b--;
    }
    let v = 0;
    for (let x = 0; x < 8; x++) {
      const threshold =
        h - l > 16
          ? 0.5
          : (plus ? [0.22, 0.58, 0.78, 0.42] : [0.18, 0.6, 0.82, 0.4])[
              (x & 1) + 2 * (y & 1)
            ];
      v =
        v * 2 +
        (t[8 * y + x] >= levels[a] + threshold * (levels[b] - levels[a]));
    }
    dst[i * 8 + y] = v;
    dst[stride + i * 8 + y] = tones[b] * 16 + tones[a];
  }
}
function loss(t, g, best) {
  let e = 0;
  for (let i = 0; i < 64; i++) {
    const d = t[i] - g[i];
    e += d * d * (i < 8 || i >= 56 || i % 8 === 0 || i % 8 === 7 ? 2 : 1);
    if (e >= best) break;
  }
  return e;
}
function fit(t, set, base, best) {
  for (let i = 0; i < set.length; i++) {
    const e = loss(t, set[i], best);
    if (e < best) {
      best = e;
      t.id = base + i;
    }
  }
  t.loss = best;
}
function actor(dst) {
  for (let pose = 0; pose < 24; pose++) {
    const f = fox(12, pose >> 3, pose % 8);
    for (let y = 0; y < 28; y++)
      for (let x = 0; x < 16; x++) {
        const p =
          f[
            (Math.floor((y * 36) / 28) + 4) * 24 + Math.floor((x * 22) / 16) + 1
          ];
        if (!p) continue;
        const j = y + 4;
        dst[
          pose * 192 + (j >> 4) * 96 + (p - 1) * 32 + (x >> 3) * 16 + (j & 15)
        ] |= 128 >> (x & 7);
      }
  }
}
export function terrain(plus) {
  const rom = Buffer.alloc(64 * bank);
  const sets = [],
    tiles = [];
  const coverage = new Uint8Array(768 * 512);
  for (let k = 0; k < count; k++) {
    const dst = rom.subarray((k + 1) * bank, (k + 2) * bank);
    const { light, project } = view(k, count, true, coverage, null, 1.48);
    for (const [i, p] of project.entries())
      if (p) {
        dst[4096 + i] = clip(Math.round(p.x / 3), 255);
        dst[5120 + i] = Math.round((p.y * 176) / 512);
        for (let b = 0; b < 3; b++) dst[6144 + b * 1024 + i] = p.masks[b];
      }
    dst.set(heights, 9216);
    actor(dst.subarray(10240));
    const local = [];
    for (let y = 0; y < 352; y += 8)
      for (let x = 0; x < 512; x += 8) {
        const t = tile(light, coverage, x, y);
        local.push(t);
        tiles.push(t);
      }
    sets.push({ dst, local });
  }
  const lib = quantize(tiles, plus ? 190 : 254);
  for (let pass = 0; pass < 2; pass++) {
    const sums = lib.map(() => new Int32Array(64)),
      sizes = new Int32Array(lib.length);
    for (const t of tiles) {
      fit(t, lib, 0, loss(t, lib[t.id], Infinity));
      sizes[t.id]++;
      for (let j = 0; j < 64; j++) sums[t.id][j] += t[j];
    }
    if (pass === 0)
      lib.forEach((t, i) => {
        if (sizes[i])
          for (let j = 0; j < 64; j++) t[j] = Math.round(sums[i][j] / sizes[i]);
      });
  }
  const common = rom.subarray(61 * bank);
  lib.forEach((g, i) => encode(g, common, i, 2048, plus));
  for (let i = 0; i < 2; i++) {
    common.set([0, 24, 60, 126, 126, 60, 24, 0], (254 + i) * 8);
    common.set(
      [17, 225, 241, 225, 225, 225, 225, 17].map((x) =>
        i ? (x === 225 ? (plus ? 129 : 161) : x) : 65,
      ),
      2048 + (254 + i) * 8,
    );
  }
  for (const { dst, local } of sets) {
    if (plus) {
      const fine = quantize(
        [...local]
          .sort((a, b) => b.loss - a.loss)
          .slice(0, 90)
          .map((t) => t.slice()),
        64,
      );
      fine.forEach((t, i) => encode(t, dst.subarray(2816), i, 512, true));
      for (const t of local) fit(t, fine, 190, t.loss);
    }
    local.forEach((t, i) => (dst[i] = t.id));
  }
  return rom;
}
export function makeProject(options, plus = false) {
  const dx = Array.from({ length: 60 }, (_, i) =>
    [4, 0, 6, 2].map(
      (d) => [32, 33, 1, -31, -32, -33, -1, 31][(d + Math.round(i / 7.5)) % 8],
    ),
  ).flat();
  const game =
    "#define PLUS " +
    Number(plus) +
    "\nconst signed char delta[]={" +
    dx +
    "};\nconst unsigned int gems[]={" +
    points.slice(1).map(cell) +
    "};\n" +
    readFileSync(new URL("msx.c", import.meta.url), "utf8");
  return foxProject(options, {
    language: "c",
    ext: "rom",
    sources: {
      "main.c": game,
      "msx_crt0.s": readFileSync(
        new URL("msx_crt0.s", import.meta.url),
        "utf8",
      ),
    },
    banks: terrain(plus),

  }, 6, "msx");
}

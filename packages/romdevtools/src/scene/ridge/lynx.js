import { hollow6502 } from "./fox6502.js";
import { readFileSync } from "node:fs";
import { view, heights, points, cell } from "./world.js";
import { quantize } from "./ridge-tiles.js";

const count = 48,
  offsets = Buffer.alloc(2048),
  height = Buffer.from(heights);
let n = 0;
for (let i = 0; i < 1024; i++)
  if (height[i] !== 255) offsets.writeUInt16LE(0x9af0 + 5 * n++, 2 * i);
const colors = [
  0x212, 0x146, 0x179, 0x29c, 0x6de, 0x4ba, 0x143, 0x265, 0x384, 0x6b4, 0x9d5,
  0xce7, 0xffa, 0xf52, 0xfb2, 0xfff,
];
const palette = Buffer.from([
  ...colors.map((v) => (v >> 4) & 15),
  ...colors.map((v) => ((v & 15) << 4) | (v >> 8)),
]);
const clamp = (v, m) => Math.min(Math.max(0, v), m);
// Water, a narrow band of partial coverage, then seven grass tones.
// Extra distance between the ramps keeps the shape of a bank intact.
function sample(light, cov, x, y) {
  let w = 0,
    l = 0,
    a = 0,
    b = 0,
    c = 0;
  for (
    let j = Math.floor((y * 512) / 216);
    j < Math.floor(((y + 1) * 512) / 216);
    j++
  )
    for (
      let k = Math.floor((x * 768) / 320);
      k < Math.floor(((x + 1) * 768) / 320);
      k++
    ) {
      const i = j * 768 + k,
        v = light[i];
      w += cov[i];
      c += 4;
      if (v >= 0) {
        l += v;
        a++;
      } else b -= v;
    }
  if (w / c > 0.3 && w / c < 0.7) return 56;
  return w / c >= 0.7
    ? Math.round(8 * clamp((1.55 * b) / Math.max(1, c / 4 - a) - 0.45, 3))
    : 80 + Math.round(8 * clamp((l / Math.max(a, 1)) * 1.31, 6));
}
function pattern(buf, base, stride, k, t) {
  const ink = (v) =>
    v < 43
      ? 1 + clamp(Math.round(v / 8), 3)
      : v < 70
        ? 5
        : 6 + clamp(Math.round((v - 80) / 8), 6);
  for (let j = 0; j < 32; j++)
    buf[base + k + stride * j] = ink(t[2 * j]) * 16 + ink(t[2 * j + 1]);
}
export function landscape() {
  const tiles = [],
    rom = Buffer.alloc(524288),
    views = [];
  for (let v = 0; v < count; v++) {
    const dst = rom.subarray(32768 + v * 10240, 32768 + (v + 1) * 10240);
    const cov = new Uint8Array(768 * 512),
      { light, project } = view(v, count, true, cov, null, 1.43);
    let j = 0x1af0;
    for (const p of project)
      if (p) {
        dst[j++] = Math.round((p.x * 160) / 768);
        dst[j++] = Math.round((p.y * 216) / 512);
        for (const mask of p.masks) dst[j++] = mask;
      }
    if (j > 10240) throw Error("view overflow");
    const local = [];
    for (let y = 0; y < 216; y += 8)
      for (let x = 0; x < 320; x += 8) {
        const t = Uint8Array.from({ length: 64 }, (_, i) =>
          sample(light, cov, x + (i % 8), y + (i >> 3)),
        );
        local.push(t);
        tiles.push(t);
      }
    views.push({ dst, local });
  }
  const shared = quantize(tiles, 512);
  // Fit each gradient to the actual bank, giving boundary pixels a
  // higher weight so adjacent tiles agree on the river silhouette.
  const loss = (t, g, best = Infinity) => {
    let e = 0;
    for (let i = 0; i < 64; i++) {
      let d = t[i] - g[i];
      e += d * d * (i < 8 || i >= 56 || i % 8 === 0 || i % 8 === 7 ? 2 : 1);
      if (e >= best) break;
    }
    return e;
  };
  function choose(t, set, base, best) {
    for (let k = 0; k < set.length; k++) {
      const e = loss(t, set[k], best);
      if (e < best) {
        t.id = k + base;
        best = e;
      }
    }
    t.loss = best;
  }
  for (let pass = 0; pass < 3; pass++) {
    const sums = shared.map(() => new Int32Array(64)),
      sizes = new Int32Array(512);
    for (const t of tiles) {
      choose(t, shared, 0, loss(t, shared[t.id]));
      const sum = sums[t.id];
      sizes[t.id]++;
      for (let j = 0; j < 64; j++) sum[j] += t[j];
    }
    if (pass < 2)
      shared.forEach((g, i) => {
        if (sizes[i])
          for (let j = 0; j < 64; j++) g[j] = Math.round(sums[i][j] / sizes[i]);
      });
  }
  // Store the same byte of 256 gradients on one page for indexed 65SC02 reads.
  shared.forEach((t, i) =>
    pattern(rom, 211 + 0x3e00 + (i >> 8) * 8192, 256, i & 255, t),
  );
  for (const { dst, local } of views) {
    const detail = quantize(
      [...local]
        .sort((a, b) => b.loss - a.loss)
        .slice(0, 168)
        .map((t) => t.slice()),
      128,
    );
    detail.forEach((t, i) => pattern(dst, 0, 128, i, t));
    local.forEach((t, i) => {
      choose(t, detail, 512, t.loss);
      const id = t.id;
      dst[4096 + i * 2] = id & 255;
      dst[4097 + i * 2] = id >> 8;
    });
  }
  return rom;
}
export function makeProject({ foxHollow = false } = {}) {
  const data = landscape();
  const dirs = Buffer.from(
    Array.from({ length: 48 }, (_, i) =>
      [0, 2, 4, 6].map(
        (d) => [32, 33, 1, -31, -32, -33, -1, 31][(d + Math.round(i / 6)) % 8],
      ),
    ).flat(),
  );
  const gems = Buffer.alloc(14);
  points.slice(1).forEach((p, i) => gems.writeUInt16LE(cell(p), 2 * i));
  return {
    ext: "lnx",
    sources: { "main.s": hollow6502("lynx", readFileSync(new URL("lynx.s", import.meta.url), "utf8"), foxHollow) },
    files: {
      "music.inc": readFileSync(new URL("lynx-music.inc", import.meta.url), "utf8"),
      "actors.inc": readFileSync(new URL("lynx-actors.inc", import.meta.url), "utf8"),
      "fox.bin": actors(),
      "palette.bin": palette,
      "dirs.bin": dirs,
      "gems.bin": gems,
    },
    banks: prepareBanks(data),

  };
}

// Four directions and three poses. Each scanline contains three groups
// of four pixels to match the three depth samples in the projection.
function actors() {
  const front = [
    "k..........k",
    "kk........kk",
    "kwk..rr..kwk",
    "kwrrrrrrrrwk",
    "krrrrrrrrrrk",
    "krrwkrrkwrrk",
    "krrkkrrkkrrk",
    "kwwwrkkwwwwk",
    ".kwwwwwwwwk.",
    "..kkkkkkkk..",
  ];
  const side = [
    "..k.....k...",
    "..kk...kk...",
    "..kwkkkrk...",
    ".kwwrrrrrk..",
    ".krrrrrrrrk.",
    ".krrrrrrkwk.",
    ".krrrrrrkkwk",
    ".krrwwwwwwwk",
    "..krwwwwwwk.",
    "...kkkkkk...",
  ];
  const back = [
    "k..........k",
    "kk........kk",
    "krk..kk..krk",
    "krrkkrrkkrrk",
    "krrrrrrrrrrk",
    "krrrrrrrrrrk",
    "krrrrrrrrrrk",
    "krrrrrrrrrrk",
    ".krrrrrrrrk.",
    "..kkkkkkkk..",
  ];
  const frames = [];
  for (let action = 0; action < 3; action++)
    for (let d = 0; d < 4; d++) {
      const belly = d === 2 ? "rr" : d === 0 ? "ww" : "rw";
      const body = [
        "...krrrrk...",
        "..krr" + belly + "rrk..",
        ".kkrr" + belly + "rrkk.",
        "kwwkr" + belly + "rkkk.",
        "kkkrkrrrkk..",
        ".kwkrkkrrk..",
        "..kkk..kkk..",
        "..kkk..kkk..",
      ];
      if (d === 2 || d === 1 || d === 3) {
        body[2] = "wwkrrrrrrkk.";
        body[3] = "kwwkrrrrrwk.";
        body[4] = ".krrkkrrrkk.";
        body[5] = "..krrkkrrk..";
      }
      if (action === 1) {
        body[6] = ".kkk...kkk..";
        body[7] = "......kkk...";
      }
      if (action === 2) {
        body[0] = "ww.krrrrk.ww";
        body[1] = ".kkrr" + belly + "rrkk.";
        body[3] = "...krwwrk...";
        body[6] = ".kkk....kkk.";
        body[7] = "............";
      }
      for (let row of [...(d === 0 ? front : d === 2 ? back : side), ...body]) {
        if (row.length !== 12) throw Error(row);
        if (d === 3) row = [...row].reverse().join("");
        for (let x = 0; x < 12; x += 4)
          frames.push(
            [...row.slice(x, x + 4)].reduce(
              (n, c) => n * 4 + ".krw".indexOf(c),
              0,
            ),
          );
      }
    }
  return Buffer.from(frames);
}

function prepareBanks(data) {
  height.copy(data,211+0x2e00);
  offsets.copy(data,211+0x3200);
  return data;
}

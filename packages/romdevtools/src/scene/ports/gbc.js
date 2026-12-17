import { renderer } from "../turntable-render.js";
import { readFile } from "node:fs/promises";
const ramps = [
  [0, 2, 5, 8],
  [0, 5, 10, 15],
  [0, 2, 3, 4],
  [2, 3, 4, 5],
  [3, 5, 6, 7],
  [5, 7, 9, 11],
  [8, 10, 12, 14],
  [10, 12, 14, 15],
];
const colors = Buffer.alloc(256);
for (let g = 0; g < 4; g++)
  for (let p = 0; p < 32; p++) {
    const k = ramps[p >> 2][p & 3] / 15;
    const r = Math.round(31 * k ** 2.1),
      b = Math.round(31 * k ** 0.56),
      v = Math.round(31 * k ** 1.1);
    const [x, y, z] = [
      [r, v, b],
      [b, v, r],
      [v, r, b],
      [b, r, v],
    ][g];
    colors.writeUInt16LE(x + y * 32 + z * 1024, g * 64 + p * 2);
  }
function encode(fr, t, dest, at) {
  const a = t * 64;
  let lo = 15,
    hi = 0;
  for (let j = 0; j < 64; j++) {
    let v = fr[a + j];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  let id = 0,
    best = Infinity;
  for (let i = 0; i < 8; i++) {
    const c = ramps[i],
      e = Math.max(0, c[0] - lo) ** 2 + Math.max(0, hi - c[3]) ** 2 + 0.01 * (c[3] - c[0]);
    if (e < best) {
      id = i;
      best = e;
    }
  }
  const pal = ramps[id];
  for (let j = 0; j < 64; j++) {
    const v = fr[a + j],
      x = j % 8,
      y = j >> 3;
    let i = v >= pal[2] ? 2 : v >= pal[1] ? 1 : 0;
    if (
      (v - pal[i]) / (pal[i + 1] - pal[i]) >
      ((Math.imul((t * 64 + j) ^ 0xf51238, 0x91b3529d) >>> 16) ^
        (Math.imul((t * 64 + j + 97) ** 2, 0x88c56b1) >>> 16)) /
        65536
    )
      i++;
    dest[at + 2 * y] |= (i & 1) << (7 - x);
    dest[at + 2 * y + 1] |= (i >> 1) << (7 - x);
  }
  return id;
}
export async function makeProject() {
  const views = 128,
    { render } = renderer(null, views);
  const data = Buffer.alloc(80 * 16384),
    body = Buffer.alloc(5 * 4096);
  for (let tilt = 0; tilt < 5; tilt++) {
    const fs = [];
    for (let f = 0; f < views; f++) {
      const l = render(f, tilt),
        fr = new Uint8Array(360 * 64);
      for (let y = 0; y < 144; y++)
        for (let x = 0; x < 160; x++) {
          const u = Math.floor(128 + (x - 79.5) * 1.65),
            v = Math.floor(120 + (y - 71.5) * 1.65);
          const k = v * 256 + u;
          fr[((y >> 3) * 20 + (x >> 3)) * 64 + 8 * (y & 7) + (x & 7)] = Math.min(
            15,
            Math.round(0.535 * (l[k] + l[k + 1] + l[k + 256] + l[k + 257])),
          );
        }
      fs.push(fr);
    }
    const base = fs[0].slice(),
      hist = new Uint8Array(16);
    for (let j = 0; j < base.length; j++) {
      hist.fill(0);
      for (const fr of fs) hist[fr[j]]++;
      let i = 0;
      while (i < 15 && hist[i] < 64) {
        hist[i + 1] += hist[i];
        i++;
      }
      base[j] = i;
    }
    const ids = [],
      pals = [];
    let id = 1;
    for (let t = 0; t < 360; t++) {
      if (base.subarray(t * 64, t * 64 + 64).some(Boolean)) {
        ids[t] = id;
        pals[t] = encode(base, t, body, tilt * 4096 + 16 * id++);
      } else ids[t] = pals[t] = 0;
    }
    if (id > 208) throw Error("GBC body overflow");
    for (const [f, fr] of fs.entries()) {
      const a = (128 * tilt + f) * 2048;
      const top = ids
        .map((id, t) => {
          let err = 0;
          for (let j = t * 64; j < t * 64 + 64; j++) err += (fr[j] - base[j]) ** 2;
          const k = a + Math.floor(t / 20) * 32 + (t % 20);
          data[k] = id;
          data[k + 576] = pals[t] | ((tilt & 1) << 3);
          return { k, t, err };
        })
        .sort((a, b) => b.err - a.err);
      for (let j = 0; j < 48; j++) {
        const { k, t } = top[j];
        data[k] = 208 + j;
        data[k + 576] = encode(fr, t, data, a + 1152 + 16 * j) | ((tilt & 1) << 3);
      }
    }
  }
  let asm = await readFile(new URL("gbc.asm", import.meta.url), "utf8");
  for (let i = 0; i < 80; i++)
    asm +=
      '\nSECTION "View' +
      i +
      '",ROMX[$4000],BANK[' +
      (i + 1) +
      ']\n INCBIN "views.bin",' +
      i * 16384 +
      ",16384\n";
  for (let i = 0; i < 5; i++)
    asm +=
      '\nSECTION "Body' +
      i +
      '",ROMX[$4000],BANK[' +
      (81 + i) +
      ']\n INCBIN "body.bin",' +
      i * 4096 +
      ",4096\n";
  return {
    views,
    tilts: 5,
    files: { "views.bin": data, "body.bin": body, "colors.bin": colors },
    asm,
    ext: "gbc",
    controls: "Left/right rotate, up/down elevation, A reverse, B glaze, Start pause.",
  };
}

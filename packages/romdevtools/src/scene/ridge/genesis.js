import { foxProject } from "./fox-ports.js";
import { fitShore, landscape, shoreValue, shoreIndex } from "./shore.js";
import { readFile } from "node:fs/promises";
import { quantize } from "./ridge-tiles.js";
import { view, fox, heights } from "./world.js";
// Keep shoreline coverage separate from brightness. Flips are free in the VDP.
function encode(src, limit, palette, patterns) {
  const first = patterns.length;
  if(palette===3){
    const {code,ids}=fitShore(src,limit);
    src.forEach((t,i)=>t.id=first+palette*8192+ids[i]);
    for(const t of code)patterns.push(Array.from(t,shoreIndex));
    return;
  }
  let code = quantize(src, limit);
  // Reassign by whole-tile error, with extra weight on the outside pixels.
  const distortion = (a, b, best) => {
    let sum = 0;
    for (let j = 0; j < 64; j++) {
      let d = a[j] - b[j];
      sum +=
        d * d * ((j & 7) === 0 || (j & 7) === 7 || j < 8 || j >= 56 ? 2 : 1);
      if (sum >= best) break;
    }
    return sum;
  };
  for (let pass = 0; pass < 3; pass++) {
    const count = new Uint16Array(code.length),
      avg = code.map(() => new Float32Array(64));
    for (const a of src) {
      let error = distortion(a, code[a.id], Infinity);
      for (let i = 0; i < code.length && error !== 0; i++) {
        const e = distortion(a, code[i], error);
        if (e < error) {
          a.id = i;
          error = e;
        }
      }
      count[a.id]++;
      const sum = avg[a.id];
      for (let j = 0; j < 64; j++) sum[j] += a[j];
    }
    code = avg.map((a, i) => (count[i] ? a.map((v) => v / count[i]) : code[i]));
  }
  for (const a of src) a.id += first + palette * 8192;
  for (const a of code) patterns.push(Array.from(a,Math.round));
}
export async function makeProject(options) {
  const out = Buffer.alloc(32768 * 64);
  for (let n = 0; n < 64; n++) {
    const { light, project } = view(n, 64, true, null, null, 1.64);
    const pixels = landscape(light, 352);
    const tiles = [],
      land = [],
      water = [],
      bank = [];
    for (let i = 0; i < 64 * 44; i++) {
      let a = new Uint8Array(64),
        wet = 0;
      for (let k = 0; k < 64; k++) {
        const x = (i % 64) * 8 + (k % 8),
          y = (i >> 6) * 8 + (k >> 3);
        const v = pixels[y * 512 + x];
        a[k] = v;
        wet += v >= 32 ? 0.5 : v > 16 ? 1 : 0;
      }
      let dx = 0,
        dy = 0;
      for (let j = 0; j < 64; j++) {
        if (wet === 64) a[j] -= 16;
        else if (wet) a[j] = shoreValue(a[j]);
        dx += ((j % 8) - 3.5) * a[j];
        dy += ((j >> 3) - 3.5) * a[j];
      }
      let mask = (dx < 0 ? 7 : 0) | (dy < 0 ? 56 : 0);
      for (let j = 0; j < 64; j++)
        if ((j ^ mask) < j) {
          let v = a[j];
          a[j] = a[j ^ mask];
          a[j ^ mask] = v;
        }
      a.flip = (dx < 0 ? 2048 : 0) | (dy < 0 ? 4096 : 0);
      tiles.push(a);
      (wet === 64 ? water : wet ? bank : land).push(a);
    }
    let offset = n * 32768;
    const data = [];
    encode(bank, Math.min(178, bank.length), 3, data);
    encode(water, 56, 2, data);
    encode(land, 576 - data.length, 0, data);
    for (const tile of data)
      for (let i = 0; i < 64; i += 2)
        out[offset++] = tile[i] * 16 + tile[i + 1];
    offset = n * 32768 + 18432;
    for (let t of tiles) {
      out.writeUInt16BE(t.flip + t.id + 576 * (n % 2), offset);
      offset += 2;
    }
    for (let p of project) {
      if (p) {
        out.writeUInt16BE(Math.round(p.x / 1.5), offset);
        out.writeUInt16BE(Math.round((p.y * 352) / 512), offset + 2);
        out.set([p.size, ...p.masks], offset + 4);
      }
      offset += 8;
    }
  }

  let sprites = [];
  // Bright fur on lit edges, cool shadow at the waterline.
  for (let size = 0; size < 16; size++)
    for (let act = 0; act < 3; act++)
      for (let d = 0; d < 8; d++) {
        const f = fox(size, act, d);
        for (let t = 0; t < 15; t++)
          for (let k = 0; k < 64; k += 2) {
            const col = (j) => {
              let x = (t % 3) * 8 + (j % 8),
                y = ((t / 3) | 0) * 8 + (j >> 3),
                i = y * 24 + x;
              if (f[i] === 2)
                return f[i - 24] !== 2
                  ? 4
                  : f[i + 24] !== 2
                    ? 5
                    : x < 9
                      ? 11
                      : x > 16
                        ? 12
                        : 2;
              if (f[i] === 3 && f[i + 24] !== 3) return 13;
              if (f[i] === 1 && f[i + 24] === 0) return 14;
              return f[i];
            };
            sprites.push(col(k) * 16 + col(k + 1));
          }
      }

  const read = (name) => readFile(new URL(name, import.meta.url), "utf8");
  return foxProject(options, {
    sources: {
      "main.c": await read("genesis.c"),
      "assets.s": await read("genesis.s"),
    },
    files: {
      "world.bin": out,
      "actors.bin": Buffer.from([...sprites, ...heights]),
    },
    language: "c",
    ext: "bin",
    views: 64,
    controls:
      "D-pad walk, A/C rotate, B jump, Start restart. RetroPad y/b/a correspond to A/B/C. Collect seven gems.",
  }, 24);
}

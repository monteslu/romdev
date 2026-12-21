import { soundtrack } from "./snes-music.js";
import { fitShore, landscape, shoreIndex } from "./shore.js";
import { readFileSync } from "node:fs";
const sourceFile = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
import { view, fox, heights, points, cell } from "./world.js";
import { art } from "./art.js";
// Each shoreline palette centers nine grass shades on the local lighting.
const centers = [3, 5, 7, 9, 11, 13];
const shade = (center, slot) => Math.max(1, Math.min(15, center + slot - 5));
function bake() {
  const banks = [],
    patterns = Buffer.alloc(32768);
  const flips = new Uint16Array(60 * 4096);
  const palette = new Uint8Array(flips.length);
  const groups = [[], [], []];
  const pix = new Uint8Array(60 * 4096 * 64);
  for (let n = 0; n < 60; n++) {
    const { light, project } = view(n, 60, true, null, null, 1.44);
    const pixels = landscape(light, 512);
    const bank = Buffer.alloc(20480);
    banks.push(bank);
    project.forEach((p, i) => {
      if (!p) return;
      let off = 8192 + 8 * i;
      bank.writeUInt16LE(Math.round((p.x * 2) / 3), off);
      bank.writeUInt16LE(p.y, off + 2);
      bank.set([...p.masks, p.size | (p.hidden ? 128 : 0)], off + 4);
    });
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++) {
        const id = n * 4096 + ((y & 32) << 6) + ((x & 32) << 5) + (y % 32) * 32 + (x % 32);
        let water = 0;
        for (let k = 0; k < 64; k++) {
          const v = pixels[(8 * y + (k >> 3)) * 512 + 8 * x + (k % 8)];
          water += v >= 32 ? 0.5 : v > 16 ? 1 : 0;
          pix[id * 64 + k] = v;
        }
        const g = water === 0 ? 0 : water === 64 ? 1 : 2;
        palette[id] = g;
        if (g === 2) {
          // Normalize the land independently of the shape of the river.
          // Otherwise a sunny bank can inherit the shadow of another bend.
          let light = 0, count = 0;
          for (let j = id * 64; j < id * 64 + 64; j++) {
            if (pix[j] <= 15) {
              light += pix[j];
              count++;
            }
          }
          const mean = count ? light / count : 7;
          const band = Math.max(0, Math.min(5, Math.round((mean - 3) / 2)));
          palette[id] = 2 + band;
          for (let j = id * 64; j < id * 64 + 64; j++) {
            const v = pix[j];
            pix[j] = v >= 32 ? 9 + (v - 32) * 2
              : v > 16 ? 28 + Math.max(0, Math.min(3, Math.round((v - 20) / 2)))
              : Math.max(1, Math.min(9, 5 + centers[band] - v));
          }
        }
        // Canonicalize both axes. SNES flip bits restore orientation without sacrificing tile diversity.
        let dx = 0,
          dy = 0;
        for (let j = 0; j < 64; j++) {
          const v = pix[id * 64 + j];
          dx += ((j % 8) - 3.5) * v;
          dy += ((j >> 3) - 3.5) * v;
        }
        const mask = (dx < 0 ? 7 : 0) | (dy < 0 ? 56 : 0);
        flips[id] = (dx < 0 ? 16384 : 0) | (dy < 0 ? 32768 : 0);
        if (mask)
          for (let j = 0; j < 64; j++) {
            const k = j ^ mask;
            if (k < j) {
              const v = pix[id * 64 + j];
              pix[id * 64 + j] = pix[id * 64 + k];
              pix[id * 64 + k] = v;
            }
          }
        groups[g].push(id);
      }
  }
  let tile = 0;
  function split(ids, slots, pal) {
    let best = 0,
      dim = -1,
      mid = 0;
    if (slots > 1) {
      for (let k = 0; k < 64; k++) {
        let s = 0,
          t = 0;
        for (const id of ids) {
          const v = pix[id * 64 + k];
          s += v;
          t += v * v;
        }
        const q = t * ids.length - s * s;
        if (q > best) {
          best = q;
          dim = k;
          mid = s / ids.length;
        }
      }
    }
    if (dim >= 0) {
      const a = [],
        b = [];
      for (const id of ids) (pix[id * 64 + dim] < mid ? a : b).push(id);
      const cut = Math.max(
        1,
        Math.min(
          slots - 1,
          Math.round((slots * Math.sqrt(a.length)) / (Math.sqrt(a.length) + Math.sqrt(b.length))),
        ),
      );
      split(a, cut, pal);
      split(b, slots - cut, pal);
      return;
    }
    // Evaluate the whole 8x8 pattern. Neighboring edges matter more than the center.
    const shape = new Float32Array(64);
    for (let k = 0; k < 64; k++) {
      let s = 0;
      for (const id of ids) s += pix[id * 64 + k];
      shape[k] = s / ids.length;
    }
    templates[pal].push(shape);
  }
  const templates = [[], [], []];
  groups.slice(0,2).forEach((ids, i) => split(ids, [525, 65][i], i));
  function putTile(dst, off, src, pal) {
    for (let k = 0; k < 64; k++) {
      const v =
        pal === 1
          ? Math.round(src[k]) - 16
          : pal === 2 ? shoreIndex(src[k]) : Math.round(src[k]);
      for (let p = 0; p < 4; p++)
        dst[off + 2 * (k >> 3) + (p >> 1) * 16 + (p % 2)] |= ((v >> p) & 1) << (7 - (k % 8));
    }
  }
  // Try nearby centroids first and stop once the total error is worse.
  const worst = banks.map(() => []);
  for (let g = 0; g < 2; g++) {
    const code = templates[g]
      .map((v, i) => ({ v, id: tile + i, mean: v.reduce((a, b) => a + b) / 64 }))
      .sort((a, b) => a.mean - b.mean);
    tile += code.length;
    for (const t of code) putTile(patterns, 32 * t.id, t.v, g);
    for (const id of groups[g]) {
      const src = pix.subarray(id * 64, id * 64 + 64);
      let mean = 0;
      for (let j = 0; j < 64; j++) mean += src[j];
      mean /= 64;
      let best = Infinity,
        pick = 0;
      let l = 0,
        r = code.length;
      while (l < r) {
        const m = (l + r) >> 1;
        if (code[m].mean < mean) l = m + 1;
        else r = m;
      }
      l--;
      while (l >= 0 || r < code.length) {
        const t =
          r >= code.length || (l >= 0 && mean - code[l].mean < code[r].mean - mean) ? code[l--] : code[r++];
        if (64 * (t.mean - mean) ** 2 >= best) break;
        let score = 0;
        for (let j = 0; j < 64 && score < best; j++) {
          const d = t.v[j] - src[j];
          score += d * d * (j % 8 === 0 || j % 8 === 7 || j < 8 || j >= 56 ? 2 : 1);
        }
        if (score < best) {
          pick = t.id;
          best = score;
        }
      }
      const addr = 2 * (id % 4096);
      const attr = 1024 * palette[id] + flips[id];
      banks[id >> 12].writeUInt16LE(pick + attr, addr);
      if (best > 0) worst[id >> 12].push({ id, attr, addr, g, score: best });
    }
  }
  const shore=fitShore(groups[2].map(id=>pix.subarray(id*64,id*64+64)),306);
  shore.code.forEach((t,i)=>putTile(patterns,32*(tile+i),t,2));
  groups[2].forEach((id,i)=>{
    const addr=2*(id%4096),attr=1024*palette[id]+flips[id];
    banks[id>>12].writeUInt16LE(tile+shore.ids[i]+attr,addr);
    worst[id>>12].push({id,attr,addr,g:2,score:shore.errors[i]*0.35});
  });
  // Each view replaces its worst matches with exact tiles during the map flip.
  for (let i = 0; i < 60; i++) {
    worst[i].sort((a, b) => b.score - a.score);
    const exact = new Map();
    for (const { id, addr, attr, g } of worst[i]) {
      const src = pix.subarray(id * 64, id * 64 + 64);
      const key = String.fromCharCode(g, ...src);
      if (!exact.has(key)) {
        if (exact.size >= 128) continue;
        putTile(banks[i], 16384 + 32 * exact.size, src, g);
        exact.set(key, 896 + exact.size);
      }
      banks[i].writeUInt16LE(exact.get(key) + attr, addr);
    }
  }

  return { banks, patterns };
}
export function makeProject({ foxHollow = false } = {}) {
  const { banks, patterns } = bake();
  const map = Array.from({ length: 60 }, (_, i) => {
    const b = Buffer.alloc(32768);
    b.set(banks[i]);
    return b;
  });
  function put(dst, offset, x, y, p) {
    for (let i = 0; i < 4; i++) dst[offset + 16 * (i >> 1) + 2 * y + (i % 2)] |= ((p >> i) & 1) << (7 - x);
  }
  for (let f = 0; f < 240; f++) {
    const a = fox(Math.floor(f / 15), Math.floor(f / 5) % 3, f % 5);
    for (let j = 0; j < 960; j++) {
      let x = j % 24,
        y = Math.floor(j / 24),
        p = a[j];
      if (p === 2) p = y < 10 ? 4 : y > 25 ? 5 : 2;
      put(map[f >> 2], 20480 + 512 * (f % 4) + 32 * (3 * (y >> 3) + (x >> 3)), x % 8, y % 8, p);
    }
  }
  const icons = Buffer.alloc(1024),
    nes = Buffer.alloc(65536);
  art(nes);
  for (let t = 1; t < 28; t++)
    for (let i = 0; i < 64; i++) {
      const k = t * 16 + (i >> 3),
        s = 7 - (i % 8);
      const v = ((nes[k] >> s) & 1) + 2 * ((nes[k + 8] >> s) & 1);
      put(icons, 32 * t, i % 8, i >> 3, v ? v + (t == 1 ? 5 : t == 2 ? 0 : 8) : 0);
    }
  const rgb = (r, g, b) => Math.round(r / 8) + 32 * Math.round(g / 8) + 1024 * Math.round(b / 8);
  const pal = [];
  for (let colors of [
    [
      [6, 30, 45],
      [13, 87, 62],
      [46, 140, 65],
      [132, 195, 66],
      [240, 237, 135],
    ],
    [
      [10, 69, 135],
      [22, 148, 207],
      [138, 226, 240],
    ],
  ]) {
    pal.push(0);
    for (let j = 0; j < 15; j++) {
      const u = (j * (colors.length - 1)) / 14,
        i = Math.min(colors.length - 2, Math.floor(u));
      pal.push(rgb(...colors[i].map((v, k) => v + (colors[i + 1][k] - v) * (u - i))));
    }
  }
  for (const center of centers) {
    pal.push(
      0,
      ...Array.from({ length: 9 }, (_, i) => pal[shade(center, i + 1)]),
      rgb(40, 133, 100), rgb(32, 144, 164),
      ...Array.from({ length: 4 }, (_, i) => pal[20 + i * 2]),
    );
  }
  pal.push(
    0,
    ...[
      "171323",
      "ee4810",
      "fff8e5",
      "ff7620",
      "c83210",
      "782611",
      "ffa000",
      "fff274",
      "299ad9",
      "9ae9ff",
      "ffffff",
    ].map((s) => rgb(...s.match(/../g).map((t) => Math.min(248, parseInt(t, 16))))),
  );
  if (foxHollow) {
    // Two flapping wing poses, plus a white-eyed gate guardian.
    for (const [pose, rows] of [
      ["10000001","11000011","11122111","04233240","00244200","00111100","01000010","00000000"],
      ["00000000","00000000","00022000","04233240","11244211","11111111","11000011","10000001"],
      ["40000004","44044044","44444444","13311331","14144141","01133110","04111140","14000041"],
    ].entries()) {
      rows.forEach((row,y)=>[...row].forEach((pixel,x)=>put(icons,32*(28+pose),x,y,+pixel)));
    }
  }
  let text = "";
  function row(label, arr, type = "dw") {
    text += label + ": " + type + " " + Array.from(arr, (x) => x & 65535).join(",") + "\n";
  }
  row("colors", pal);
  if (foxHollow) {
    // Same low byte for each DMA source. The first palette also carries
    // 12 sprite colours, so pad it out to the next 256-byte interval.
    row("palettePad", Array(256 - pal.length).fill(0));
    const tint = (name, transform) => row(name, pal.slice(0,128).map((word, i) => {
      if (!(i % 16)) return 0;
      const [r,g,b] = transform(word & 31, (word >> 5) & 31, word >> 10);
      const channel = (x) => Math.round(Math.min(31, x));
      return channel(r) + channel(g) * 32 + channel(b) * 1024;
    }));
    tint("autumn", (r,g,b) => [g * 0.96 + r * 0.28, g * 0.64 + b * 0.14, b * 0.9]);
    tint("winter", (r,g,b) => [g * 0.7 + r * 0.3, g + 2, g * 0.85 + b * 0.46 + 3]);
  }
  row("gems", points.slice(1).map(cell));
  row("bits", [1, 2, 4, 8, 16, 32, 64]);
  row("walk", heights, "db");
  row("dirs", [0, 2, 6, 0, 0, 1, 7, 0, 4, 3, 5, 4, 0, 2, 6, 0]);
  row("motion", [32, 33, 1, -31, -32, -33, -1, 31]);
  row(
    "angles",
    map.map((_, i) => Math.round((i * 8) / 60) % 8),
  );
  row(
    "jump",
    Array.from({ length: 33 }, (_, i) => Math.round((i * (32 - i)) / 8)),
  );
  row(
    "frames",
    Array.from({ length: 16 }, (_, i) => 15 * i),
  );
  row("face", [0, 1, 2, 3, 4, 3, 2, 1]);
  row("maskBit", [1, 2, 4, 8, 16, 32, 64, 128, 256, 512]);
  row(
    "waves",
    Array.from({ length: 8 }, (_, i) => 3 * i + 20),
  );
  text += 'icons: incbin "icons.bin"\n';

  const files = { "icons.bin": icons, "land.bin": patterns };
  for (let i = 0; i < 60; i++) {
    const name = "view" + i + ".bin";
    files[name] = map[i];
    text += "org $" + (129 + i).toString(16) + '8000\nincbin "' + name + '"\n';
  }
  text += 'org $bd8000\nincbin "land.bin"\norg $bfffff\ndb $ff\n';
  return {
    files,
    asm: sourceFile("snes.asm").replace(/; @hollow\n([\s\S]*?); @end\n/g, (_, code) => foxHollow ? code : "") + soundtrack() + text,
    ext: "sfc",
    views: 60,
    controls: "D-pad moves, A jumps, B or R turns, L reverses, Start resets.",
  };
}

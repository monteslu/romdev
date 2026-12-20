import { readFileSync } from "node:fs";
const sourceFile = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
import { render, heights, points, cell } from "./orchard.js";
import { art } from "./art.js";
import { covered } from "./coverage.js";
const actorCovered = (depth, x, y, limit) => covered(depth, 1536, x * 2, y * 2, limit, 6);
export function makeProject({ foxHollow = false } = {}) {
  const banks = Buffer.alloc(63 * 16384),
    chr = Buffer.alloc(524288),
    tiles = new Map();
  const coverage = new Uint8Array(768 * 512);
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let n = 0; n < 63; n++) {
    const b = banks.subarray(16384 * n),
      light = render(n < 60 ? n : (n - 60) * 20, b, true, coverage, null, n >= 60, actorCovered);

    for (let j = 0; j < 6144; j++) {
      const start = (j % 96) * 8 + Math.floor(j / 96) * 6144;
      let w = 0,
        sum = 0,
        hi = 0;
      for (let k = 0; k < 64; k++) {
        const l = light[start + (k >> 3) * 768 + (k % 8)];
        w += coverage[start + (k >> 3) * 768 + (k % 8)];
        sum += l;
        hi = Math.max(hi, l);
      }
      const pal = w === 256 ? 2 : w ? 3 : sum > 173 && hi > 3.12 ? 1 : 0;
      const raw = Buffer.alloc(64);
      for (let k = 0; k < 64; k++) {
        const x = k % 8,
          y = k >> 3,
          l = light[start + y * 768 + x],
          t = (bayer[(y % 4) * 4 + (x % 4)] + 0.5) / 16;
        if(pal===3){
          // Palette 3 has three opaque inks. Use the center ink for
          // partial coverage and keep these shapes out of the grass atlas.
          const i=start+y*768+x;
          const area = 4 * coverage[i] +
            coverage[i % 768 ? i - 1 : i] +
            coverage[i % 768 !== 767 ? i + 1 : i] +
            (coverage[i - 768] ?? coverage[i]) +
            (coverage[i + 768] ?? coverage[i]);
          if (area >= 26) raw[k] = 3;
          else if (area >= 7) raw[k] = 2;
          else raw[k] = t > Math.min(1, Math.max(0.1, l / 3)) ? 0 : 1;
          continue;
        }
        const val =
          pal === 2
            ? 2 + (-l - 1.3) * 0.93
              : pal === 0
                ? l < 2
                  ? 1 + l * 0.5
                  : l
                : l < 2
                  ? l * 0.5
                  : l < 3
                    ? l - 1
                    : 2 + (l - 3) * 0.52;
        raw[k] = Math.max(1, Math.min(3, Math.floor(val + t)));
      }
      const key = (pal === 3 ? "bank:" : "") + raw.toString("base64");
      if (!tiles.has(key)) tiles.set(key, { raw, loc: [], shore: pal === 3 });
      tiles.get(key).loc.push(n * 16384 + j);
      b[6144 + j] = pal << 6;
    }
  }
  function tile(id, raw) {
    for (let k = 0; k < 64; k++)
      for (let p = 0; p < 2; p++) chr[id * 16 + 8 * p + (k >> 3)] |= ((raw[k] >> p) & 1) << (7 - (k % 8));
  }
  // Include regional means in the split criteria. This keeps nearby gradients
  // together even if their Bayer dots fall on opposite sides of a threshold.
  for (const t of tiles.values()) {
    const features = new Float32Array(85);
    features.set(t.raw);
    for (let j = 0; j < 64; j++) {
      const u = j % 8,
        v = j >> 3;
      features[64 + 4 * (v >> 1) + (u >> 1)] += t.raw[j] * 0.39;
      features[80 + 2 * (v >> 2) + (u >> 2)] += t.raw[j] * 0.125;
      features[84] += t.raw[j] * 0.04;
    }
    t.features = features;
  }
  let id = 64;
  function split(items, cap) {
    if (cap === 1 || items.length === 1) {
      // Represent a cluster by the weighted mean of its pixels.
      const mean = new Float32Array(64);
      let total = 0;
      for (const t of items) {
        const w = t.loc.length;
        total += w;
        for (let j = 0; j < 64; j++) mean[j] += w * t.raw[j];
      }
      tile(
        id,
        Uint8Array.from(mean, (v) => Math.round(v / total)),
      );
      for (const it of items)
        for (const at of it.loc) {
          banks[at] = id & 255;
          banks[at + 6144] |= id >> 8;
        }
      id++;
      return;
    }
    let idx = 0,
      varmax = -1,
      mid;
    for (let k = 0; k < 85; k++) {
      let sum = 0,
        sq = 0;
      for (const t of items) {
        const a = t.features[k];
        sum += a;
        sq += a * a;
      }
      const v = sq * items.length - sum * sum;
      if (v > varmax) {
        varmax = v;
        idx = k;
        mid = sum / items.length;
      }
    }
    const a = [],
      b = [];
    for (const t of items) (t.features[idx] < mid ? a : b).push(t);
    const left = Math.max(
      1,
      cap - b.length,
      Math.min(a.length, cap - 1, Math.round((cap * a.length) / items.length)),
    );
    split(a, left);
    split(b, cap - left);
  }

  const all = [...tiles.values()].sort((a, b) => b.loc.length - a.loc.length);
  const shore=all.filter(t=>t.shore),other=all.filter(t=>!t.shore);
  split(shore,Math.min(shore.length,3000));
  for (const t of other.splice(0, 2400)) split([t], 1);
  split(other, 16384 - id);

  art(chr, true);
  if (foxHollow) {
    const icons = [
      "01211210/12222221/12322321/11222211/01222210/00122100/00011000/00000000",
      "01111000/12222100/12332100/12222100/01112100/00001210/00000121/00000111",
      "10000000/21000011/22101122/22212233/12222313/01222222/00112221/00010100",
      "00000000/00000011/00001122/00112233/01222313/12222222/12212221/10100100",
      "00000001/10010012/21221122/22222233/12222313/01222333/00112222/00012111",
      "00001111/00112233/01223322/12231111/12310000/12310003/12310002/12310000",
      "12310000/12310000/12310020/12310003/12310000/12310000/12311111/12222222",
      "00011000/00011000/01133110/12333321/01233210/01222210/01211210/01000010",
    ];
    icons.forEach((rows, i) => tile(28+i, rows.replaceAll("/", "")));
    // 5x7 lettering with a one-pixel dark shadow.
    const glyphs = [
      "0e11131519110e","040c040404040e","0e11010204081f","1e01010e01011e","02060a121f0202",
      "1f10101e01011e","0e10101e11110e","1f010204080808","0e11110e11110e","0e11110f01010e",
      "1111111515150a","0e11111111110e","11191513111111","1e11111e141211","11110a04040404",
      "1f10101e10101f","1f040404040404","111111110a0a04",
    ]; // 0-9 WONRYETV
    glyphs.forEach((glyph,i) => {
      const raw = new Uint8Array(64);
      for (let y=0; y<7; y++) for (let x=0; x<5; x++) {
        if (!(parseInt(glyph.slice(2*y,2*y+2),16) & (16>>x))) continue;
        const p=y*8+x+1;
        for (const d of [-1,1,8]) if (!raw[p+d]) raw[p+d]=1;
        raw[p]=3;
      }
      tile(36+i, raw);
    });
  }
  let mem = "",
    seg = "",
    source = "";
  function section(id, start, size, file, offset) {
    mem += id + ":start=" + start + ",size=" + size + ",file=%O,fill=yes;\n";
    if (file !== false) {
      seg += id + ":load=" + id + ",type=ro;\n";
      source += '.segment "' + id + '"\n';
      if (file) source += '.incbin "' + file + '", ' + offset + ", " + size + "\n";
    }
  }
  section("HEADER", 0, 16);
  source += ".byte $4e,$45,$53,$1a,64,64,$50,0,0,0,0,0,0,0,0,0\n";
  for (let i = 0; i < 63; i++) section("V" + i, 32768, 16384, "maps.bin", i * 16384);

  section("AUX", 49152, 8192);
  section("FIXED", 57344, 8186);
  section("VECTORS", 65530, 6);
  for (let i = 0; i < 16; i++) section("C" + i, 0, 32768, "tiles.chr", 32768 * i);
  let at = 0xb000;
  const addr = Array.from(heights, (h) => (h === 255 ? 0 : (at += 6) - 6));
  source += '\n.segment "FIXED"\n';
  for (const [name, vals] of Object.entries({
    heights,
    lowTable: addr.map((a) => a & 255),
    highTable: addr.map((a) => a >> 8),
    directions: Array.from({ length: 63 }, (_, i) => 4 * Math.round(((i < 60 ? i : (i - 60) * 20) * 8) / 60)),
  })) {
    source += name + ":\n";
    for (let i = 0; i < vals.length; i += 32) source += ".byte " + vals.slice(i, i + 32).join(",") + "\n";
  }
  source +=
    '\n.segment "FIXED"\nspawn=' +
    cell(points[0]) +
    "\nspotlo: .byte " +
    points.slice(1).map((t) => cell(t) & 255) +
    "\nspothi: .byte " +
    points.slice(1).map((t) => cell(t) >> 8) +
    "\n";
  for (const f of ["main.s", "scroll.s", "actors.s"]) source += sourceFile("nes-" + f) + "\n";
  if (foxHollow) {
    // Insert at stable assembly labels so Ridge stays byte-for-byte unchanged.
    const hook = (pattern, value) => {
      if (!source.includes(pattern)) throw Error("Missing Fox Hollow hook " + pattern);
      source = source.replace(pattern, value);
    };
    hook("start:\n", "start:\n jsr newGame\nnewWorld:\n");
    hook("refresh:\n", " jsr worldInit\nrefresh:\n");
    hook("jsr fanfare", "jsr song");
    hook(": lda tmp\n and #$20", ": lda ending\n beq :+\n jmp frame\n: lda tmp\n and #$20");
    hook("motion:\n", "motion:\n jsr hollowTick\n");
    hook("jsr collect", "jsr pickup");
    hook("gems:\n", "gems:\n jmp hollowDraw\n");
    // The water ripple and dry-ground shadow are mutually exclusive.
    source = source.replace(/\$2e([c-f]),x/g, (_, digit) =>
      "$2e" + (parseInt(digit, 16) - 12) + ",x");
    source += sourceFile("nes-fox.s");
  }
  return {
    files: { "maps.bin": banks, "tiles.chr": chr },
    asm: source,
    cfg: "MEMORY {\n" + mem + "}\nSEGMENTS {\n" + seg + "}\n",
    ext: "nes",
    views: 60,
    aerialViews: 3,
    patterns: id - 64,
    controls: foxHollow
      ? "D-pad walks, A jumps and stomps, B rotates, Left+B reverses, Select toggles aerial mode, Start restarts. Find gold keys and return to the blue arch. Defeat the crowned bat in three jumps."
      : "D-pad moves, A jumps, B turns, Left+B reverses, Select toggles aerial mode, Start resets.",
  };
}

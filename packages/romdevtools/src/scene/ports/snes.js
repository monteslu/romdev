import { readFile } from "node:fs/promises";
import { renderer } from "../turntable-render.js";

// Reserve 832 tiles for each elevation and stream up to 112 replacements
// per VBlank with the 32x28 map. Prioritize tiles by reconstruction error.
export async function makeProject() {
  const { render } = renderer(null, 120);
  const banks = Array.from({ length: 105 }, () => Buffer.alloc(32768));
  function encode(src, dst, offset) {
    for (let i = 0; i < 64; i++)
      for (let q = 0; q < 4; q++)
        dst[offset + 16 * (q >> 1) + 2 * (i >> 3) + (q & 1)] |= ((src[i] >> q) & 1) << (7 - (i % 8));
  }
  for (const [level, elev] of [2, 3, 4, 0, 1].entries()) {
    const counts = new Map(),
      all = [];
    for (let f = 0; f < 120; f++) {
      const src = render(f, elev),
        tiles = [];
      for (let j = 0; j < 896; j++) {
        const raw = Buffer.alloc(64);
        for (let i = 0; i < 64; i++) {
          const x = (j % 32) * 8 + (i % 8),
            y = (j >> 5) * 8 + (i >> 3) + 8;
          const l = src[256 * y + x];
          raw[i] = Math.min(
            15,
            Math.round(
              (l * 15) / 7 +
                ((((x * 374761393 + y * 668265263) ^ ((x + y * 256) * 1597334677)) >>> 0) / 4294967296) *
                  0.45 -
                0.225,
            ),
          );
        }
        const key = raw.toString("latin1");
        if (!counts.has(key)) counts.set(key, { raw, n: 0 });
        const t = counts.get(key);
        tiles.push(t);
        t.n++;
      }
      all.push(tiles);
    }
    const sorted = [...counts.values()].sort((a, b) => b.n - a.n);
    const common = sorted.slice(0, 832);
    common.forEach((tile, index) => {
      tile.idx = index;
      tile.err = 0;
      encode(tile.raw, banks[100 + level], index * 32);
    });
    for (const item of sorted.slice(832)) {
      const a = item.raw;
      let best = 1e9,
        pick = 0;
      for (const { raw: b, idx } of common) {
        let score = 0;
        for (let k = 0; k < 64 && score < best; k++) score += (a[k] - b[k]) ** 2;
        if (score < best) {
          pick = idx;
          best = score;
        }
      }
      item.idx = pick;
      item.err = best;
    }
    for (let i = 0; i < 120; i++) {
      const dst = banks[level * 20 + Math.floor(i / 6)],
        at = (i % 6) * 5376;
      const row = all[i],
        special = [...new Set(row)].sort((a, b) => b.err - a.err).slice(0, 112);
      const dynamic = new Map();
      special.forEach((t, j) => {
        dynamic.set(t, 832 + j);
        encode(t.raw, dst, at + 1792 + 32 * j);
      });
      row.forEach((t, j) => {
        dst.writeUInt16LE(dynamic.get(t) ?? t.idx, at + 2 * j);
      });
    }
  }

  let source = await readFile(new URL("./snes.asm", import.meta.url), "utf8");
  const row = (name, num, fn) =>
    name + ": db " + Array.from({ length: num }, (_, i) => fn(i)).join(",") + "\n";
  source +=
    row("bank", 120, (i) => Math.floor(i / 6)) +
    row("base", 5, (i) => 129 + i * 20) +
    row("lo", 120, (i) => (5376 * (i % 6)) & 255) +
    row("hi", 120, (i) => 128 + ((5376 * (i % 6)) >> 8));
  const ramps = [];
  for (const [r, g, b] of [
    [0.26, 0.72, 1],
    [1, 0.42, 0.12],
    [0.8, 0.27, 1],
    [0.85, 0.94, 1],
  ])
    for (let i = 0; i < 16; i++) {
      const val = (c) => Math.min(31, Math.round(31 * ((i / 15) * c + (1 - c) * (i / 15) ** 4)));
      ramps.push(val(r) + 32 * val(g) + 1024 * val(b));
    }
  source += "ramps: dw " + ramps.join(",") + "\n";
  const files = {};
  for (let i = 0; i < 105; i++) {
    const file = "bank" + i + ".bin";
    source += "org $" + (129 + i).toString(16) + '8000\nincbin "' + file + '"\n';
    files[file] = banks[i];
  }
  source += "org $ffffff\ndb $ff\n";

  return {
    files,
    asm: source,
    ext: "sfc",
    views: 120,
    tilts: 5,
    controls: "Left/right spin, up/down tilt, A pauses, B changes glaze, Start resets.",
  };
}

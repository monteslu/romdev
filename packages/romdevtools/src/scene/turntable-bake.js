import { renderer, tilts } from "./turntable-render.js";
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const ramps = [
  [0, 1, 2, 3],
  [0, 2, 3, 4],
  [0, 3, 4, 5],
  [0, 4, 5, 7],
];
// All frames share one low-byte nametable. Each low ID addresses a family
// of 64 patterns selected solely by the MMC5 extended attribute byte.
export function bakeTurntable(mesh, views) {
  const { render, triangles } = renderer(mesh, views);
  const maps = Buffer.alloc(views * tilts.length * 1024),
    chr = Buffer.alloc(262144),
    nt = Buffer.alloc(1024);
  const positions = Array.from({ length: 960 }, () => new Map());
  const tile = Buffer.alloc(16);
  for (let t = 0; t < tilts.length; t++)
    for (let f = 0; f < views; f++) {
      const l = render(f, t);
      for (let j = 0; j < 960; j++) {
        const start = (j >> 5) * 2048 + 8 * (j % 32);
        let peak = 0;
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) peak = Math.max(peak, l[start + y * 256 + x]);
        if (!peak) continue;
        const pal = peak > 5.1 ? 3 : peak > 4.15 ? 2 : peak > 3.15 ? 1 : 0;
        const r = ramps[pal];
        tile.fill(0);
        for (let y = 0; y < 8; y++)
          for (let x = 0; x < 8; x++) {
            const v = l[start + y * 256 + x],
              i = v < r[1] ? 0 : v < r[2] ? 1 : 2;
            const q = i + Number((v - r[i]) / (r[i + 1] - r[i]) > (bayer[4 * (y & 3) + (x & 3)] + 0.5) / 16);
            tile[y] |= (q & 1) << (7 - x);
            tile[y + 8] |= (q >> 1) << (7 - x);
          }
        const at = (t * views + f) * 1024 + j,
          key = tile.toString("latin1");
        const pos = positions[j];
        if (!pos.has(key)) pos.set(key, []);
        pos.get(key).push(at);
        maps[at] = pal << 6;
      }
    }
  const groups = Array.from({ length: 256 }, () => new Map());
  const order = positions.map((pos, j) => ({ pos, j })).sort((a, b) => b.pos.size - a.pos.size);
  for (const { pos, j } of order) {
    if (!pos.size) break;
    let id = 0;
    for (let i = 1; i < 256; i++) if (groups[i].size < groups[id].size) id = i;
    nt[j] = id;
    const group = groups[id];
    for (const [key, loc] of pos) {
      if (!group.has(key)) group.set(key, []);
      group.get(key).push(...loc);
    }
  }
  let patterns = 0;
  for (const [low, group] of groups.entries()) {
    const codes = [new Uint8Array(64)];
    const items = Array.from(group, ([key, loc]) => {
      const raw = Buffer.from(key, "latin1");
      const values = Uint8Array.from(
        { length: 64 },
        (_, k) => ((raw[k >> 3] >> (7 - (k % 8))) & 1) + 2 * ((raw[8 + (k >> 3)] >> (7 - (k % 8))) & 1),
      );
      return { raw, values, loc };
    });
    function encode(list, n) {
      if (!list.length) return;
      if (n === 1 || list.length === 1) {
        codes.push(centroid(list));
        return;
      }
      let best = -1,
        idx = 0,
        mid = 0;
      for (let k = 0; k < 64; k++) {
        let a = 0,
          b = 0;
        for (const it of list) {
          const v = it.values[k];
          a += v;
          b += v * v;
        }
        const score = list.length * b - a * a;
        if (score > best) {
          idx = k;
          best = score;
          mid = a / list.length;
        }
      }
      const left = [],
        right = [];
      for (const it of list) (it.values[idx] < mid ? left : right).push(it);
      const m = Math.max(
        1,
        n - right.length,
        Math.min(left.length, n - 1, Math.round((n * left.length) / list.length)),
      );
      encode(left, m);
      encode(right, n - m);
    }
    function centroid(cluster) {
      const sums = new Float64Array(64);
      let total = 0;
      for (const it of cluster) {
        const weight = Math.sqrt(it.loc.length);
        total += weight;
        for (let i = 0; i < 64; i++) sums[i] += it.values[i] * weight;
      }
      return Uint8Array.from(sums, (s) => Math.round(s / total));
    }
    encode(items, Math.min(63, items.length));
    // Reassign against the actual quantized CHR patterns. Keep bank 0
    // empty, so isolated subpixel silhouettes can resolve to background.
    for (let round = 0; round < 3; round++) {
      const clusters = codes.map(() => []);
      for (const it of items) {
        let error = Infinity,
          choice = 0;
        for (let k = 0; k < codes.length; k++) {
          let score = 0;
          const code = codes[k];
          for (let j = 0; j < 64 && score < error; j++) {
            const d = it.values[j] - code[j];
            score += d * d;
          }
          if (score < error) {
            error = score;
            choice = k;
          }
        }
        clusters[choice].push(it);
        if (round === 2) for (const at of it.loc) maps[at] |= choice;
      }
      if (round !== 2)
        for (let k = 1; k < codes.length; k++) if (clusters[k].length) codes[k] = centroid(clusters[k]);
    }
    for (let k = 1; k < codes.length; k++) {
      const at = 16 * (k * 256 + low);
      for (let j = 0; j < 64; j++) {
        const value = codes[k][j];
        chr[at + (j >> 3)] |= (value & 1) << (7 - (j % 8));
        chr[at + 8 + (j >> 3)] |= (value >> 1) << (7 - (j % 8));
      }
      patterns++;
    }
  }
  return { maps, chr, nt, patterns, triangles };
}

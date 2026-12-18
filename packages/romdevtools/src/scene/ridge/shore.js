import { quantize } from "./ridge-tiles.js";
// Filter signed lighting before fitting 4bpp tiles. Keep coverage and light
// separate so a half-covered riverbank can never turn into a yellow highlight.
export function landscape(light, height) {
  const stride = 768;
  const filtered = new Float32Array(512 * 512 * 3);
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const cx = (x + 0.5) * 1.5 - 0.5;
      const p = (y * 512 + x) * 3;
      for (let i = Math.floor(cx) - 2; i <= cx + 3; i++) {
        const w = Math.max(0, 2.75 - Math.abs(i - cx));
        const v = light[y * stride + Math.max(0, Math.min(767, i))];
        filtered[p] += w * (v < 0);
        filtered[p + 1] += w * Math.max(0, v);
        filtered[p + 2] += w * Math.max(0, -v);
      }
    }
  }
  const pixels = new Uint8Array(512 * height);
  for (let y = 0; y < height; y++) {
    const cy = ((y + 0.5) * 512) / height - 0.5;
    for (let x = 0; x < 512; x++) {
      let wet = 0,
        grass = 0,
        river = 0,
        total = 0;
      for (let i = Math.floor(cy) - 2; i <= cy + 3; i++) {
        const w = Math.max(0, 2.75 - Math.abs(i - cy));
        const p = (Math.max(0, Math.min(511, i)) * 512 + x) * 3;
        wet += w * filtered[p];
        grass += w * filtered[p + 1];
        river += w * filtered[p + 2];
        // Both horizontal sample phases (0.25, 0.75) have total weight 7.5.
        total += w * 7.5;
      }
      const coverage = wet / total;
      pixels[y * 512 + x] =
        coverage < 0.16
          ? 1 + Math.round((2.8 * grass) / (total - wet))
          : coverage > 0.84
            ? 16 +
              Math.max(
                1,
                Math.min(15, Math.round(7 + (river / wet - 1.25) * 4.5)),
              )
            : 32 + Math.round(coverage * 10);
    }
  }
  // Limit abrupt brightness changes next to a mixed pixel. Only pure
  // land changes, so the scan cannot change later coverage tests.
  for (let y = 0; y < height; y++)
    for (let x = 0; x < 512; x++) {
      const i = y * 512 + x,
        v = pixels[i];
      if (v > 15) continue;
      for (let d = 1; d <= 4; d++) {
        if (
          (x >= d && pixels[i - d] > 15) ||
          (x + d < 512 && pixels[i + d] > 15) ||
          pixels[i - 512 * d] > 15 ||
          pixels[i + 512 * d] > 15
        ) {
          pixels[i] = Math.round(8 + ((v - 8) * (d + 1)) / 6);
          break;
        }
      }
    }
  return pixels;
}

// Leave a gap between materials for two intermediate blue-green shades.
// The tile fitter can interpolate through this gap at curved edges.
export function shoreValue(v) {
  if (v >= 32) return 9 + (v - 32) * 2;
  return v > 16
    ? 28 + Math.max(0, Math.min(3, Math.round((v - 20) / 2)))
    : 9 - Math.round(((v - 1) * 8) / 14);
}

export function shoreIndex(v) {
  return v < 10
    ? Math.max(1, 10 - Math.round(v))
    : v < 19
      ? 10
      : v < 27
        ? 11
        : Math.max(12, Math.round(v) - 16);
}

// Bank tiles encode land shades in 1..9, coverage in 10..27 and water
// shades in 28..31. Fit the silhouette before selecting either material's
// brightness. A dark bank must not pull a water sample onto the grass ramp.

const cover = Array.from({ length: 32 }, (_, i) =>
  Math.max(0, Math.min(20, i - 9)),
);
const costs = Array.from({ length: 32 }, (_, a) =>
  Float32Array.from(cover, (c, b) => {
    const same = (a <= 9 && b <= 9) || (a >= 28 && b >= 28);
    return (cover[a] - c) ** 2 + (same ? (a - b) ** 2 : 0);
  }),
);
export function fitShore(tiles, limit) {
  const masks = tiles.map((t) => t.map((v) => cover[v]));
  const shapes = quantize(masks, limit);
  const ids = masks.map((m) => m.id);
  const errors = new Float32Array(tiles.length);
  let code = [];
  for (let pass = 0; pass < 3; pass++) {
    const sums = shapes.map(() => new Uint32Array(64 * 5));
    const counts = new Uint32Array(shapes.length);
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i],
        s = sums[ids[i]];
      counts[ids[i]]++;
      for (let j = 0; j < 64; j++) {
        const v = t[j];
        s[j] += cover[v];
        if (v <= 9) {
          s[64 + j] += v;
          s[128 + j]++;
        }
        if (v >= 28) {
          s[192 + j] += v;
          s[256 + j]++;
        }
      }
    }
    code = sums.map((s, k) =>
      !counts[k]
        ? code[k]
        : Uint8Array.from({ length: 64 }, (_, j) => {
            const water = s[j] / counts[k];
            if (water < 3)
              return s[128 + j] ? Math.round(s[64 + j] / s[128 + j]) : 5;
            if (water > 17)
              return s[256 + j] ? Math.round(s[192 + j] / s[256 + j]) : 29;
            return water < 10 ? 15 : 22;
          }),
    );
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      let best = Infinity;
      for (let k = 0; k < code.length && best; k++) {
        const pattern = code[k];
        let e = 0;
        for (let j = 0; j < 64 && e < best; j++)
          e +=
            costs[t[j]][pattern[j]] *
            ((j & 7) === 0 || (j & 7) === 7 || j < 8 || j >= 56 ? 2 : 1);
        if (e < best) {
          ids[i] = k;
          best = e;
        }
      }
      errors[i] = best;
    }
  }
  return { code, ids, errors };
}

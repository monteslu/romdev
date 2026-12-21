// Shared source assets for Ridge. All projections stay in 768 x 512 world space.
import { render, heights, points, cell } from "./orchard.js";
import { art } from "./art.js";
export { heights, points, cell };

export function view(angleIndex, viewCount = 60, useReflections = false, coverage = null, samples = null, zoom = 1) {
  // Normalize before trigonometry so a full turn cannot round a half-pixel differently.
  angleIndex %= viewCount;
  if (angleIndex < 0) angleIndex += viewCount;
  const bank = Buffer.alloc(16384);
  // Spend the opposite side of the orbit high above the valley. Keep the
  // initial heading low and ease in both directions through the wrap.
  const lift = Math.sin(Math.PI * angleIndex / viewCount) ** 4;
  const light = render((60 * angleIndex) / viewCount, bank, useReflections, coverage, samples, lift, footprint, true, zoom);
  let at = 12288;
  const project = Array.from(heights, (h) => {
    if (h === 255) return null;
    const x = bank[at++],
      y = bank[at++],
      f = bank[at++];
    return {
      x: x + 256 * (f & 3),
      y: y + 64 * (f & 4),
      size: (f >> 3) & 15,
      hidden: !!(f & 128),
      masks: [bank[at++], bank[at++], bank[at++]],
    };
  });
  return { light, project };
}
// Each mask bit covers a complete sprite cell, not just its centre pixel.
function footprint(depth, x, y, limit) {
  let hits = 0;
  for (const dy of [-3, 0, 3])
    for (const dx of [-3, 0, 3])
      if (x + dx >= 0 && x + dx < 768 && depth[(y + dy) * 3072 + 2 * (x + dx)] > limit) hits++;
  return hits >= 5;
}
let chr;
export function fox(size = 8, action = 0, dir = 0) {
  if (!chr) {
    chr = Buffer.alloc(65536);
    art(chr);
  }
  const frame = (3 * size + action) * 5 + Math.min(dir, 8 - dir);
  const base = (1 + (frame >> 2)) * 64 + 15 * (frame % 4);
  return Uint8Array.from({ length: 960 }, (_, i) => {
    const y = Math.floor(i / 24),
      x = dir > 4 ? 23 - (i % 24) : i % 24;
    const off = (base + 3 * (y >> 3) + (x >> 3)) * 16 + (y % 8);
    const s = 7 - (x % 8);
    return ((chr[off] >> s) & 1) | (((chr[off + 8] >> s) & 1) << 1);
  });
}
export function route() {
  let start = cell(points[0]);
  const moves = [];
  for (const goal of points.slice(1).map(cell)) {
    const paths = new Map([[start, []]]);
    for (const [i, steps] of paths) {
      if (i === goal) break;
      for (const [dir, d] of Object.entries({
        down: 32,
        up: -32,
        left: -1,
        right: 1,
      })) {
        const j = i + d;
        if (
          !paths.has(j) &&
          heights[j] !== 255 &&
          Math.abs(heights[j] - heights[i]) <= 9
        )
          paths.set(j, [...steps, dir]);
      }
    }
    if (!paths.has(goal)) throw Error("Unreachable gem " + goal);
    moves.push(...paths.get(goal));
    start = goal;
  }
  return moves;
}

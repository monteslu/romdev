import { covered } from "./ridge/coverage.js";
// World X/Z coordinates use half-cell centers on a 32 by 32 grid.
// Rasterize both the top-down height field and each camera's depth buffer.
function normalize(mesh) {
  const lo = [Infinity, Infinity, Infinity],
    hi = lo.map((x) => -x);
  for (const [a, b, c] of mesh)
    for (const p of [a, b, c])
      for (let i = 0; i < 3; i++) {
        lo[i] = Math.min(lo[i], p[i]);
        hi[i] = Math.max(hi[i], p[i]);
      }
  const cx = (lo[0] + hi[0]) / 2,
    cz = (lo[2] + hi[2]) / 2;
  let radius = 0;
  for (const [a, b, c] of mesh)
    for (const p of [a, b, c]) radius = Math.max(radius, Math.hypot(p[0] - cx, p[2] - cz));
  const scale = Math.min(15.5 / radius, 17 / (hi[1] - lo[1]));
  if (!Number.isFinite(scale) || !scale) throw Error("Invalid scene bounds");
  const transform = ([x, y, z]) => [(x - cx) * scale, (y - lo[1]) * scale, (z - cz) * scale];
  return mesh.map(([a, b, c, rgb]) => {
    const [x, y, z] = b.map((v, i) => v - a[i]),
      [u, v, w] = c.map((q, i) => q - a[i]);
    const nx = y * w - z * v,
      ny = z * u - x * w,
      nz = x * v - y * u;
    const light = ((-0.52 * nx + 0.76 * ny + 0.39 * nz) * Math.sign(ny || 1)) / (Math.hypot(nx, ny, nz) || 1);
    const [r, g, blue] = rgb;
    const hue = g > r * 1.12 && g > blue ? 1 : r > g * 1.18 ? 2 : blue > r * 1.18 ? 0 : 3;
    const shade = Math.max(1, Math.min(3, Math.round(0.82 + light * 1.54 + Math.max(...rgb) * 0.72)));
    return [transform(a), transform(b), transform(c), 4 * hue + shade];
  });
}

export function raster(mesh, project, width, height, budget) {
  const depth = new Float32Array(width * height).fill(-Infinity);
  const pixels = new Uint8Array(width * height);
  for (const [a, b, c, color] of mesh) {
    const [x, y, z] = project(...a),
      [bx, by, bz] = project(...b),
      [cx, cy, cz] = project(...c);
    const l = Math.max(0, Math.ceil(Math.min(x, bx, cx))),
      r = Math.min(width - 1, Math.max(x, bx, cx));
    const t = Math.max(0, Math.ceil(Math.min(y, by, cy))),
      d = Math.min(height - 1, Math.max(y, by, cy));
    const det = (bx - x) * (cy - y) - (by - y) * (cx - x);
    if (Math.abs(det) < 1e-8 || l > r || t > d) continue;
    budget.left -= (r - l + 1) * (d - t + 1);
    if (budget.left < 0) throw Error("Scene overdraw exceeds budget. Simplify overlapping geometry.");
    for (let j = t; j <= d; j++)
      for (let i = l; i <= r; i++) {
        const u = ((i - x) * (cy - y) - (j - y) * (cx - x)) / det,
          v = ((j - y) * (bx - x) - (i - x) * (by - y)) / det;
        if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue;
        const k = j * width + i,
          h = z + u * (bz - z) + v * (cz - z);
        if (h > depth[k]) {
          depth[k] = h;
          pixels[k] = color;
        }
      }
  }
  return { depth, pixels };
}

// Keep the largest connected area. A one-cell step may climb one world unit.
function walkMap(depth) {
  const heights = Uint8Array.from(depth, (h) => (Number.isFinite(h) ? Math.round(h * 12) : 255));
  const seen = new Set();
  let cells = [];
  for (let i = 0; i < 1024; i++) {
    if (seen.has(i) || heights[i] === 255) continue;
    const group = [i];
    seen.add(i);
    for (const k of group)
      for (const j of [k - 32, k + 32, k - 1, k + 1]) {
        if (!seen.has(j) && Math.abs((k % 32) - (j % 32)) <= 1 && Math.abs(heights[k] - heights[j]) <= 12) {
          seen.add(j);
          group.push(j);
        }
      }
    if (group.length > cells.length) cells = group;
  }
  if (cells.length < 4) throw Error("No walkable surface. Use a Y-up scene with connected ground.");
  const walk = new Uint8Array(1024).fill(255);
  for (const k of cells) walk[k] = heights[k];
  const distance = (i, j) => Math.hypot((i % 32) - (j % 32), (i >> 5) - (j >> 5));
  const start = cells.reduce((a, b) => (distance(a, 528) < distance(b, 528) ? a : b));
  const spots = [start];
  while (spots.length < 4) {
    const score = (i) => Math.min(...spots.map((j) => distance(i, j)));
    spots.push(cells.reduce((a, b) => (score(a) > score(b) ? a : b)));
  }
  return { walk, spots };
}

export function bake(input, views, width = 256, height = 240, footprint = false) {
  const mesh = normalize(input),
    budget = { left: 60000000 };
  const ground = raster(mesh, (x, y, z) => [x + 15.5, z + 15.5, y], 32, 32, budget).depth;
  const { walk, spots } = walkMap(ground);
  let zoom = 1;
  for (const [a, b, c] of mesh)
    for (const [x, y, z] of [a, b, c]) {
      zoom = Math.min(zoom, 104 / (4.6 * Math.hypot(x, z) + 5.6 * y));
    }
  const frames = [];
  for (let n = 0; n < views; n++) {
    const angle = (n * 2 * Math.PI) / views,
      c = Math.cos(angle),
      s = Math.sin(angle);
    function project(x, y, z) {
      const side = c * x - s * z,
        near = s * x + c * z;
      return [
        ((128 + zoom * 7.3 * side) * width) / 256,
        ((138 + zoom * (4.6 * near - 5.6 * y)) * height) / 240,
        0.78 * near + 0.63 * y,
      ];
    }
    const { pixels, depth } = raster(mesh, project, width, height, budget);
    const x = new Uint8Array(1024),
      y = x.slice(),
      size = x.slice(),
      clip = x.slice();
    for (let i = 0; i < 1024; i++) {
      if (walk[i] === 255) continue;
      const [u, v, d] = project((i % 32) - 15.5, ground[i], (i >> 5) - 15.5);
      x[i] = Math.round(u);
      y[i] = Math.round(v);
      size[i] = Math.max(0, Math.min(15, Math.round(((v / height) * 240 - 56) / 10)));
      const h = Math.max(1, Math.round(((9 + size[i]) * height) / 240));
      while (clip[i] < h) {
        const row = y[i] - clip[i];
        const limit = d + 0.55 + (clip[i] * 0.11 * 240) / height;
        if (!(footprint ? covered(depth, width, x[i], row, limit) : depth[row * width + x[i]] > limit)) break;
        clip[i]++;
      }
    }
    frames.push({ pixels, x, y, size, clip });
  }
  return { frames, walk, spots };
}

import {workerData} from "node:worker_threads";
import preset from "./terrain.json" with {type:"json"};
import {surface} from "./surface.js";
const {elevation,phase,channel}=surface(workerData?.mode==="ridge"?workerData.terrain:preset);
const { sin, cos, hypot, abs, min, max, round, floor, sqrt, PI } = Math;
const clamp = (x, l, h) => max(l, min(h, x));
const river = (z) => -2 + 2.6 * sin(0.35 * z + phase) + 0.85 * sin(0.8 * z);
const trees = [
  [-9, 2, 1.8],
  [-6, -5, 1.35],
  [-8, 9, 2.25],
  [4, -7, 1.65],
  [1, 6, 1.5],
  [7, 2, 2.05],
  [10, -5, 1.4],
  [-11, -6, 1.1],
  [6, 10, 1.55],
  [-4, 11, 1.18],
  [-2, -10, 1.45],
  [12, 3, 1.05],
];
for (let i = 0; i < 29; i++) {
  let a = 2.4 * i,
    r = 15 + 4 * sin(i * 0.74) ** 2;
  trees.push([sin(a) * r, cos(a) * r, 1.1 + 0.95 * sin(i * 4) ** 2]);
}
export function terrain(x, z) {
  const d = abs(x - river(z));
  const h =
    2.35 +
    1.35 * sin(0.49 * x - 0.32 * z) +
    1.17 * cos(0.56 * z + 0.15 * x) +
    0.56 * sin(0.8 * x + 0.7 * z) +
    0.34 * cos(1.29 * z + 0.34 * x);
  const b = abs(z + 7 - 2.5 * sin(x * 0.36)) + max(0, 1 - x);
  return max(0, min(elevation(x,z,h), min(d - 1.62*channel, b - 0.9) * 0.99, 20 - hypot(x, z) * 0.92));
}
export const forest = trees
  .map(([x, z, r]) => [x, z, r, terrain(x, z)])
  .filter((t) => t[3] > 0.22);
// Sample the height surface once, including soft cast shadows and meadow boundaries.
const S = 561,
  F = 12,
  M = 280;
const H = new Float32Array(S * S),
  L = H.slice(),
  reflections = H.slice();
for (let j = 0; j < S; j++)
  for (let i = 0; i < S; i++) {
    const x = (i - M) / F,
      z = (j - M) / F,
      k = j * S + i,
      h = terrain(x, z);
    H[k] = h;
    const dx = (terrain(x + 0.15, z) - terrain(x - 0.15, z)) / 0.3,
      dz = (terrain(x, z + 0.15) - terrain(x, z - 0.15)) / 0.3;
    const normal = (0.88 + 0.62 * dx - 0.45 * dz) / sqrt(1 + dx * dx + dz * dz);
    const patch =
      sin(x * 0.84 + 0.37 * sin(0.53 * z) + 0.26 * cos(x * 0.54)) *
      cos(z * 0.87 + 0.39 * sin(0.66 * x) + 0.31 * cos(z * 0.8));
    let light =
      1.52 +
      1.65 * normal +
      (clamp(patch * 9, -1, 1) * 0.62 - 0.035) +
      0.22 * sin(0.6 * x - 0.9 * z);
    for (const [u, v, r] of forest) {
      const a = x - u - 0.92 * r,
        b = z - v + 0.62 * r;
      if (abs(a) < r * 1.8 && abs(b) < r * 1.8)
        light -= 1.6 * clamp((1.12 - hypot(a, b) / r) * 5, 0, 1);
    }
    // Broad, irregular reflections stay anchored to the valley as the camera turns.
    if (h === 0) {
      const bend = sin(x * 0.84 + cos(z * 0.69)) + 0.65 * cos(x * 1.24 - z * 0.53);
      reflections[k] = 1.27 +
        0.47 * sin(1.3 * z + bend + 0.43 * x) +
        0.32 * cos(x * 1.68 - 0.8 * z + sin(z * 1.34)) +
        0.22 * sin(z * 5.5 + 2 * bend + cos(x * 2.7 + z)) +
        0.14 * sin(z * 13 + 1.8 * x + bend);
    }
    L[k] =
      h === 0
        ? 1.21 +
          0.34 * sin(6 * z + sin(x * 1.4) + cos(z * 0.83)) +
          0.25 * sin(z * 15 - x * 2 + cos(x * 0.6 + z * 1.8)) +
          0.21 * sin(21 * z + cos(x * 4) + x * 0.77)
        : clamp(light, 0.08, 4.92);
  }
export const points = [
  [2, -1],
  [9, 1],
  [4, -5],
  [-5, -8],
  [-10, -1],
  [-5, 5],
  [4, 8],
  [10, 6],
];
export const cell = ([x, z]) => 528 + x + z * 32;
export const heights = Uint8Array.from({ length: 1024 }, (_, i) => {
  const x = (i % 32) - 16,
    z = (i >> 5) - 16;
  return hypot(x, z) > 14.7 ||
    forest.some(([a, b]) => hypot(a - x, b - z) < 0.72)
    ? 255
    : round(terrain(x, z) * 12);
});
// A fixed-size bank must still contain every reachable cell. Enlarge the
// centre, then ease into the outer landscape. Terrain, trees, visibility
// samples and actor coordinates all use the same camera before tile fitting.
function lens(half, zoom) {
  const k = 1 / zoom;
  // Extra room above the horizon keeps the fox inside the sprite area.
  const source = t => {
    const margin = half === 384 ? 1.10 : t < 0 ? 1.52 : 1.16;
    const u = t * (k + (margin - k) * t ** 2);
    // Never sample past the original landscape at the edges of a bank.
    return abs(u) < 0.8 ? u : Math.sign(u) * (0.8 + 0.2 * Math.tanh((abs(u) - 0.8) * 5));
  };
  const forward = new Float32Array(half * 4 + 1);
  for (let i = 0; i < forward.length; i++) {
    let lo = -1, hi = 1;
    for (let j = 0; j < 18; j++) {
      const mid = (lo + hi) * 0.5;
      if (source(mid) < i / (2 * half) - 1) lo = mid;
      else hi = mid;
    }
    forward[i] = half * (1 + (lo + hi) * 0.5);
  }
  return {
    project: p => forward[clamp(round(2 * p), 0, 4 * half)],
    sample: Float32Array.from({length: half * 4}, (_, i) =>
      half * source((i * 0.5 - 0.25 - half) / half)),
  };
}

export function render(n, bank, useReflections = false, coverage = null, samples = null, aerial = false, maskFilter = null, filterFeet = false, zoom = 1) {
  const water = useReflections ? reflections : L;
  const a = (2 * PI * n) / 60,
    c = cos(a),
    s = sin(a);
  // Render two samples per axis before quantizing the shared CHR library.
  const depth = new Float32Array(1536 * 1024).fill(-100),
    light = new Float32Array(depth.length).fill(-1.4);
  const lift = Number(aerial);
  const wide = 21.8 - lift * 6.2, deep = 12.5 + lift * 2.5,
    rise = 12.1 - lift * 6.1, tilt = 0.012 - lift * 0.009,
    depthScale = 0.94 + lift * 0.86, clipSlope = (0.069 + 0.091 * lift) / zoom;
  const horizontal = zoom === 1 ? null : lens(384, zoom);
  const vertical = zoom === 1 ? null : lens(256, zoom);
  function project(x, z, h) {
    const v = s * x + c * z,
      u = c * x - s * z;
    return [
      round(384 + wide * u * (1 + tilt * v)),
      round(272 + deep * v - rise * h),
      v + depthScale * h,
      v,
    ];
  }
  const ceilSpan = Math.ceil(5 * zoom);
  for (let j = -456; j <= 456; j++) {
    const v = j / 20,
      scale = wide * (1 + tilt * v);
    for (let px = 0; px < 1536; px++) {
      const u = (horizontal ? horizontal.sample[px] : px * 0.5 - 0.25 - 384) / scale,
        x = c * u + s * v,
        z = c * v - s * u;
      const ix = M + x * F,
        iz = M + z * F,
        i = floor(ix),
        l = floor(iz);
      if (i < 0 || i >= S - 1 || l < 0 || l >= S - 1) continue;
      const k = l * S + i,
        fx = ix - i,
        fz = iz - l,
        h =
          (1 - fz) * ((1 - fx) * H[k] + fx * H[k + 1]) +
          fz * ((1 - fx) * H[k + S] + fx * H[k + S + 1]),
        rawY = 272 + deep * v - rise * h;
      if (vertical && (rawY < 0 || rawY >= 512)) continue;
      const y = round(2 * (vertical ? vertical.project(rawY) : rawY) + 0.5);
      const nearest = k + (fx >= 0.5 ? 1 : 0) + (fz >= 0.5 ? S : 0);
      const ink = H[nearest] ? L[nearest] : -water[nearest];
      for (let row = y; row < y + ceilSpan && row < 1024; row++) {
        if (row < 0) continue;
        const t = row * 1536 + px;
        depth[t] = v + depthScale * h;
        light[t] = ink;
      }
    }
  }
  for (const [x, z, r, h] of forest) {
    const [ox, oy, d, v] = project(x, z, h),
      cx = ox * 2 + 0.5,
      base = oy * 2 + 0.5,
      rx = 2 * wide * r * (1 + tilt * v),
      ry = rx * (0.99 + 0.18 * sin(x)),
      cy = base - r * (68 - lift * 31);
    const left = horizontal ? floor(2 * horizontal.project((cx - rx) / 2)) : max(0, floor(cx - rx));
    const right = horizontal ? 2 * horizontal.project((cx + rx) / 2) : min(1536, cx + rx);
    const top = vertical ? floor(2 * vertical.project((cy - ry) / 2)) : max(0, round(cy - ry));
    const bottom = vertical ? 2 * vertical.project(base / 2) : min(1024, base);
    for (let y = top; y < bottom; y++)
      for (let i = left; i < right; i++) {
        const sx = horizontal ? 2 * horizontal.sample[i] + 768.5 : i;
        const sy = vertical ? 2 * vertical.sample[y] + 512.5 : y;
        const u = (sx - cx) / rx,
          w = (sy - cy) / ry,
          k = 1536 * y + i;
        let t = 1 - u * u - w * w,
          p,
          bright;
        if (t > 0) {
          t = sqrt(t);
          p = d + r * (2.25 + 1.39 * t - 0.45 * w);
          const nd =
            0.46 * t -
            (0.51 * c + 0.35 * s) * u -
            (0.64 - 0.24 * s + 0.14 * c) * w;
          bright = clamp(0.74 + 4.04 * nd, 0.06, 4.97);
        } else if (abs(sx - cx) < 4.7 + 1.8 * r + 0.04 * (sy - base) && sy > cy) {
          p = d + (base - sy) * 0.042 + 0.23;
          bright = sx > cx ? 0.04 : 0.48;
        } else continue;
        if (p > depth[k]) {
          light[k] = bright;
          depth[k] = p;
        }
      }
  }
  if (samples) Object.assign(samples, { light, depth, depthScale, clipSlope });
  const resolved = new Float32Array(768 * 512);
  for (let y = 0; y < 512; y++)
    for (let x = 0; x < 768; x++) {
      const k = 3072 * y + 2 * x,
        a = light[k],
        b = light[k + 1],
        c = light[k + 1536],
        d = light[k + 1537];
      const count = (a < 0) + (b < 0) + (c < 0) + (d < 0);
      if (coverage) coverage[y * 768 + x] = count;
      // Resolve shoreline coverage separately so signed light values cannot cancel.
      resolved[y * 768 + x] =
        count === 0 || count === 4
          ? (a + b + c + d) * 0.25
          : count >= 2
            ? -1.65
            : 2.45;
    }
  let at = 12288;
  for (let i = 0; i < 1024; i++) {
    if (heights[i] === 255) continue;
    const [px, py, d, v] = project((i % 32) - 16, (i >> 5) - 16, heights[i] / 12);
    const x = horizontal ? round(horizontal.project(px)) : px;
    const y = vertical ? round(vertical.project(py)) : py;
    const size = clamp(round((1 - lift) * (8 + v * 0.55)), 0, 15);
    let clip = 0;
    while (
      clip < 32 &&
      (filterFeet && maskFilter
        ? maskFilter(depth, x, y - clip, d + 0.77 + clip * clipSlope)
        : depth[(y - clip) * 3072 + x * 2] > d + 0.77 + clip * 0.069)
    )
      clip++;
    const flags =
      (x >> 8) | ((y >> 8) << 2) | (size << 3) | (clip > 4 ? 128 : 0);
    bank[at++] = x;
    bank[at++] = y;
    bank[at++] = flags;
    for (const dx of [-8, 0, 8]) {
      let mask = 0;
      for (let bit = 0; bit < 8; bit++) {
        const rise = 4 + bit * 8;
        if (maskFilter ? maskFilter(depth, x + dx, y - rise, d + 0.77 + rise * clipSlope)
          : depth[(y - rise) * 3072 + 2 * (x + dx)] > d + 0.77 + rise * 0.069)
          mask |= 1 << bit;
      }
      bank[at++] = mask;
    }
  }
  if (at > 16384) throw Error("Projection overflow");
  return resolved;
}

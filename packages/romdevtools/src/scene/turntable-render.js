import { readFileSync } from "node:fs";
const { Patches, Vertices } = JSON.parse(readFileSync(new URL("./teapot.json", import.meta.url)));
const { sin, cos, PI, max, min, ceil, floor, hypot } = Math;
export const frames = 192,
  tilts = [-22, -4, 14, 32, 50];
// Newell control points from Three.js r180 TeapotGeometry, see THREE-LICENSE.txt.
function teapot() {
  const grid = 16,
    vertices = [],
    faces = [];
  function basis(t) {
    return [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
  }
  function patch(p, u, v) {
    const s = basis(u),
      t = basis(v),
      a = [0, 0, 0];
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        const k = 3 * Patches[p * 16 + i * 4 + j];
        for (let q = 0; q < 3; q++) a[q] += Vertices[k + q] * s[i] * t[j];
      }
    if (p >= 20 && p < 28) {
      a[0] *= 1.077;
      a[1] *= 1.077;
    }
    a[2] -= 1.55;
    return a;
  }
  for (let p = 0; p < 32; p++)
    for (let i = 0; i <= grid; i++)
      for (let j = 0; j <= grid; j++) {
        const u = i / grid,
          v = j / grid,
          a = patch(p, u, v),
          du = patch(p, u + 0.00001, v),
          dv = patch(p, u, v + 0.00001);
        const [x, y, z] = du.map((x, k) => x - a[k]),
          [l, m, n] = dv.map((x, k) => x - a[k]);
        const normal = [y * n - z * m, z * l - x * n, x * m - y * l],
          length = hypot(...normal);
        const k = vertices.length;
        vertices.push([...a, ...(length > 1e-16 ? normal.map((q) => q / length) : [0, 0, 1])]);
        if (i && j) faces.push(k, k - grid - 1, k - 1, k - 1, k - grid - 1, k - grid - 2);
      }
  return { vertices, faces };
}
// GLB is Y-up. Center and fit its bounding sphere, retaining flat face normals.
function imported(mesh) {
  const vertices = [],
    faces = [],
    lo = [Infinity, Infinity, Infinity],
    hi = lo.map((x) => -x);
  for (const tri of mesh)
    for (const v of tri.slice(0, 3))
      for (let i = 0; i < 3; i++) {
        lo[i] = min(lo[i], v[i]);
        hi[i] = max(hi[i], v[i]);
      }
  const mid = lo.map((v, i) => (v + hi[i]) / 2);
  let radius = 0;
  for (const tri of mesh) {
    const [a, b, c] = tri.slice(0, 3).map(([x, y, z]) => [x - mid[0], z - mid[2], y - mid[1]]);
    const [u, v, w] = b.map((n, i) => n - a[i]),
      [r, s, t] = c.map((n, i) => n - a[i]);
    const normal = [v * t - w * s, w * r - u * t, u * s - v * r],
      l = hypot(...normal);
    if (!l) continue;
    for (const p of [a, b, c]) {
      radius = max(radius, hypot(...p));
      faces.push(vertices.length);
      vertices.push([...p, ...normal.map((n) => n / l)]);
    }
  }
  if (!Number.isFinite(radius) || !radius) throw Error("scene3d turntable needs non-degenerate geometry");
  for (const v of vertices) for (let i = 0; i < 3; i++) v[i] = (v[i] / radius) * 2.88;
  return { vertices, faces };
}
export function renderer(mesh, views) {
  const { vertices, faces } = mesh ? imported(mesh) : teapot();
  let budget = 2400000000;
  const W = 512,
    H = 480,
    buf = new Float32Array(W * H),
    depth = buf.slice(),
    output = new Float32Array((W * H) / 4);
  const vx = new Float32Array(vertices.length),
    vy = vx.slice(),
    vz = vx.slice(),
    lum = vx.slice();
  function render(frame, tilt) {
    const a = (frame * 2 * PI) / views,
      b = (tilts[tilt] * PI) / 180,
      c = cos(a),
      s = sin(a),
      t = sin(b),
      u = cos(b);
    depth.fill(-100);
    buf.fill(0);
    for (let i = 0; i < vertices.length; i++) {
      const [x, y, z, X, Y, Z] = vertices[i],
        near = s * x + c * y,
        d = u * near + t * z;
      const scale = 72 * (1 + d * 0.014);
      vx[i] = 255.5 + scale * (c * x - s * y);
      vy[i] = 239.5 - scale * (u * z - t * near);
      vz[i] = d;
      const r = s * X + c * Y,
        sign = u * r + t * Z < 0 ? -1 : 1,
        nx = sign * (c * X - s * Y),
        ny = sign * (u * Z - t * r),
        nz = sign * (u * r + t * Z);
      const light = max(0, -0.59 * nx + 0.66 * ny + 0.46 * nz);
      const spec = max(0, -0.35 * nx + 0.39 * ny + 0.85 * nz) ** 32;
      const rim = max(0, 0.88 * nx + 0.38 * ny + 0.28 * nz) ** 6;
      const sky = max(0, ny + 0.1) * 0.36;
      lum[i] = min(7, 1 + 3.32 * light + 3.45 * spec + 2.8 * rim + sky + 0.65 * (1 - nz) ** 3);
    }
    for (let f = 0; f < faces.length; f += 3) {
      const i = faces[f],
        j = faces[f + 1],
        k = faces[f + 2],
        ox = vx[i],
        oy = vy[i],
        dx = vx[j] - ox,
        dy = vy[j] - oy,
        ex = vx[k] - ox,
        ey = vy[k] - oy;
      const det = dx * ey - dy * ex;
      if (Math.abs(det) < 1e-7) continue;
      const left = max(0, ceil(min(ox, vx[j], vx[k]))),
        right = min(W - 1, floor(max(ox, vx[j], vx[k])));
      const top = max(0, ceil(min(oy, vy[j], vy[k]))),
        bottom = min(H - 1, floor(max(oy, vy[j], vy[k])));
      budget -= (bottom - top + 1) * (right - left + 1);
      if (budget < 0)
        throw Error("scene3d turntable overdraw budget exceeded. Simplify the GLB or reduce views.");
      for (let y = top; y <= bottom; y++)
        for (let x = left; x <= right; x++) {
          const h = ((x - ox) * ey - (y - oy) * ex) / det,
            g = ((y - oy) * dx - (x - ox) * dy) / det,
            w = 1 - h - g;
          if (h < -0.00001 || g < -0.00001 || w < -0.00001) continue;
          const off = y * W + x,
            z = w * vz[i] + h * vz[j] + g * vz[k];
          if (z > depth[off]) {
            depth[off] = z;
            buf[off] = w * lum[i] + h * lum[j] + g * lum[k];
          }
        }
    }
    for (let k = 0; k < output.length; k++) {
      const off = (k >> 8) * 1024 + 2 * (k & 255);
      output[k] = (buf[off] + buf[off + 1] + buf[off + 512] + buf[off + 513]) * 0.25;
    }
    return output;
  }

  return { render, triangles: faces.length / 3 };
}

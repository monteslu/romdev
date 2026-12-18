// Sky Estuary. Perspective terrain bake for an MMC5 extended attribute display.
import { flightCourse } from "./course.mjs";
export function bake(options) {
  const { sin, cos, floor, round, sqrt, abs, max, min, exp } = Math;
  const PERIOD = 504;
  const tau = Math.PI * 2;
  const defaultCourse = (z) =>
    49 * sin((z * tau) / 126) + 24 * sin((z * tau) / 63 + 0.4) + 8 * sin((z * tau) / 36);
  const defaultWidth = (z) =>
    75 + 12 * sin((z * tau) / 84) + 6 * cos((z * tau) / 42) + 5 * sin((z * tau) / 24);
  const X = 960,
    Z = PERIOD * 4;
  let terrain = new Float32Array(X * Z),
    tone = new Float32Array(X * Z);
  let { seed, course, width, relief } = flightCourse(PERIOD, options, defaultCourse, defaultWidth);
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  for (let j = 0; j < Z; j++) {
    const z = j / 4;
    for (let i = 0; i < X; i++) {
      const x = i - X / 2,
        u = Math.abs(x - course(z)) - width(z),
        p = i + j * X;
      if (u <= 0) {
        // Ripples follow the channel. Shear the crests in the current so that
        // neighboring stretches of water have different silhouettes and lengths.
        const flow = x - course(z),
          w = z + 0.63 * sin(x * 0.041 + z * 0.21) + 0.5 * cos(x * 0.02 - z * 0.52);
        const wake =
          0.38 * sin(1.33 * w + 0.027 * x) +
          0.24 * sin(0.058 * x + 0.89 * z) +
          0.18 * sin(0.14 * x - 1.17 * w);
        const spark = sin(3.03 * w + sin(0.26 * x)) + 0.7 * cos(1.23 * z + 0.074 * x);
        const water =
          1.95 + wake * 0.78 + max(0, spark - 0.99) * 0.85 + 0.42 * exp(-((flow - 23) ** 2) / 440);
        tone[p] = -water;
        continue;
      }
      const hill =
        42 +
        22 * cos(0.045 * x + 0.18 * z) +
        12 * sin(z * 0.57 + x * 0.029) +
        21 * cos(0.011 * x - 0.14 * z) +
        3 * sin(0.15 * x + z);
      terrain[p] = max(0, min(1, (u - 7) / 46)) * hill * relief + min(5, u * 0.63);
      tone[p] = u < 7 ? 7 : 1;
    }
  }
  for (let j = 0; j < Z; j++)
    for (let i = 1; i < X - 1; i++) {
      let p = i + j * X;
      if (tone[p] !== 1) continue;
      let dx = terrain[p + 1] - terrain[p - 1],
        dy = terrain[p + X] ?? 0;
      tone[p] = min(
        3.3,
        max(0.2, 1.95 - 0.34 * dx + (dy - terrain[p]) * 0.38 + 0.18 * sin(j * 0.55 + i * 0.13)),
      );
    }
  for (let n = 0; n < 345; n++) {
    const y = random() * PERIOD,
      x = round(course(y) + (n % 2 ? 1 : -1) * (width(y) + 16 + random() * 168)) + X / 2;
    const r = 5 + random() * 14,
      h = terrain[x + floor(y * 4) * X];
    for (let j = -12; j <= 12; j++)
      for (let a = -floor(r); a <= r; a++) {
        const f = 1 - (a / r) ** 2 - ((j * 2) / r) ** 2;
        if (f < 0) continue;
        const p = ((floor(y * 4) + j + Z) % Z) * X + x + a;
        const v = h + r * (0.95 + sqrt(f) * 1.4);
        if (terrain[p] < v && tone[p] > 0) {
          terrain[p] = v;
          tone[p] = max(0.1, min(3, 1.3 + sqrt(f) - (a / r) * 1.9 + (j / r) * 1.8));
        }
      }
  }
  const frames = [],
    palettes = [],
    dict = Buffer.alloc(262144);
  function tile(id, t) {
    for (let k = 0; k < 64; k++)
      for (let b = 0; b < 2; b++) dict[id * 16 + (k >> 3) + b * 8] |= ((t[k] >> b) & 1) << (7 - (k % 8));
  }
  function store(pixel, y0, h) {
    for (let y = y0; y < y0 + h; y += 8)
      for (let x = 0; x < 256; x += 8) {
        let pix = new Uint8Array(64),
          bank = 0,
          land = 0,
          river = 0;
        for (let j = 0; j < 8; j++)
          for (let i = 0; i < 8; i++) {
            let v = pixel[(y + j) * 256 + x + i];
            if (v < 0) river++;
            else if (v > 5) bank++;
            else land++;
          }
        let p = y0 === 0 ? 2 : bank || (land && river) ? 3 : river ? 0 : 1;
        for (let j = 0; j < 8; j++)
          for (let i = 0; i < 8; i++) {
            let v = pixel[(y + j) * 256 + x + i],
              d = (i ^ j) & 1 ? 0.14 : -0.14;
            if (p === 3) v = v < 0 ? 1 : v > 5 ? 3 : v < 0.8 ? 0 : 2;
            else v = round(abs(v) + d);
            pix[j * 8 + i] = max(0, min(3, v));
          }
        frames.push(pix);
        palettes.push(p);
      }
  }
  let sky = new Float32Array(256 * 80);
  for (let x = 0; x < 256; x++) {
    const hills = 57 + 6 * cos(x * 0.064) + 4 * sin(x * 0.123) + 1.8 * cos(x * 0.385) + sin(x * 0.96);
    const far = hills + 4 * sin(0.405 * x);
    const near = 69 + 7 * cos(x * 0.081) + 4 * sin(x * 0.159) + 1.6 * sin(0.493 * x) + sin(x * 1.704);
    for (let y = 0; y < 80; y++) {
      const d = (x & 1) ^ (y & 1) ? 1 : -1;
      let v = y < 32 + d ? 0 : y < 47 + d ? 1 : 2;
      if ((y === 33 && x > 27 && x < 77) || (y === 42 && x > 127 && x < 184) || (y === 54 && x > 4 && x < 92))
        v = 2;
      if ((y === 34 && x > 42 && x < 65) || (y === 43 && x > 145 && x < 163)) v = 2;
      if ((x - 212) ** 2 + (y - 51) ** 2 < 22 ** 2 && y !== 48 && y !== 53 && y !== 57) v = 3;
      if (y > hills) v = y < far && y < 54 ? 3 : 1;
      if (y > near) v = 0;
      sky[y * 256 + x] = v;
    }
  }
  store(sky, 0, 80);
  for (let n = 0; n < PERIOD; n++) {
    let im = new Float32Array(256 * 224),
      cx = course(n);
    for (let d = 135; d >= -5; d -= 0.25) {
      const scale = 24 / (24 + d),
        j = ((n + d) * 4 + Z) % Z;
      for (let x = 0; x < 256; x++) {
        const u = round((x - 128) / scale + cx + X / 2);
        if (u < 0 || u >= X) continue;
        const p = j * X + u,
          y = round(58 + (130 - terrain[p]) * scale);
        if (y >= 224) continue;
        const v = tone[p];
        let h = max(80, y);
        for (; h < 224 && h < y + 4; h++) im[h * 256 + x] = v;
      }
    }
    // Vertical walls inherit the material of their nearest upper edge.
    for (let x = 0; x < 256; x++) {
      let v = 1;
      for (let y = 80; y < 224; y++) {
        const i = y * 256 + x;
        if (!im[i]) im[i] = v < 0 ? v : 0.65;
        else v = im[i];
      }
    }
    store(im, 80, 144);
  }
  // Fit a shared vector dictionary. Preserve exact distant gradients and
  // subdivide banks independently so coastlines cannot turn into trees.
  let next = 512;
  const groups = [[], [], [], []];
  for (let i = 0; i < frames.length; i++) groups[palettes[i]].push(i);
  const indices = new Uint16Array(frames.length);
  function quantize(ids, count) {
    if (!ids.length) return;
    let sums = new Uint32Array(64),
      squares = new Uint32Array(64);
    for (let id of ids) {
      let v = frames[id];
      for (let k = 0; k < 64; k++) {
        sums[k] += v[k];
        squares[k] += v[k] * v[k];
      }
    }
    let best = 0,
      axis = 0;
    for (let k = 0; k < 64; k++) {
      let error = squares[k] * ids.length - sums[k] ** 2;
      if (error > best) {
        best = error;
        axis = k;
      }
    }
    if (count === 1 || !best) {
      tile(
        next,
        Array.from(sums, (s) => round(s / ids.length)),
      );
      for (let id of ids) indices[id] = next;
      next++;
      return;
    }
    let a = [],
      b = [];
    for (let id of ids) (frames[id][axis] * ids.length < sums[axis] ? a : b).push(id);
    let m = max(1, min(count - 1, round((count * sqrt(a.length)) / (sqrt(a.length) + sqrt(b.length)))));
    quantize(a, m);
    quantize(b, count - m);
  }
  for (let i of [2, 3, 0, 1]) quantize(groups[i], [4200, 16384 - next, 320, 4700][i]);

  let data = Buffer.alloc(504 * 2048),
    fixed = Buffer.alloc(640);
  for (let i = 0; i < indices.length; i++) {
    let n = floor((i - 320) / 576),
      k = n < 0 ? i : (i - 320) % 576;
    const dest = n < 0 ? fixed : data,
      base = n < 0 ? 0 : n * 2048;
    dest[base + k] = indices[i] & 255;
    dest[base + k + (n < 0 ? 320 : 768)] = (indices[i] >> 8) | (palettes[i] << 6);
  }
  for (let n = 0; n < 504; n++) {
    let b = n * 2048;
    data[b + 1538] = round(0.47 * course(n)) - round(0.47 * course(n + 1));
    data[b + 1536] = round(128 - width(n));
    data[b + 1537] = round(128 + width(n));
    for (let d = 0; d < 96; d++) {
      const f = 24 / (24 + d);
      data[b + 1540 + d] = round(128 + (course(n + d) - course(n)) * f);
      data[b + 1640 + d] = round(58 + 130 * f);
    }
  }
  return { chr: dict, sky: fixed, maps: data };
}

// Sky Estuary VCS. Same course and seed as the NES version.
import { flightCourse } from "./course.mjs";
export function bake(options) {
  const { sin, cos, floor, round, sqrt, abs, max, min, exp } = Math;

  const PERIOD = 168;

  const tau = Math.PI * 2;
  const defaultCourse = (z) =>
    44 * sin((z * tau) / 84) + 18 * sin((z * tau) / 56 + 0.4) + 8 * sin((z * tau) / 28);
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
        dy = terrain[(p + X) % terrain.length];
      tone[p] = min(
        3.3,
        max(0.2, 1.95 - 0.34 * dx + (dy - terrain[p]) * 0.38 + 0.18 * sin(j * 0.55 + i * 0.13)),
      );
    }
  for (let n = 0; n < PERIOD * 0.684; n++) {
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
  // 42 3F terrain banks. Each view is 84 pairs of lines. A mixed pair blends
  // river and hillside inks on the playfield without a color RAM.
  const out = Buffer.alloc(PERIOD * 512);
  for (let n = 0; n < PERIOD; n++) {
    const frame = new Int8Array(40 * 84),
      cx = course(n);
    for (let x = 0; x < 40; x++) {
      const az = x + 0.017 * cx;
      const ridge = 13 + 2.2 * cos(az * 0.42) + 1.2 * sin(az * 0.91) + sin(az * 2.8);
      for (let y = 0; y < 20; y++) {
        const sun = (x - 29 + cx * 0.009) ** 2 + ((y - 7) / 1.45) ** 2 < 15;
        frame[40 * y + x] = (y < 10 ? sun : y < ridge) ? 3 : 0;
      }
    }
    // March from the camera toward the horizon. A raised bank occludes
    // everything beneath its silhouette, including gaps between samples.
    const horizon = new Uint8Array(40).fill(84);
    for (let d = -7; d <= 132; d += 0.25) {
      // Behind the plane, ease the bend and horizontal magnification to keep
      // the near banks in view. At the plane this matches the collision width.
      const z = n + (d < 0 ? d / (1 - d * 0.65) : d);
      const f = 24 / (24 + d),
        fx = d < 0 ? 1 + (f - 1) * 0.32 : f,
        j = ((n + d) * 4 + Z) % Z;
      const origin = cx + course(n + d) - course(z);
      for (let x = 0; x < 40; x++) {
        const u = round(((x - 19.5) * 6.4) / fx + origin + X / 2);
        if (u < 0 || u >= X) continue;
        const p = j * X + u,
          v = tone[p],
          y = round(9 + (55 - terrain[p] * 0.389) * f);
        // Sunlit river edges and shaded slopes. Distant ridges are silhouettes.
        const reflected = v < -2.43 && abs(u - 480 - course(n + d) - 24) < 28;
        // Alternating water ink is useful for distant shadows, but reads
        // as a second channel on the near slopes. Fade to solid ground.
        const light = v + max(0, 1 - d / 10) * 2;
        const color = v < 0 ? (reflected ? 2 : 0) : light < 1.32 ? 1 : light < 1.94 ? 2 : 3;
        if (y >= horizon[x]) continue;
        const top = max(18, y);
        for (let h = top; h < horizon[x]; h++) frame[40 * h + x] = h >= 55 && v > 0 ? 3 : color;
        horizon[x] = top;
      }
    }
    // No open water outside the two banks, even on the tightest bends.
    for (let y = 60; y < 84; y++) {
      const row = frame.subarray(y * 40, y * 40 + 40);
      if (row[0] !== 3 || row[39] !== 3) throw Error("Open bank at view " + n + ", row " + y);
    }
    for (let y = 0; y < 84; y++)
      for (let x = 0; x < 40; x++) {
        const i = x % 20,
          bit = i < 4 ? 16 << i : i < 12 ? 128 >> (i - 4) : 1 << (i - 12);
        const col = (x >= 20 ? 3 : 0) + (i < 4 ? 0 : i < 12 ? 1 : 2);

        // Four views per bank, indexed by parity and a 42-row X offset.
        const addr =
          (n >> 2) * 2048 +
          (n & 1) * 1024 +
          (n & 2) * 21 +
          512 * (y & 1) +
          256 * (col >= 3) +
          84 * (col % 3) +
          (y >> 1);
        if (frame[40 * y + x] & (1 << (y & 1))) out[addr] |= bit;
      }
  }
  const series = (n, f) => Array.from({ length: n }, (_, i) => round(f(i)) & 255);
  const tables = {
    Center: series(560, (i) => 80 + 0.625 * course(i)),
    Half: series(504, (i) => 0.625 * width(i)),
    Drift: series(504, (i) => round(0.32 * course(i)) - round(0.32 * course(i + 1))),
    Depth: series(56, (i) => 42 - (9 + (55 * 24) / (24 + i)) / 2),
    Scale: series(56, (i) => (16 * 24) / (24 + i)),
  };
  const tablesAsm = Object.entries(tables)
    .map(
      ([name, a]) =>
        name +
        "\n" +
        a.reduce((s, v, i) => s + (i % 24 ? "," : (i ? "\n" : "") + "    .byte ") + v, "") +
        "\n",
    )
    .join("");
  return { views: out, tablesAsm };
}

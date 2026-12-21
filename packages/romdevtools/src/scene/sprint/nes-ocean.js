// Light values 0..4 correspond to ocean blue, cornflower, cyan, ice, white.
// Emphasize long low waves in the distance, refracted highlights up close.
const { abs, cos, sin, min, max, hypot, floor, exp, sqrt } = Math;
const sat = (x) => min(1, max(0, x));
const threshold = [0, 10, 2, 8, 12, 6, 14, 4, 3, 9, 1, 11, 15, 5, 13, 7];
const tone = (v, x, y) => floor(v + (threshold[(x & 3) + 4 * (y & 3)] + 0.5) / 16);
export function surface(x, y, t) {
  return (
    sin((y - 184) * 0.055 - t + x * 0.029 + 0.52 * cos(x * 0.054 + t)) +
    0.33 * sin(y * 0.1 + 2 * t - x * 0.016)
  );
}
export function coast(t, pan = 0) {
  let shore = false;
  const ink = new Uint8Array(256 * 64),
    pal = new Uint8Array(256);
  const dot = (x, y, c, p) => {
    if (shore) x += pan;
    if (x < 0 || x >= 256 || y < 0 || y >= 64) return;
    const tile = (y >> 3) * 32 + (x >> 3);
    // Both the island and lighthouse palettes share the same two sky
    // colors. Preserve their silhouettes right through attribute boundaries.
    if (p >= 2 && pal[tile] !== p) {
      for (let j = y & ~7; j < (y & ~7) + 8; j++)
        for (let i = x & ~7; i < (x & ~7) + 8; i++) {
          let n = j * 256 + i;
          ink[n] = ink[n] ? (p === 2 ? 2 : 1) : 0;
        }
    }
    ink[y * 256 + x] = c;
    if (p !== undefined) pal[(y >> 3) * 32 + (x >> 3)] = p;
  };
  const bar = (x, y, w, h, c, p) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) dot(x + i, y + j, c, p);
  };
  const oval = (cx, cy, w, h, c, p) => {
    for (let j = -h; j <= h; j++) {
      const dx = Math.round(w * sqrt(1 - (j * j) / (h * h)));
      bar(cx - dx, cy + j, 2 * dx + 1, 1, c, p);
    }
  };
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 256; x++) {
      const d = hypot(x - 174, y - 28);
      const l = 1 + sat((y - 8) / 58) * sat((114 - abs(x - 136)) / 50) * 0.85 + 0.85 * exp((-d * d) / 830);

      const v = y < 3 ? 0 : tone(l, x, y);
      dot(x, y, y > 54 ? 0 : min(2, v), 0);
    }
  for (const [x, y, w] of [
    [81, 37, 31],
    [126, 46, 24],
    [211, 28, 15],
    [5, 11, 17],
  ]) {
    for (let j = -20; j <= 0; j++)
      for (let i = -w; i <= w; i++) {
        const t = i / w;
        const edge =
          w *
          min(
            (t + 0.22) ** 2 * 1.36 - 0.44,
            (t - 0.16) ** 2 * 1.87 - 0.31,
            (t + 0.59) ** 2 * 3.6 - 0.18,
            (t - 0.52) ** 2 * 2 - 0.12,
            (t - 0.78) ** 2 * 2 - 0.05,
          );
        if (j >= edge) dot(x + i, y + j, j - edge < 3 ? 3 : 2, 0);
      }
  }
  for (const [x, y, w] of [
    [65, 39, 23],
    [81, 13, 16],
    [109, 25, 12],
    [124, 27, 5],
    [139, 47, 14],
    [196, 14, 28],
    [208, 16, 31],
    [5, 43, 21],
  ])
    bar(x, y, w, 1, 3, 0);
  // Two flocks, layered headlands and the glittering edge of the bay.
  for (const [x, y, w] of [
    [121, 19, 4],
    [133, 14, 3],
    [139, 21, 2],
    [196, 36, 2],
  ])
    for (let i = -w; i <= w; i++)
      dot(x + i, y + Math.round((1 - abs(i) / w) ** 2 * (1.4 + 1.1 * sin(t * 3 + x)) + sin(t + x)), 0, 0);
  for (let x = 0; x < 256; x++) {
    const ridge =
      53 -
      8 * exp(-(((x - 95) / 20) ** 2)) -
      4 * exp(-(((x - 150) / 9) ** 2)) +
      0.7 * sin(x * 0.4) +
      0.4 * sin(x * 1.29);
    for (let y = floor(ridge); y <= 54; y++) {
      const nearer = 53 - 4 * exp(-(((x - 119) / 14) ** 2)) + 1.1 * sin(x * 0.17);
      dot(x, y, y > nearer ? 0 : 1, 0);
    }
  }
  oval(174, 29, 11, 11, 2, 0);
  oval(174, 28, 10, 10, 3, 0);
  for (let i = 0; i < 31; i++) {
    const x = (i * 97) % 251,
      y = 55 + ((i * 5 + ((i * i) % 13)) % 9);
    bar(x, y, 1 + ((i * 7) % 9), 1, x > 158 && x < 185 ? 3 : 1, 0);
  }
  shore = true;
  const bush = (x, y, w, h) => {
    oval(x, y, w, h, 1, 2);
    for (let i = -w; i <= w; i++) {
      const rim = y - Math.round(h * sqrt(1 - (i * i) / (w * w)));
      bar(x + i, rim, 1, 2 + ((x + i * 7 + y * 2) & 3), 3, 2);
    }
    bar(x - w + 2, y - 1 - h, w, 1, 3, 2);
    bar(x, y - h, w - 1, 1, 3, 2);
  };
  for (let i = 0; i < 2; i++) {
    const left = i === 0;
    for (let j = -12; j < (left ? 76 : 49); j++) {
      const x = left ? j : 255 - j,
        top = floor(44 + j * (left ? 0.18 : 0.28) + 1.5 * cos(j * 0.16) + sin(j * 0.69));
      const base = 60 - floor((j / 21) ** 2 * 0.23 + sin(j * 0.27) * 0.8 + cos(j * 0.41));
      for (let y = top; y <= base; y++)
        dot(
          x,
          y,
          y === base
            ? 2
            : y === base - 1
              ? 0
              : y < top + 1 ||
                  (y > base - 6 && 1.2 * sin(x * 0.4 + y * 0.25) + cos(x * 0.12 - y * 0.82) > 0.13)
                ? 3
                : 1,
          2,
        );
    }
  }
  for (const a of [
    [2, 37, 6, 4],
    [10, 42, 6, 5],
    [18, 45, 9, 5],
    [28, 42, 5, 4],
    [46, 46, 10, 7],
    [55, 49, 7, 4],
    [64, 52, 5, 4],
    [229, 51, 5, 5],
    [240, 47, 7, 6],
    [251, 44, 7, 5],
  ])
    bush(...a);
  // Clumps of swept fronds and bent trunks.
  for (const [x, y, h, bend] of [
    [8, 46, 23, 7],
    [27, 47, 14, -3],
    [250, 48, 21, -10],
    [226, 53, 15, 2],
  ]) {
    for (let j = 0; j <= h; j++)
      bar(x + Math.round(bend * (j / h) ** 2), y - j, j > h * 0.8 ? 1 : 2, 1, 1, 2);
    for (const [reach, bendY] of [
      [-13, 3],
      [-8, -4],
      [-5, 8],
      [6, -5],
      [12, 0],
      [9, 7],
    ]) {
      const dx = Math.round(reach * (0.58 + h / 52) + 1.4 * sin(x + reach));
      const dy = Math.round(bendY * (0.8 + h / 82) + 1.6 * cos(x + reach));
      for (let j = 0; j <= abs(dx); j++) {
        const f = j / abs(dx),
          u = x + bend + Math.sign(dx) * j,
          v = y - h + Math.round(dy * f - 14 * f * (1 - f));
        bar(u, v, 1, 2 + (j % 3 === 1 ? 1 : 0), 1, 2);
        if (j > 1 && j < abs(dx) - 1) dot(u, v, dy > 1 ? 1 : 3, 2);
      }
    }
  }
  // Lighthouse occupies two full columns of the warm palette.
  for (let y = 20; y < 51; y++) for (let x = 32; x < 48; x++) dot(x, y, y < 40 ? 1 : 0, 3);
  bar(39, 13, 1, 7, 0, 3);
  bar(40, 14, 5, 2, 2, 3);
  bar(40, 16, 2, 1, 2, 3);
  for (let j = 0; j < 5; j++) bar(39 - j, 18 + j, 2 + j * 2, 1, 2, 3);
  bar(34, 22, 12, 1, 0, 3);
  bar(36, 23, 8, 5, 3, 3);
  bar(41, 23, 2, 5, 0, 3);
  bar(33, 28, 14, 2, 0, 3);
  for (let y = 30; y < 50; y++) {
    const w = 4 + floor((y - 30) / 7);
    bar(40 - w, y, w * 2, 1, y >= 35 && y < 40 ? 2 : 3, 3);
    bar(39 + w, y, 1, 1, 1, 3);
  }
  bar(38, 31, 2, 3, 0, 3);
  bar(38, 44, 3, 6, 0, 3);
  bar(33, 50, 14, 1, 0, 3);
  for (const [x, y, w] of [
    [8, 49, 9],
    [15, 51, 6],
    [23, 47, 4],
    [27, 49, 4],
    [53, 51, 3],
    [246, 53, 9],
    [233, 54, 5],
    [219, 56, 3],
  ]) {
    for (let j = -w; j <= w; j++)
      bar(x + j, y - floor((1 - abs(j) / w) * 2 + sin(j * 2)), 1, 2 + (j & 1), 3, 2);
  }
  // A rotating beacon and glints stay in the existing palette tiles.
  const beam = Math.round(39 + 4.4 * cos(t));
  for (let x = 36; x < 44; x++) bar(x, 23, 1, 5, abs(x - beam) < 2 ? 3 : abs(x - beam) < 3 ? 1 : 0, 3);
  shore = false;
  for (let i = 0; i < 5; i++) {
    const y = 55 + 2 * i;
    bar(Math.round(171 + sin(t * 2 - i * 1.7) * 6), y, 4 + i, 1, 3, 0);
  }
  return { ink, pal };
}
export function ocean(f) {
  const t = f * Math.PI * 2,
    ink = new Uint8Array(61440),
    pal = new Uint8Array(960);
  const land = coast(t);
  ink.set(land.ink);
  pal.set(land.pal);
  const lum = new Float32Array(61440);
  for (let y = 64; y < 240; y++) {
    const d = (y - 64) / 176,
      z = 40 * Math.log(0.09 + d),
      q = sin(z * 0.52 - t),
      sh = sin(z * 1.73 + t * 2);
    for (let x = 0; x < 256; x++) {
      const u = (x - 105) / (0.8 + 0.56 * d);
      const v = sin(u * 0.085 + z * 0.53 + t),
        b = cos(u * 0.057 - z * 0.84 + v * 1.4 - t),
        c = sin(0.12 * u + z * 1.15 + 1.2 * b + t);
      const slope = 0.45 * v + 0.34 * b + 0.21 * c;
      const patch = sin(0.08 * u + z * 0.19 - t + 0.64 * b) + cos(0.043 * u - z * 0.4 + v + t);
      const ray = (x - 174 + 7 * q + 7 * sh + 10 * slope) / (5 + 18 * d);
      let l = 0.38 + 0.64 * d + 0.27 * patch + 0.24 * slope + 0.17 * sin(2.7 * z + v + b + t);
      l -= 0.56 * max(0, 1 - abs(x - 27) / 53) * sat(1 - 3 * d);
      l -= 0.55 * sat(1 - abs(x - 240) / 36) * sat(1 - 3.7 * d);
      // Ripples split the reflection into narrow shafts of light.
      l += exp(-ray * ray) * (0.2 + 2.6 * sat(0.14 + 0.54 * sh + 0.37 * q + 0.76 * slope));
      const p = (x - 128) * 0.115 + 1.05 * v + 0.58 * sin(x * 0.032 + t) + b * 0.55;
      const h = z * 0.42 + 0.49 * b + 0.45 * cos(z * 0.18 - u * 0.11 + t);
      const fold = abs(
        sin(p + h * 0.74) + sin(h * 1.44 - p * 0.26 + t) + 0.43 * cos(h * 0.71 + p * 0.38 + t),
      );
      const lace = sat(1 - fold * 2.32);
      l += sat((d - 0.22) * 1.47) * (0.56 * lace + 0.20 * sat(1 - fold * 1.26));
      const swell = surface(x, y, t);
      l += sat((d - 0.1) * 2) * (0.39 * swell + 0.86 * sat((swell - 0.92) * 3.5));
      lum[y * 256 + x] = sat(l / 4) * 4;
    }
  }
  // Separate short-lived specular stars along the reflected sun.
  for (const [x, y, phi] of [
    [180, 87, 0],
    [167, 104, 1.1],
    [186, 148, 2.7],
    [157, 169, 3.9],
    [182, 196, 5.3],
  ]) {
    const flash = sat(1 - 8 * (1 - cos(t + phi)));
    for (let j = -3; j <= 3; j++) {
      const sparkle = (3.25 * flash) / (1 + abs(j) * 0.47);
      lum[y * 256 + x + j] += sparkle;
      lum[(y + j) * 256 + x] += sparkle;
    }
  }
  for (let j = 256; j < 960; j++) {
    const x0 = (j % 32) * 8,
      y0 = (j >> 5) * 8;
    const bright = y0 >= 136 || (y0 >= 96 && abs(x0 - 174) < 28);
    pal[j] = bright ? 1 : 0;
    for (let k = 0; k < 64; k++) {
      const x = x0 + (k % 8),
        y = y0 + (k >> 3),
        adr = x + 256 * y,
        l = lum[adr];
      ink[adr] = tone(min(3, l), x, y);
    }
  }
  return { ink, pal };
}

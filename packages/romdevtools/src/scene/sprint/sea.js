// Water. Source coordinates are 256 x 192. The horizon is y=54.
// Ten water inks, three island inks and three warm accents.
export const palette = [
  0x071537, 0x102866, 0x153d91, 0x155aba, 0x137ece, 0x17a6dc, 0x49c8e8, 0x8fe9f8, 0xc7f7ff, 0xfffbee,
  0x075263, 0x139471, 0x8ad061, 0xffcb5a, 0xe95031, 0x852937,
];
const { sin, cos, abs, min, max, floor, hypot } = Math,
  tau = 2 * Math.PI;
function cloud(x, y, cx, cy, s) {
  const a = (x - cx) / s,
    b = (y - cy) / s;
  if (b > 1 || abs(a) > 31) return 0;
  const edge = min(
    a * a * 0.045 - 10,
    (a - 9) ** 2 * 0.1 - 6,
    (a + 11) ** 2 * 0.095 - 7,
    (a - 16) ** 2 * 0.13 - 3,
    (a + 20) ** 2 * 0.09 - 2,
  );
  return b < edge ? 0 : b < edge + 2.2 ? 9 : b < -1 ? 8 : 7;
}
function palm(x, y, a, b, h, d) {
  const t = (b - y) / h;
  if (t >= 0 && t <= 1 && abs(x - a - d * t * t) < 1.25 - t * 0.6) return 0;
  const u = ((x - a - d) * 16) / h,
    v = ((y - b + h) * 16) / h;
  if (abs(u) > 13 || abs(v) > 9) return -1;
  for (const [w, k] of [
    [-11, 0.4],
    [12, 0.32],
    [-6, -1],
    [5, -1.3],
    [8, 1.3],
    [-8, 1.1],
  ]) {
    const f = u / w;
    if (f < 0 || f > 1) continue;
    const dy = v - f * k * 6 + 13 * f * (1 - f);
    if (abs(dy) < 0.55 + sin(f * 3) * 1.1 && !(dy > 0.35 && floor(u * 1.3) % 3 === 0))
      return dy < 0 ? 11 : 10;
  }
  return -1;
}
function coast(x, y) {
  let c = 4 + floor(y / 13);
  const r = hypot(x - 171, y - 28);
  if (r < 12) c = 9;
  else if (r < 27 && y > 5) c = max(c, 6 + (r < 18));
  c =
    cloud(x, y, 56, 21, 1.28) ||
    cloud(x, y, 129, 35, 0.83) ||
    cloud(x, y, 222, 12, 1.2) ||
    cloud(x, y, 3, 10, 0.71) ||
    c;
  if (y === 36 && x > 150 && x < 179) c = 8;
  for (const [a, b, s] of [
    [93, 20, 1],
    [101, 16, 0.67],
    [113, 22, 0.52],
  ]) {
    const u = abs(x - a) / s;
    if (u < 4 && abs(y - b - (u - 1) * (u - 1) * 0.28) < 0.66) c = 1;
  }
  if (y > 48 - 7 * cos(x * 0.042) - 3 * sin(x * 0.13) - abs(sin(x * 0.32)) && y < 54) c = 5;
  if (y > 52 - 3 * cos(x * 0.074) - 2 * sin(x * 0.14) && y < 54) c = 3;
  if (y >= 53) c = y === 53 ? 7 : 3;
  return foreground(x, y, c);
}
export function foreground(x, y, c = -1) {
  if (x < 89 && y > 60) return c;
  if (x < 81) {
    const u = abs(x - 42);
    if (y >= 11 && y <= 15 && u < y - 10) c = 14;
    if (y >= 15 && y <= 22 && u <= 3) c = y === 15 || y >= 21 || u === 3 ? 0 : 13;
    if (y === 21 && u < 6) c = 0;
    if (y >= 22 && y < 49 && u < 2.7 + (y - 22) * 0.095) c = x > 43 ? 6 : y >= 28 && y < 34 ? 14 : 9;
    if (y >= 38 && y <= 48 && x >= 47 && x <= 59 && y >= 38 + abs(x - 53) * 0.6)
      c = y < 43 ? 14 : x < 51 ? 6 : 9;
    if (y >= 40 && y <= 44 && x === 41) c = 1;
    for (const p of [
      [14, 51, 22, 5],
      [26, 49, 15, -2],
      [6, 53, 13, -4],
    ]) {
      const k = palm(x, y, ...p);
      if (k >= 0) c = k;
    }
  } else if (x > 199) {
    for (const p of [
      [246, 54, 30, -9],
      [223, 54, 14, 3],
      [253, 56, 18, 3],
    ]) {
      const k = palm(x, y, ...p);
      if (k >= 0) c = k;
    }
  }
  const h =
    x < 90
      ? 42 + x * 0.17 + sin(x * 0.26) * 1.4 + sin(x * 1.7) * 0.6
      : 45 + (256 - x) * 0.29 + sin(x * 0.41);
  if (h < 56 && y >= h && y <= 58 - 0.0007 * (x - 30) ** 2 * (x < 90) + sin(x * 0.12)) {
    c = y < h + 1.2 ? 12 : y < h + 4 + sin(x * 0.81) ? 11 : y < 54 ? 10 : y < 56 ? 1 : 13;
  }
  return c;
}
const sky = Uint8Array.from({ length: 256 * 60 }, (_, i) => coast(i % 256, i >> 8));
export function sea(w = 256, h = 192, phase = 0) {
  const t = phase * tau,
    buf = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    const y = floor((j * 192) / h),
      d = (y - 54) / 138;
    if (y < 54) {
      for (let i = 0; i < w; i++) buf[j * w + i] = sky[y * 256 + floor((i * 256) / w)];
      continue;
    }
    const z = 46 * Math.log(0.13 + d),
      q = sin(z + t * 2),
      k = cos(z * 0.54 - t);
    for (let i = 0; i < w; i++) {
      const x = (i * 256) / w;
      if (y < 59 && sky[256 * y + floor(x)] !== 3) {
        buf[j * w + i] = sky[256 * y + floor(x)];
        continue;
      }
      const u = (x - 128) / (0.87 + d * 0.53) + 125;
      const swell =
        1.3 * sin(u * 0.054 + z * 0.28 + t) +
        0.92 * cos(z * 0.32 - u * 0.019 - t) +
        0.44 * sin(z * 1.36 + u * 0.13 + t);
      const depth = z + swell;
      const a = sin(depth * 0.75 + u * 0.074 + 1.2 * k + t),
        b = cos(depth * 0.4 - u * 0.097 + 1.32 * q - t),
        c = sin(depth * 1.68 + u * 0.038 + b * 2 + t * 2);
      const v = 0.52 * a + 0.45 * b + 0.34 * c + 0.22 * sin(x * 0.31 + depth * 2.43 + a + t * 3);
      let l = 2.7 + d * 3.5 + 0.55 * v;
      const glitter = abs(x - 171 + 10 * q + (7 + 13 * d) * v + 5 * c);
      l += max(0, 1 - glitter / (10 + d * 29)) * (1.7 + 2.9 * max(0, a + c + 0.1));
      if (d < 0.32 && (x < 70 + 7 * v || x > 214 + 10 * c)) l -= (0.32 - d) * 4;
      const ridge = abs(
        sin(depth * 0.57 + u * 0.12 + 1.3 * a - t) + cos(depth * 0.72 - u * 0.072 + b + t) + 0.6 * c,
      );
      l += max(0, 1 - ridge * 4) * max(0, d - 0.17) * 3;
      if (v > 1.16) l += 1.2;
      buf[j * w + i] = max(1, min(9, floor(l + 0.46 + 0.13 * sin(i * 83 + j * 31 + i * j * 173))));
    }
  }
  return buf;
}

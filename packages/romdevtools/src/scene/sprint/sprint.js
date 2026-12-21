import { font } from './art.js';
import { riderSprite } from './slalom.js';
export function meter(write) {
  // Gate count, lap and four illuminated power segments.
  for (const [n, c] of [...'0123456789123L'].entries())
    write(
      14 + n,
      Uint8Array.from({ length: 64 }, (_, i) => {
        const x = i & 7,
          y = i >> 3;
        return y > 0 && y < 6 && x >= 1 && x < 7 && font[c][y - 1] & (4 >> ((x - 1) >> 1))
          ? n === 13
            ? 13
            : 9
          : 1;
      }),
    );
  // The denominator shares a cell with its slash, leaving the OAM budget intact.
  write(
    28,
    Uint8Array.from({ length: 64 }, (_, i) => {
      const x = i & 7,
        y = (i >> 3) - 1;
      if (y < 0 || y >= 5) return 1;
      return (x < 4 ? font['/'][y] & (4 >> x) : font[9][y] & (4 >> (x - 4))) ? 13 : 1;
    }),
  );
  for (let n = 0; n < 2; n++)
    write(
      29 + n,
      Uint8Array.from({ length: 64 }, (_, i) => {
        const x = (i & 7) + ((i >> 3) >> 1);
        return x < 3 || x > 9 ? 0 : x === 3 || x === 9 || i < 8 || i >= 56 ? 1 : n ? 13 : 5;
      }),
    );
}
export function model(n, w, h) {
  return riderSprite([3, 4, 6, 5, 3, 1, 0, 2][n & 7] + (n & 8), w, h).map(
    (c) => [0, 1, n >= 32 ? 12 : 14, 9][c],
  );
}
// Hardware mirror flags create opposite gate, vertical reflection and finish icons.
export function marker(x, y, n) {
  if (n === 31) return Math.abs(x - y) < 3 && y < 20 ? 9 : 0;
  if (n === 30) {
    const r = Math.hypot(x, y),
      edge = Math.min(x, y) + 0.48 * Math.max(x, y);
    if (edge < 11) return edge > 9 ? 9 : edge < 5 ? 9 : 13;
    if (r > 24 && r < 28) return r > 26 ? 15 : 13;
    if (r > 30 && r < 37 && Math.abs(x - y) < 1.8) return 9;
    return 0;
  }
  x *= 0.625;
  let k = 0.32 + n * 0.024,
    dx = Math.abs(x / k - 37),
    dy = y / k;
  const u = x / k;
  // A beveled floating launch pad. Hull paint, twin white rails and gold inset.
  if (u <= 25 && dy <= 11) {
    if (u + dy > 34) return 0;
    if (dy > 9.5 || u > 23) return 1;
    if (dy > 8 || u > 20.5) return 9;
    let edge = dy + 0.41 * u;
    return edge < 3.8 ? 13 : edge < 5.8 ? 15 : edge < 8 ? 9 : 14;
  }
  if (dx < 8.2 - dy * 0.12 && dy < 21 && dx + dy < 24) {
    if (dx > 6.8 - dy * 0.12 || dy > 19) return 1;
    if (dy < 2 || (dy > 9 && dy < 13) || dy > 17) return 9;
    return u < 34 ? 13 : u > 39 ? 15 : 14;
  }
  return 0;
}

// Only mirror horizontally. The far lip sits above the foreshortened
// deck and the flotation collars cast a shadow below the waterline.
export function deck(x, y, n) {
  if (n >= 60) return marker(x, y < 0 ? -1 - y : y, n >> 1);
  const scale = 0.24 + 0.76 * (n / 59) ** 1.35;
  const u = (x + 0.5) / scale, v = (y + 0.5) / scale;
  const width = 34 + (v + 17) * 0.32;
  if (v >= -17 && v <= 10 && u <= width) {
    if (v < -15.5 || u > width - 1.4 || v > 8) return 1;
    if (v < -13 || u > width - 4) return 9;
    if (u > width - 7 || v > 5) return 13;
    if (u > width - 9) return 15;
    const chevron = v - u * 0.46;
    if (u < 23 && chevron > -12 && chevron < -6) return 9;
    if (u < 23 && chevron > -6 && chevron < -3) return 13;
    return v > 2 || chevron < -12 ? 15 : 14;
  }
  const d = u - 55;
  if (v >= -29 && v <= 8 && Math.abs(d) < 7 - 0.007 * (v + 10) ** 2) {
    if (v < -27 || v > 6 || Math.abs(d) > 5.5) return 1;
    if (v < -24 || (v > -16 && v < -9) || (v > -4 && v < 0)) return 9;
    return d < -2 ? 13 : d > 3 ? 15 : 14;
  }
  if (v >= 8 && v < 14 && u < 44 - (v - 8) * 0.6) return v < 12 ? 2 : 5;
  if (v >= 6 && v < 11 && Math.abs(d) < 10 - Math.abs(v - 8)) return v < 8 ? 9 : 4;
  return 0;
}

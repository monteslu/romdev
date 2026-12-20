// Breakwater Bay, two opposed halves. In the second half every tangent
// reverses, closing the circuit exactly. Heading is measured in turns.
import { horizon } from './gba-sky.js';
const { floor, round, sin, cos, PI, min, max } = Math;
const turns = [0, 0, -16, 14, 4, 32, 64];
export function heading(s) {
  const h = floor(s / 6),
    i = floor(s) - 6 * h,
    t = s - floor(s);
  return (64 * h + turns[i] + (turns[i + 1] - turns[i]) * t * t * (3 - 2 * t)) / 128;
}
// Integrate the tangent to project the next gate around the bend.
export function courseView(s) {
  const a = heading(s),
    points = [];
  let u = 0,
    z = 0;
  for (let i = 1; i <= 112; i++) {
    const b = 2 * PI * (heading(s + (i - 0.5) / 64) - a);
    u += sin(b) / 64;
    z += cos(b) / 64;
    if (i % 16 === 0) points.push([u, z]);
  }
  return { a, points };
}
export function track(steps) {
  const direction = viewTable(128, steps);
  const force = direction.map((a, i) => {
    const next = direction[(i + 1) % direction.length];
    return ((next - a + 64) & 127) - 64;
  });
  // The gate approaches the centerline at crossing.
  const lead = direction.map((a, i) =>
    round(courseView(i / steps).points[2][0] * 82 * min(1, 3 * (1 - (i % steps) / steps))),
  );
  return { direction, force, lead };
}
const strip = horizon();
export function skyPixel(x, y) {
  const i = floor(x * 1024) & 1023,
    j = min(44, floor(y * 45));
  let c = strip[j * 1280 + i];
  if (c >= 16 && Math.abs(i - 160) < 16 && Math.abs(j - 22) < 13) {
    const r = Math.hypot(i - 160, (j - 22) * 1.45);
    if (r < 10) c = 47;
    else if (c === 47) c = 37;
  }
  if (c < 16) return c;
  return min(9, max(3, round(3 + (c - 16) * 0.195)));
}
export function viewTable(n, steps) {
  return Array.from({ length: 12 * steps }, (_, i) => ((round(n * heading(i / steps)) % n) + n) % n);
}
export function horizonView(pixels, w, h, angle) {
  const rows = Math.round(h * 0.29);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < w; x++) pixels[y * w + x] = skyPixel(angle + (x / w) * 0.237, y / rows);
  return pixels;
}

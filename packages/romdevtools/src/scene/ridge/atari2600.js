import { hollow6502 } from "./fox6502.js";
import { readFileSync } from "node:fs";
import { terrain, forest, heights } from "./orchard.js";
const { sin, cos, round, abs, max, min } = Math;

// Perspective depth along the camera axis. The walkable disk fits the screen
// at every heading. Bake depth and visibility once for each 3F view.
function landscape(angle) {
  const c = cos(angle),
    s = sin(angle);
  const lift = sin(angle / 2) ** 4;
  const zoom = (v) => 30 / (30 - v * (1 - lift * 0.45));
  // The TIA cannot scroll past either edge. Open up the centre of the
  // playfield while keeping the walkable rim inside the sprite margins.
  const Y = (v, h) => {
    const t = ((1.68 + 0.18 * lift) * v) / (1 - v / 110) - h * (3.08 - lift) * zoom(v);
    return 54 - lift * 3 + 1.36 * t / Math.sqrt(1 + 0.0011 * t * t);
  };
  const X = (u, v) => {
    const t = u * zoom(v);
    return 20 + 1.62 * t / Math.sqrt(1 + 0.0057 * t * t);
  };
  const tones = new Float32Array(40 * 84);
  const depth = new Float32Array(40 * 84).fill(-100);
  for (let x = 0; x < 40; x++) {
    const az = angle - (x - 19.5) * 0.068;
    const peak =
      15 +
      3 * sin(az * 4 + sin(az * 3)) +
      2.4 * sin(az * 10 + 0.65) +
      sin(az * 22);
    const far = 20 + 3 * cos(az * 5) + 1.7 * sin(az * 17);
    for (let y = 0; y < 84; y++) {
      const sun =
        (Math.sin((az + 0.72) / 2) * 26) ** 2 + ((y - 6) / 2.45) ** 2 < 5.3;
      tones[y * 40 + x] =
        y < 11 ? (sun ? 3 : 0) : y >= far ? 3 : y >= peak ? 0 : 3;
    }
  }
  // Sweep the original height field toward the viewer. Store a depth for
  // each sample so a nearer ridge can hide both trunks and actors.
  for (let j = -342; j <= 275; j++) {
    const v = j / 16,
      scale = zoom(v);
    for (let col = 0; col < 40; col++) {
      const screen = col - 19.5;
      const u = screen / (scale * Math.sqrt(1.62 ** 2 - 0.0057 * screen ** 2));
      const x = c * u + s * v,
        z = c * v - s * u;
      const h = terrain(x, z);
      const row = round(Y(v, h));
      if (row >= 84 || row < 23) continue;
      if (v < -14 && !h) continue;
      let light = 0;
      if (h > 0) {
        const dx = terrain(x + 0.42, z) - terrain(x - 0.42, z);
        const dz = terrain(x, z + 0.42) - terrain(x, z - 0.42);
        light = 2.45 + 1.56 * dx - 1.05 * dz + 0.13 * h;
        for (const [tx, tz, r] of forest) {
          const a = x - tx - r * 0.85,
            b = z - tz - r * 0.6;
          if (a * a + b * b < r * r * 0.72) light -= 2.9;
        }
        light = light < -0.15 ? 0 : light < 0.42 ? 1 : 3;
      } else if (sin(z * 3.6 + x + sin(x * 2)) + 0.5 * cos(x * 1.1 - z) > 1.39)
        light = 1;
      for (let y = max(0, row); y <= min(83, row + 1); y++) {
        depth[40 * y + col] = v;
        tones[40 * y + col] = light;
      }
    }
  }
  const floor = tones.slice();
  for (let i = 880; i < tones.length - 40; i++) {
    if (
      i % 40 &&
      i % 40 < 39 &&
      !floor[i] &&
      floor[i - 1] === 3 &&
      floor[i + 1] === 3 &&
      depth[i] < 0
    )
      tones[i] = 1;
  }
  for (const [x, z, r, h] of forest) {
    if (x * x + z * z > 213) continue;
    const u = c * x - s * z,
      v = s * x + c * z;
    const base = Y(v, h),
      mid = X(u, v),
      radius = 0.58 * (X(u + r, v) - X(u - r, v));
    const top = max(21, base - radius * 6.1);
    for (let y = max(0, round(top)); y <= min(83, round(base)); y++) {
      const t = (y - top) / (base - top);
      const w =
        t > 0.76 ? 0.55 : radius * (0.02 + 0.49 * t + 0.68 * ((t * 3.94) % 1));
      for (let col = 0; col < 40; col++) {
        const k = y * 40 + col,
          dx = col + 0.5 - mid;
        if (abs(dx) > w || depth[k] > v + 0.28) continue;
        if (y < 21) continue;
        depth[k] = v + 0.28;
        tones[k] = t < 0.76 && dx < -0.73 * w && t > 0.24 ? 1 : 0;
      }
    }
  }
  const project = Array.from(heights, (h, i) => {
    if (h === 255) return null;
    const x = (i % 32) - 16,
      z = (i >> 5) - 16,
      v = s * x + c * z;
    const px = X(c * x - s * z, v),
      py = Y(v, h / 12);
    let mask = 0;
    for (let bit = 0; bit < 8; bit++) {
      // Require foreground coverage across most of the actor. A single
      // thin branch crossing the centre must not split the sprite in half.
      const row = 2 * round(py / 2) - 2 * bit - 1;
      let cover = 0;
      for (const dx of [-1, 0, 1]) {
        const col = Math.floor(px + dx * (v < -4 ? 0.56 : 1.07));
        if (col < 0 || col >= 40) continue;
        for (let dy = -1; dy <= 1; dy++)
          if (depth[(row + dy) * 40 + col] > v + 1.15) cover++;
      }
      if (cover >= 5) mask |= 1 << bit;
    }
    // The TIA can hide only whole player rows. Keep a continuous
    // silhouette above an occluding ridge instead of punching gaps.
    mask = (mask & ~(mask + 1)) & 255;
    const row = round(py / 2);
    if (row < 10 || row > 41)
      throw Error("Actor outside the display kernel: " + row);
    return { x: round(px * 4), y: row | (v < -4 ? 128 : v < 4 ? 64 : 0), mask };
  });
  return { project, tones };
}
export function makeProject({ foxHollow = false } = {}) {
  const image = Buffer.alloc(44 * 2048);
  for (let a = 0; a < 28; a++) {
    const { project, tones } = landscape((a * Math.PI) / 14);
    for (let y = 0; y < 84; y++) {
      for (let x = 0; x < 40; x++) {
        const bit = x % 20;
        const mask =
          bit < 4 ? 16 << bit : bit < 12 ? 128 >> (bit - 4) : 1 << (bit - 12);
        for (let plane = 0; plane < 2; plane++) {
          // Four 256-byte pages per heading. Each stores the six TIA
          // playfield registers in columns of 42 bytes for indexed reads.
          const strip = (x >= 20 ? 3 : 0) + (bit < 4 ? 0 : bit < 12 ? 1 : 2);
          const offset =
            a * 1024 + (2 * (y % 2) + plane) * 256 + strip * 42 + (y >> 1);
          if (tones[y * 40 + x] & (1 << plane)) image[offset] |= mask;
        }
      }
    }
    // Skip blocked cells. Each of the 667 walkable cells needs three bytes.
    // The shared pointer table maps the original grid index to a bank address.
    let cursor = 0;
    project.forEach((p, i) => {
      if (!p) return;
      if (cursor + 3 > 2048) throw Error("Projection bank overflow");
      image[43 * 2048 + i] = cursor & 255;
      image[43 * 2048 + 1024 + i] = 16 + (cursor >> 8);
      const offset = 2048 * (14 + a) + cursor;
      image[offset] = p.x;
      image[offset + 1] = p.y;
      image[offset + 2] = p.mask;
      cursor += 3;
    });
  }
  image.set(heights, 42 * 2048);

  const lines = ["    processor 6502", "    org 0"];
  for (let i = 0; i < image.length; i += 32)
    lines.push("    .byte " + image.subarray(i, i + 32).join(","));
  lines.push(hollow6502("atari2600", readFileSync(new URL("atari2600.asm", import.meta.url), "utf8"), foxHollow));
  return {
    files: {},
    asm: lines.join("\n"),
    ext: "bin",
    views: 28,
    controls:
      "Joystick moves, Fire jumps, Fire + Left/Right turns, Reset restarts. Only the nearest remaining crystal is shown.",
  };
}

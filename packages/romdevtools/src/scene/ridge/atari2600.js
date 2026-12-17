import { readFileSync } from "node:fs";
const sourceFile = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
import { view, heights } from "./world.js";
export function makeProject() {
  const image = Buffer.alloc(41 * 2048);
  for (let a = 0; a < 16; a++) {
    const { light, project } = view(a, 16);
    const shades = new Float32Array(40 * 84);
    for (let y = 0; y < 84; y++)
      for (let x = 0; x < 40; x++) {
        let s = 0,
          w = 0,
          n = 0;
        for (let j = -2; j <= 2; j++)
          for (let i = -4; i <= 4; i++) {
            const u = Math.round(((x + 0.5) * 768) / 40) + i,
              v = Math.round(((y + 0.5) * 512) / 84) + j;
            const b = light[v * 768 + u];
            if (b < 0) w -= b;
            else {
              s += b;
              n++;
            }
          }
        shades[y * 40 + x] = n >= 23 ? s / n : -w / (45 - n);
      }
    for (let y = 0; y < 84; y++)
      for (let x = 0; x < 40; x++) {
        const col = x;
        const b = shades[y * 40 + col];
        const bit = x % 20,
          mask = bit < 4 ? 16 << bit : bit < 12 ? 128 >> (bit - 4) : 1 << (bit - 12);
        const offset = a * 2048 + 256 * ((bit < 4 ? 0 : bit < 12 ? 1 : 2) + (x >= 20 ? 3 : 0)) + y;
        const jitter = Math.sin(col * 77.178 + y * 51.45) * 0.29;
        if (b > 1.5 + jitter) image[offset] |= mask;
        if (b > 0) image[offset + 84] |= mask;
        if (b > 3.25 + jitter) image[offset + 168] |= mask;
      }
    project.forEach((p, i) => {
      if (!p) return;
      const offset = 2048 * (16 + a);
      image[offset + i] = Math.min(255, Math.max(0, Math.round((p.x * 160) / 768)));
      image[offset + 1024 + i] = Math.round((p.y * 84) / 512);
      image[32 * 2048 + a * 1024 + i] = p.masks[1];
    });
  }
  image.set(heights, 40 * 2048);

  const lines = ["    processor 6502", "    org 0"];
  for (let i = 0; i < image.length; i += 32) lines.push("    .byte " + image.subarray(i, i + 32).join(","));
  lines.push(sourceFile("atari2600.asm"));
  return {
    files: {},
    asm: lines.join("\n"),
    ext: "bin",
    views: 16,
    controls:
      "Joystick moves, Fire jumps, Fire + Left/Right turns, Reset restarts. Only the nearest remaining crystal is shown.",
  };
}

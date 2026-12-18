import { makeProject as handheld } from "./gbc.js";
import { quantize } from "./ridge-tiles.js";
import { match, joinEdges } from "./fit.js";

// LCDC bit 4 selects $8000 or $9000 for tiles below 128. Indices
// 128–255 always select $8800. Leave $8000–80ff free for the actors.
function pack(tile, bytes, at) {
  for (let j = 0; j < 64; j++) {
    const shade = Math.min(3, Math.round(tile[j] / 16));
    for (let plane = 0; plane < 2; plane++)
      bytes[at + (j >> 3) * 2 + plane] |= ((shade >> plane) & 1) << (7 - (j & 7));
  }
}
export function makeProject(options) {
  const tiles = [];
  const shade = (v) => Math.max(0, Math.min(3, Math.round(v / 16)));
  return handheld(options, {
    add(light) {
      for (let y = 0; y < 192; y += 8)
        for (let x = 0; x < 256; x += 8) {
          const t = new Uint8Array(64);
          for (let j = 0; j < 64; j++) {
            const start = Math.floor(((y + (j >> 3)) * 512) / 192) * 768 + (x + (j & 7)) * 3;
            let wet = 0,
              w = 0,
              land = 0;
            for (let a = 0; a < 3; a++)
              for (let b = 0; b < 3; b++) {
                const l = light[start + a * 768 + b];
                if (l < 0) {
                  wet++;
                  w -= l;
                } else land += l;
              }
            // Dark channels, silver ripples, and a narrow bright bank.
            const v =
              wet >= 5
                ? Math.min(3, 4.15 - (1.22 * w) / wet)
                : Math.max(0, 2.85 - (0.66 * land) / (9 - wet) - 0.22 * wet);
            const q = Math.round(16 * v);
            t[j] = Math.round((q + 3 * 16 * shade(q)) / 4);
          }
          tiles.push(t);
        }
    },
    encode(data) {
      const patterns = Buffer.alloc(2048);
      const shared = quantize(tiles, 128).map((t) => t.map((v) => 16 * shade(v)));
      shared.forEach((t, i) => pack(t, patterns, i * 16));
      for (let n = 0; n < 64; n++) {
        const frame = tiles.slice(n * 768, n * 768 + 768),
          base = n * 16384;
        const stat = frame.map((t) => match(t, shared)),
          table = shared.slice();
        // Greedily fit the worst represented contour. A chosen pattern
        // also replaces every other tile it represents more accurately.
        for (let k = 0; k < 112; k++) {
          let worst = 0;
          for (let i = 1; i < 768; i++) if (stat[i].error > stat[worst].error) worst = i;
          const t = frame[worst].map((v) => 16 * shade(v));
          table.push(t);
          pack(t, data, base + 768 + k * 16);
          for (let i = 0; i < 768; i++) {
            const hit = match(frame[i], [t], stat[i].error);
            if (hit.id === 0) stat[i] = { id: k + 128, error: hit.error };
          }
        }
        stat.forEach(({ id }, i) => (frame[i].id = id));
        joinEdges(frame, table, 32);
        frame.forEach(({ id }, i) => (data[base + i] = id < 128 ? 128 + id : id - 112));
      }
      return patterns;
    },
  });
}

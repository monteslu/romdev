import { shore } from './coast.js';
// One vertical strip spans eight low-resolution pixels. Bake the texture
// directly into the destination plane layout to avoid per-pixel writes.
export function inlet(kind) {
  const { points, data } = shore();
  const colors = [0, 1, 2, 10, 15, 15, 13, 13, 13, 9, 10, 10, 11, 11, 12, 12];
  const levels = [0, 1, 2, 3, 4, 5, 8, 11, 13, 15, 1, 3, 6, 8, 10, 12];
  const buf = Buffer.alloc(64 * 64 * (kind === 'color' ? 8 : 4));
  for (let k = 0; k < 64; k++) {
    // Continuous beach, bluff and headland samples, sixteen strips apiece.
    const seg = [93, 170, 265, 446][k >> 4];
    for (let j = 0; j < 64; j++)
      for (let x = 0; x < 8; x++) {
        const u = (k & 15) * 8 + x;
        const idx = data[(seg * 16 + (u >> 1)) * 128 + j * 2] - 240;
        const i = 64 * k + j;
        if (kind === 'color') buf[i * 8 + x] = colors[idx];
        else if (kind === 'mono') {
          for (let dy = 0; dy < 2; dy++)
            for (let dx = 0; dx < 2; dx++) {
              const p = x * 2 + dx;
              const threshold = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5][
                (p & 3) + 4 * (2 * (j & 1) + dy)
              ];
              if (levels[idx] <= threshold) buf[i * 4 + dy * 2 + (p >> 3)] |= 128 >> (p & 7);
            }
        } else for (let b = 0; b < 4; b++) buf[i * 4 + b] |= ((colors[idx] >> b) & 1) << (7 - x);
      }
  }
  return {
    buf,
    defs: 'static const short shorePoints[][3]={' + points.map((p) => '{' + p + '}').join(',') + '};\n',
  };
}

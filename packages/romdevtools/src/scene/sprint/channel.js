import { quantize } from './ridge-tiles.js';
// Bake the upper field of a Sprint view. Rays through the water plane
// intersect irregular headlands. Distance sets apparent cliff and surf height.
import { heading, skyPixel } from './bay.js';
const { sin, cos, round, min, max, PI } = Math;
const tau = 2 * PI;
export function channel(buf, w, h, phase, rows, azimuth = heading(phase * 12), camera = null) {
  if (rows > h || buf.length !== w * h) throw Error('Invalid shoreline bounds');
  const skyline = round(rows * (camera ? 0.40 - camera.lift * 0.075 : 0.426 + 0.024 * sin(6 * tau * phase)));
  const t = tau * phase;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < w; x++) {
      buf[y * w + x] =
        y < skyline
          ? skyPixel(azimuth + (x / w) * 0.237, y / skyline)
          : y < skyline + 2
            ? 5
            : sin((x + w * phase) * 0.083 + y * 2.34) + sin(y * 4.2 - x * 0.061 + phase * 19) > 1.43
              ? 5
              : 3;
    }
  // Advect rock, sand and foliage detail along each bank in course space.
  for (const side of [-1, 1]) {
    const edge = side < 0 ? 0 : w - 1;
    const lead = heading(phase * 12 + 0.46) - heading(phase * 12);
    const bend = max(-0.23, min(0.23, lead * 1.8));
    let previous = -1;
    for (let j = 0; j < w; j++) {
      const x = edge - side * j,
        ray = 0.5 - j / w;
      const width = 0.76 + 0.18 * sin(t * 3 + side * 2.1) + 0.07 * cos(7 * t - side);
      let depth = (ray - side * bend) / max(0.3, width - 2 * side * bend);
      if (depth <= 0) break;
      const a = t + min(1.2, 0.13 / (depth + 0.06));
      const bluff = 0.5 + 0.27 * cos(4 * a + side * 2) + 0.2 * sin(9 * a - side) + 0.13 * sin(19 * a);
      const jag = sin(a * 39 + side) + 0.48 * sin(a * 91) + 0.24 * sin(a * 193);
      depth *= 1 + 0.1 * jag;
      // In the chase view the beaches wrap around the outer edge of
      // the frame. Looking down from a jump reveals more water.
      if (camera) depth *= 1.12 - camera.lift * 0.19;
      else {
        // The inside bank rushes past during a carve. Compress only the
        // closest part so the beach doesn't flatten along the raster split.
        depth *= 1.17 + 0.09 * sin(t * 5 + side);
      }
      const reach = depth * 1.22;
      const foot = min(rows - 3, round(skyline + (rows - skyline) *
        (reach > 0.8 ? 0.8 + 0.18 * Math.tanh((reach - 0.8) / 0.18) : reach)));
      if (camera) camera.edge[x] = Math.max(camera.edge[x], foot);
      const high = max(1, depth * rows * (0.31 + bluff * 0.78) * (camera ? 0.94 - camera.lift * 0.25 : 0.89));
      const top = round(foot - high * (1 + 0.065 * jag + 0.028 * sin(a * 324)));
      const sand = max(1, round((1 - bluff) * high * (camera ? 0.28 : 0.36)));
      for (let y = max(0, top); y <= foot; y++) {
        const z = (foot - y) / high;
        const crease = cos(a * 81 + z * 2) + 0.34 * sin(a * 144 - z * 3) + 0.33 * sin(15 * z + sin(a * 33));
        const fissure = camera ? 0.55 * sin(z * 15 + a * 53 + 1.7 * sin(a * 19)) +
          0.37 * cos(z * 29 - a * 31 + 1.3 * cos(a * 73)) :
          0.5 * sin(z * 12 + a * 42 + 1.5 * sin(a * 11)) + 0.32 * cos(z * 21 - a * 35);
        let c;
        if (y > foot - sand) c = y == foot ? 9 : 13;
        else if (z > 0.74 + 0.07 * sin(a * 52)) c = crease + 0.8 * jag > 0.7 ? 12 : crease > -0.6 ? 11 : 10;
        else c = crease + jag * 0.43 + fissure > 0.85 ? 12 : crease + fissure > -0.02 ? 11 : 10;
        buf[y * w + x] = c;
      }
      if (foot + 1 < rows) buf[(foot + 1) * w + x] = previous !== foot ? 8 : 6;
      if (!camera) {
        // Break the reflected cliff into rippled strips below its own
        // waterline. Fade the reflection out before the independent sea.
        const span = min(rows - foot - 1, round(high * 0.48));
        for (let k = 2; k <= span; k++) {
          const y = foot + k;
          const wash = sin(y * 1.43 + x * 0.13 + t * 5) + 0.56 * sin(y * 2.3 - x * 0.04 + t * 7);
          if (wash < k / span - 1) continue;
          buf[y * w + x] = k < 4 && wash > 0.76 ? 8 :
            wash > 0.95 ? 5 : k * 2 < span && bluff > 0.38 ? 2 : 4;
        }
      }
      previous = foot;
    }
  }
  return buf;
}

export function panorama(count, cap, cols, snes = false) {
  const tiles = [],
    width = cols * 8,
    rows = 12;
  for (let i = 0; i < count; i++) {
    const buf = channel(new Uint8Array(width * 96), width, 96, i / count, 96);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const tile = Uint8Array.from(
          { length: 64 },
          (_, k) => buf[(8 * y + (k >> 3)) * width + x * 8 + (k & 7)],
        );
        tiles.push(tile);
      }
  }
  const dict = quantize(tiles, cap);
  const map = Buffer.alloc(count * (snes ? 1024 : 1536));
  tiles.forEach((tile, i) => {
    if (snes) {
      // The bottom four panorama rows contain water. Keep them behind
      // high-priority BG2 so the distant gate clears the horizon.
      const cell = i % (cols * rows);
      map.writeUInt16LE((cell < 8 * cols ? 0x2000 : 0) | tile.id,
        Math.floor(i / (cols * rows)) * 1024 + cell * 2);
    } else map.writeUInt16BE(960 + tile.id, Math.floor(i / cols) * 128 + (i % cols) * 2);
  });
  return { dict, map };
}

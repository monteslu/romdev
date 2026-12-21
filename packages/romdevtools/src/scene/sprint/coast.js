// Two irregular banks following the world-space circuit. Texture columns run
// from the swash line up through the cliff face and the wind-cut canopy.
import course from './atoll.json' with { type: 'json' };
const { sin, cos, round, min, max, floor } = Math;
export const rock = [
  0x132144, 0x283359, 0x484060, 0x724a54, 0x955d4e, 0xc77952, 0xec9f63, 0xffc681, 0xffe599, 0xfff5ce,
  0x05374b, 0x046451, 0x158543, 0x4eb846, 0xa4df52, 0xe3fc88,
];
export function shore() {
  const data = Buffer.alloc(512 * 16 * 64 * 2);
  const points = [];
  for (let side of [-1, 1])
    for (let [i, [x, z, dir]] of course.track.entries()) {
      const a = (dir * Math.PI) / 128,
        b = (i * Math.PI) / 128 + side * 1.7;
      const cliff = max(
        0,
        min(1, 0.48 + 0.49 * sin(3 * b + 1.6) + 0.38 * sin(7 * b + 1.3) + 0.15 * cos(14 * b)),
      );
      const reach = max(155, round(177 + 115 * (1 - cliff) + 27 * sin(b * 5) + 16 * sin(b * 21)));
      const height = round(35 + cliff * (113 + 32 * sin(b * 12) + 10 * sin(b * 39)) + 9 * cos(b * 26));
      points.push([round(x - side * reach * sin(a)), round(z + side * reach * cos(a)), height]);
      for (let u = 0; u < 32; u++) {
        const s = (side === 1 ? 8192 : 0) + i * 32 + u;
        const wall = sin(s * 0.063) + 0.53 * sin(s * 0.219 + 2) + 0.23 * cos(s * 0.61);
        const sand = round((1 - cliff) * 23 + 2 + wall * 1.8);
        const green = round(44 + 5 * sin(s * 0.077) + 3 * cos(s * 0.31) + wall);
        const sun = cos(a - 1.2) * side * 1.4 + wall * 1.6;
        for (let y = 0; y < 64; y++) {
          const v = y + 2 * sin(s * 0.04 + y * 0.08) + sin(s * 0.183);
          const chip = sin(s * 1.38 + y * 0.41) + cos(s * 0.22 + y * 1.21) + sin(s * 0.422 - y * 0.74);
          let idx;
          if (y < sand) idx = y < 2 ? 6 : y < 5 ? 7 : chip > 1.9 ? 9 : 8;
          else if (y >= green || (!cliff && y > sand + 3)) {
            const leaves =
              sin(s * 0.355 + y * 0.214) + cos(s * 0.12 - y * 0.362) + chip * 0.44 + sun * 0.22;
            idx = 10 + min(5, max(0, floor(1 + (y - green) * 0.165 + leaves)));
          } else {
            const layer = sin(v * 0.55 + sin(s * 0.033)) + 0.35 * sin(v * 1.61);
            const fissure = sin(s * 0.19 + v * 0.067 + chip * 0.12);
            idx = min(
              7,
              max(
                0,
                floor(
                  3.6 +
                    sun +
                    layer +
                    chip * 0.27 +
                    (fissure < -0.85 ? -2 : 0) -
                    (y < sand + 4 || y > green - 3 ? 2 : 0),
                ),
              ),
            );
          }
          data[(s >> 1) * 128 + 2 * y + (u & 1)] = 240 + idx;
        }
      }
    }
  return { data, points };
}

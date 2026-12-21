import { panorama } from './channel.js';
import { track } from './bay.js';
import { source } from './common.js';
import { meter, deck, model } from './sprint.js';
import { colors, waves, crest, wake, stroke } from './genesis-bay.js';
const store = (buf, at, p) => {
  for (let i = 0; i < 64; i += 2) buf[at + (i >> 1)] = p[i] * 16 + p[i + 1];
};
export function makeProject() {
  // Bake the ballistic paths. Avoid division on the 68000 during
  // touchdown when the gate and wake are competing for VBlank time.
  const spray = Array.from({ length: 24 * 6 }, (_, i) => {
    const j = i % 6,
      t = Math.min(20, Math.max(0, ((i / 6) | 0) - (j >> 1)));
    return [(j & 1 ? 1 : -1) * (7 + ((t * (5 + j)) >> 2)), (t * (20 - t) * (4 + ((j * 3) % 5))) >> 4];
  }).flat();
  const { dict, map } = panorama(128, 320, 40),
    course = track(60);
  const world = Buffer.alloc(54 * 32768),
    actors = Buffer.alloc(60160 + 3 * 32 * 3072 + 4096 + 992);
  map.copy(world, 48 * 32768);
  dict.forEach((p, j) => store(actors, 128 + j * 32, p));
  colors.forEach((v, i) =>
    actors.writeUInt16BE(((v >> 20) & 14) | ((v >> 8) & 224) | ((v << 4) & 3584), i * 2),
  );
  const { frames, common } = waves();
  common.forEach((p, j) => store(actors, 34944 + j * 32, p));
  for (let n = 0; n < 48; n++) {
    const frame = frames[n],
      b = world.subarray(n * 32768);

    frame.moving.forEach((p, j) => store(b, j * 32, p));
    for (let j = 0; j < 1200; j++) {
      const id = frame[j].id;
      const entry = j < 320 ? 960 + j : 0x2000 + (id < 150 ? (n & 1) * 150 + id : id);
      b.writeUInt16BE(entry, 15360 + 128 * Math.floor(j / 40) + 2 * (j % 40));
    }
  }
  for (let frame = 0; frame < 16; frame++)
    for (let j = 0; j < 8; j++)
      store(
        actors,
        56064 + frame * 256 + j * 32,
        Uint8Array.from({ length: 64 }, (_, i) =>
          wake(frame, 8 * (j >> 1) + (i & 7), 8 * (j & 1) + (i >> 3)),
        ),
      );
  for (let frame = 0; frame < 16; frame++)
    for (let j = 0; j < 8; j++)
      store(
        actors,
        355072 + frame * 256 + j * 32,
        Uint8Array.from({ length: 64 }, (_, k) =>
          stroke(frame, (j >> 1) * 8 + (k & 7) + 0.5, (j & 1) * 8 + (k >> 3) + 0.5),
        ),
      );
  for (let i = 0; i < 64; i++) {
    const pic = model(i, 24, 32);
    for (let j = 0; j < 12; j++)
      store(
        actors,
        10368 + i * 384 + j * 32,
        Uint8Array.from(
          { length: 64 },
          (_, k) => pic[(8 * ((j / 3) | 0) + (k >> 3)) * 24 + (j % 3) * 8 + (k & 7)],
        ),
      );
  }
  meter((j, p) => store(actors, 359168 + 32 * j, p));
  // Two 24-line strips form a half-deck. Only mirror left to right.
  for (let depth = 0; depth < 3; depth++)
    for (let i = 0; i < 32; i++) {
      const b = actors.subarray(60160 + (32 * depth + i) * 3072);
      let index = 0;
      for (let row = 0; row < 2; row++)
        for (let block = 0; block < 4; block++)
          for (let col = 0; col < (block === 3 ? 2 : 4); col++)
            for (let sub = 0; sub < 3; sub++)
              store(
                b,
                32 * index++,
                Uint8Array.from({ length: 64 }, (_, j) =>
                  deck(
                    (block * 32 + col * 8 + (j & 7)) * 0.9,
                    row * 24 + sub * 8 + (j >> 3) - 24,
                    i * 2 + 1,
                  ),
                ),
              );
      // Suppress blank sprite rectangles to reserve scanline bandwidth
      // for the overlapping strokes. Track the mask of the resident frame.
      let mask = 0;
      for (let j = 0; j < 8; j++) {
        const start = (j >> 2) * 42 + (j & 3) * 12;
        if (b.subarray(start * 32, (start + ((j & 3) === 3 ? 6 : 12)) * 32).some(Boolean)) mask |= 1 << j;
      }
      b[2720] = mask;
      const drop = Buffer.alloc(64);
      for (const j of [19, 20, 26, 27, 29, 34, 36, 37, 43, 44]) drop[j] = j < 29 ? 9 : 7;
      store(b, 84 * 32, drop);
    }
  return {
    sources: {
      'main.c':
        'static const signed char foam[]={' +
        spray +
        '};\n' +
        'static const signed char bearings[]={' +
        course.direction.map((_, i) => Math.floor((i * 128) / 720)) +
        '}, forces[]={' +
        course.force +
        '},leads[]={' +
        course.lead +
        '};\n' +
        source('genesis.c'),
      'assets.s': source('genesis.s'),
    },
    files: { 'actors.bin': actors, 'world.bin': world },
    language: 'c',
    ext: 'bin',
  };
}

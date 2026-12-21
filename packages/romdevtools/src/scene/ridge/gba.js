import { foxProject } from "./fox-ports.js";
import { readFileSync } from "node:fs";
import { view, heights, points, cell, fox } from "./world.js";

// Mode 4. Water and grass have independent light ramps. A third ramp
// blends four bank coverage levels with the local meadow brightness.
const colors = Buffer.alloc(512);
function put(i, r, g, b) {
  colors.writeUInt16LE(
    (Math.round(r / 8) & 31) |
      ((Math.round(g / 8) & 31) << 5) |
      ((Math.round(b / 8) & 31) << 10),
    i * 2,
  );
}
function ramp(stops, count, i) {
  const s = (i * (stops.length - 1)) / (count - 1),
    n = Math.min(stops.length - 2, Math.floor(s));
  return stops[n].map((c, k) => c + (stops[n + 1][k] - c) * (s - n));
}
const land = [
  [16, 43, 49],
  [18, 78, 65],
  [27, 112, 76],
  [57, 147, 79],
  [110, 183, 74],
  [175, 217, 87],
  [239, 244, 145],
];
const water = [
  [13, 55, 115],
  [23, 100, 164],
  [32, 158, 202],
  [64, 202, 222],
  [174, 242, 247],
];
for (let i = 0; i < 64; i++) put(i, ...ramp(land, 64, i));
for (let i = 0; i < 40; i++) put(64 + i, ...ramp(water, 40, i));
for (let w = 1; w <= 4; w++)
  for (let i = 0; i < 16; i++)
    put(
      104 + (w - 1) * 16 + i,
      ...ramp(land, 16, i).map((v, j) => v + (([47, 165, 207][j] - v) * w) / 5),
    );
[
  0x211832, 0x70313d, 0xc23e22, 0xec5518, 0xf98021, 0xffb241, 0xffdf9b,
  0xfaf6e6, 0xffffff, 0x5a3127, 0xa75520, 0xffb513, 0xffeb69, 0xffffdc,
  0x184f6a, 0x95eff7,
].forEach((v, i) =>
  put(
    192 + i,
    Math.min(v >> 16, 248),
    Math.min((v >> 8) & 255, 248),
    Math.min(v & 255, 248),
  ),
);

const limit = (x, n) => Math.max(0, Math.min(n, Math.round(x)));
function gradient(light, x, y) {
  let w = 0,
    l = 0,
    wet = 0;
  const at = Math.floor((y * 128) / 43) * 1536 + x * 3;
  for (let j = at; j < at + 4608; j += 1536)
    for (let k = j; k < j + 3; k++) {
      const v = light[k];
      if (v < 0) {
        wet++;
        w -= v;
      } else l += v;
    }
  if (wet >= 8) return 64 + limit((16 * w) / wet - 1, 39);
  const grass = limit((l * 13) / (9 - wet), 63);
  return wet <= 1
    ? grass
    : 104 + 16 * (Math.round((wet * 5) / 9) - 1) + (grass >> 2);
}
function actors() {
  const poses = [];
  for (let s = 0; s < 16; s++)
    for (let a = 0; a < 3; a++)
      for (let d = 0; d < 8; d++) {
        const pose = fox(s, a, d),
          out = Buffer.alloc(960);
        pose.forEach((v, i) => {
          if (!v) return;
          const x = i % 24,
            y = (i / 24) | 0;
          out[i] =
            v === 1
              ? 192
              : v === 3
                ? pose[i + 24] === 1
                  ? 198
                  : 199
                : pose[i + 24] === 1
                  ? 194
                  : pose[i - 24] === 1
                    ? 196
                    : x < 10 && y < 18
                      ? 196
                      : 195;
        });
        poses.push(out);
      }
  return Buffer.concat(poses);
}
export function bake() {
  const rom = Buffer.alloc(32 * 1024 * 1024);
  colors.copy(rom, 0x10000);
  actors().copy(rom, 0x11000);
  // One 16-bit tile index addresses the gradient library shared by
  // four angles. Absolute pointers keep ARM inner loops branch free.
  let end = 0x70000;
  for (let group = 0; group < 128; group += 4) {
    const ids = new Map(),
      atlas = end;
    end += 4 * 0x13800;
    const tile = Buffer.alloc(16);
    for (let a = group; a < group + 4; a++) {
      const samples = {};
      const { project } = view(a, 128, true, null, samples, 1.34);
      const start = atlas + (a % 4) * 0x13800;
      rom.writeUInt32LE(0x08000000 + start, 0x10200 + 8 * a);
      rom.writeUInt32LE(0x08000000 + atlas + 4 * 0x13800, 0x10204 + 8 * a);
      let p = start;
      for (let y = 0; y < 344; y += 4)
        for (let x = 0; x < 512; x += 4) {
          for (let i = 0; i < 16; i++)
            tile[i] = gradient(samples.light, x + (i & 3), y + (i >> 2));
          const key = tile.toString("latin1");
          let id = ids.get(key);
          if (id === undefined) {
            id = ids.size;
            ids.set(key, id);
            tile.copy(rom, end);
            end += 16;
          }
          rom.writeUInt16LE(id, p);
          p += 2;
        }
      // 11008 indices plus 1024 actor records, 56 bytes per record.
      project.forEach((s, i) => {
        if (!s) return;
        const off = p + 56 * i;
        rom.writeUInt16LE(Math.round((s.x * 2) / 3), off);
        rom.writeUInt16LE(Math.round((s.y * 43) / 64), off + 2);
        rom[off + 4] = s.size;
        const t = (a * Math.PI) / 64;
        const z =
          Math.sin(t) * ((i % 32) - 16) +
          Math.cos(t) * ((i >> 5) - 16) +
          (samples.depthScale * heights[i]) / 12;
        for (let col = 0; col < 12; col++) {
          let mask = 0;
          for (let h = 0; h < 32; h++) {
            const rise = h * 3 + 1;
            const at = (s.y - rise) * 3072 + 2 * s.x + col * 6 - 33;
            const limit = z + 0.77 + rise * samples.clipSlope;
            let hits = 0;
            for (let dy = -3072; dy <= 3072; dy += 3072)
              for (let dx = -2; dx <= 2; dx += 2)
                if (samples.depth[at + dx + dy] > limit) hits++;
            if (hits >= 5) mask |= 1 << h;
          }
          rom.writeUInt32LE(mask >>> 0, off + 8 + col * 4);
        }
      });
    }
  }
  if (end > rom.length) throw Error("GBA overflow");
  return rom.subarray(0, (end + 3) & ~3);
}
export function makeProject(options) {
  const defs =
    "static const unsigned char height[]={" +
    heights +
    "};\nstatic const int gems[]={" +
    points.map(cell) +
    "};\n";
  return foxProject(options, {
    language: "c",
    ext: "gba",
    sources: {
      "main.c":
        defs +
        "__asm__(" +
        JSON.stringify(readFileSync(new URL("gba-strip.s", import.meta.url), "utf8")) +
        ");\n" +
        readFileSync(new URL("gba.c", import.meta.url), "utf8"),
    },
    banks: bake(),

  }, 12);
}

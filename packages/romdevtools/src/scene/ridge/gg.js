import { view } from "./world.js";
import { makeMode4 } from "./sms.js";

// Game Gear CRAM stores RGB as two bytes per entry (ggggrrrr, 0000bbbb).
// Deep cool shade through citrus highlights, plus two turquoise bank inks.
const rgb = [
  0x146, 0x178, 0x29b, 0x6de, 0x3a9, 0x7c8, 0x123, 0x144, 0x165, 0x284, 0x4a4,
  0x7c4, 0xad5, 0xce7, 0xef9, 0xffb, 0x000, 0x213, 0xf52, 0xffe, 0xfc2, 0x7ef,
  0x645, 0xd32, 0xf85, 0xfd9, 0x000, 0x000, 0x000, 0x000, 0x000, 0x000,
];

// The LCD shows the central 160 x 144 pixels of the VDP. Reframe the
// landscape about its center to leave space for the full jump at the
// northern rim. Keep the fox, crystals and HUD at native pixel size.
function handheldView(n) {
  const world = view(n, 128, true);
  const light = new Float32Array(768 * 512).fill(-1.4);
  for (let y = 0; y < 512; y++) {
    const v = Math.round((y - 256) * 1.25 + 256);
    if (v < 0 || v >= 512) continue;
    for (let x = 0; x < 768; x++) {
      const u = Math.round((x - 384) * 1.25 + 384);
      if (u >= 0 && u < 768) light[y * 768 + x] = world.light[v * 768 + u];
    }
  }
  for (const p of world.project) {
    if (!p) continue;
    p.x = Math.round((p.x - 384) * 0.8 + 384);
    p.y = Math.round((p.y - 256) * 0.8 + 256);
  }
  return { light, project: world.project };
}

export function makeProject(options) {
  const palette = rgb.flatMap((v) => [(v >> 8) | (v & 0xf0), v & 15]);
  return makeMode4(palette, handheldView, options);
}

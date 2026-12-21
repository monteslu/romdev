import { hollow6502 } from "./fox6502.js";
import { view, points, cell, fox, heights } from "./world.js";
import { quantize } from "./ridge-tiles.js";
import { readFileSync } from "node:fs";

const gems = points.slice(1).map(cell);
// Four independent ANTIC 4 landscapes fit in a SuperCart bank.
function landscape(out, angle, foxHollow) {
  const { light, project } = view(angle, 60, true, null, null, 1.6);
  const tiles = [];
  for (let row = 0; row < 44; row++)
    for (let col = 0; col < 64; col++) {
      const t = new Uint8Array(64);
      for (let k = 0; k < 32; k++) {
        const x = col * 4 + (k & 3),
          y = row * 8 + (k >> 2);
        const off = Math.floor(((y + 0.5) * 512) / 352) * 768 + x * 3;
        let v = 0;
        for (let j = 0; j < 3; j++) {
          const l = light[off + j];
          v += l < 0 ? Math.max(0, 64 + 24 * l) : 93 + l * 32;
        }
        t[k] = Math.round(v / 3);
      }
      tiles.push(t);
    }
  quantize(tiles, foxHollow ? 124 : 126).forEach((tile, i) => {
    for (let k = 0; k < 32; k++) {
      const v = tile[k] + ((k ^ (k >> 2)) & 1 ? 11 : -11);
      const color = v < 25 ? 0 : v < 70 ? 1 : v < 168 ? 2 : 3;
      out[0xc00 + i * 8 + (k >> 2)] |= color << (6 - 2 * (k & 3));
    }
  });
  tiles.forEach((t, i) => (out[64 + i] = t.id));
  out.set(Array(8).fill(0), 0xff0);
  out.set([0, 12, 63, 63, 63, 63, 12, 0], 0xff8);
  if (foxHollow) {
    // A winged sentry occupies two ANTIC characters. Its LMS row lives in
    // the unused tail of each view and follows the camera like the crystal.
    const bat = ["30000003","33000033","33311333","01333310","01322310","00333300","03100130","00000000"];
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++)
        out[0xfe0 + (x >> 2)*8 + y] |= Number(bat[y][x]) << (6 - 2*(x & 3));
  }
  for (let i = 0; i < 1024; i++) {
    const p = project[i];
    if (!p) continue;
    const y = Math.round((p.y * 352) / 512);
    out[4096 + i] = Math.min(255, Math.round(p.x / 3));
    out[5120 + i] = y;
    out[6144 + i] = (p.masks[1] << 1) | (y >> 8);
  }
  // Duplicate just the seven crystal scan rows. Switch each LMS back
  // to the original terrain immediately upon pickup.
  const rows = new Set();
  gems.forEach((g, n) => {
    const p = project[g];
    let row = Math.floor((p.y * 44) / 512);
    while (rows.has(row)) row--;
    rows.add(row);
    const off = 0x1c00 + n * 64;
    out.copy(out, off, (row + 1) * 64, (row + 2) * 64);
    if (foxHollow) {
      const patrol = 0x1e00 + n * 64;
      out.copy(out, patrol, off, off + 64);
      out.set([252,253], patrol + Math.max(0, Math.min(62, Math.floor(p.x / 12) - 1)));
    }
    out[off + Math.floor(p.x / 12)] = 255;
    out[0x1dc0 + n] = p.masks[1] & 6 ? 45 : row;
  });
}
export function makeProject({ foxHollow = false } = {}) {
  const views = Buffer.alloc(15 * 32768);
  for (let a = 0; a < 60; a++)
    landscape(views.subarray(a * 8192, (a + 1) * 8192), a, foxHollow);
  const sprites = Buffer.alloc(24 * 128);
  for (let i = 0; i < 24; i++) {
    const data = fox(9, i >> 3, i & 7);
    for (let y = 0; y < 28; y++)
      for (let x = 0; x < 12; x++) {
        const j = Math.floor((y * 40) / 28) * 24 + x * 2;
        const c = Math.max(data[j], data[j + 1]);
        if (!c) continue;
        const layer = x < 2 || x > 9 || c === 1 ? (x < 8 ? 2 : 3) : 3 - c;
        sprites[i * 128 + 32 * layer + y] |= 128 >> (x - [2, 2, 0, 8][layer]);
      }
  }
  const table = Object.entries({
    dirs: [255, 4, 2, 3, 0, 255, 1, 255, 6, 5, 255, 255, 7, 255, 255, 255],
    gLo: gems.map((x) => x & 255),
    gHi: gems.map((x) => x >> 8),
    angles: Array.from({ length: 60 }, (_, i) => Math.round((i * 8) / 60)),
    arc: Array.from({ length: 33 }, (_, i) => Math.round(i * (32 - i) * 0.102)),
  })
    .map(([k, v]) => k + ": .byte " + v.join(","))
    .join("\n");
  const banks = Array.from({ length: 15 }, (_, i) => i);
  const cfg =
    "MEMORY {\n" +
    banks.map((i) => "B" + i + ": start=$4000,size=$8000,file=%O;").join("\n") +
    '\nRAM:start=$0400,size=$2c00,file=""; ROM:start=$4000,size=$8000,file=%O,fill=yes,fillval=$ff; }\nSEGMENTS {\n' +
    banks.map((i) => "V" + i + ":load=B" + i + ",type=ro;").join("\n") +
    "\nGAME:load=ROM,run=RAM,type=ro,align=$100; BOOT:load=ROM,type=ro; FOOTER:load=ROM,type=ro,start=$bffd; }";
  const asm =
    banks
      .map(
        (i) =>
          '.segment "V' + i + '"\n.incbin "views.bin",' + i * 32768 + ",32768",
      )
      .join("\n") +
    "\n" +
    readFileSync(new URL("atari5200.s", import.meta.url), "utf8") +
    "\n" +
    table +
    "\n";
  return {
    cfg,
    asm: foxHollow ? "FOX_HOLLOW=1\n"+asm : asm,
    ext: "a52",
    files: {
      "views.bin": views,
      "fox.bin": sprites,
      "terrain.bin": Buffer.from(heights),
      "ridge.inc": hollow6502("atari5200", readFileSync(new URL("c64-pce.s", import.meta.url), "utf8"), foxHollow),
    },
  };
}

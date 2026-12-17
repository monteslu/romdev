import { readFile } from "node:fs/promises";
import { coast, gem, pilot } from "./art.js";

// SuperGame + the extra 16K bank at $4000. The eight views map to $8000,
// with the last also permanently visible at $c000 for the reset vectors.
export async function maria(scene, ocean, tables) {
  const files = { "walk.bin": scene.walk };
  const actors = Buffer.alloc(40 * 256);
  for (let n = 0; n <= 16; n++) {
    const h = Math.round((9 + n) * 0.85),
      w = Math.round(h * 0.64);
    for (let y = 0; y < 24; y++)
      for (let x = 0; x < 16; x++) {
        const p =
          n === 16
            ? gem[y - 16]?.[x - 4]
            : pilot[Math.floor(((y - 24 + h) * 16) / h)]?.[Math.floor(((x - 8 + w / 2) * 12) / w)];
        actors[256 * (31 - y) + 4 * n + (x >> 2)] |= Number(p ?? 0) << (6 - 2 * (x % 4));
      }
  }
  files["actors.bin"] = actors;
  let cfg =
    "MEMORY { HEADER:start=0,size=128,file=%O,fill=yes; FIXED:start=$4000,size=$4000,file=%O,fill=yes;\n";
  let seg = "SEGMENTS { HEADER:load=HEADER,type=ro; FIXED:load=FIXED,type=ro;\n";
  let source =
    '.segment "HEADER"\n.byte 1,"ATARI7800"\n.byte "TIDEGLASS"\n.res 23,0\n.byte 0,2,64,0,0,10,1,1\n';
  for (const [i, frame] of scene.frames.entries()) {
    const bank = Buffer.alloc(16384);
    const pixels = ocean ? coast(frame.pixels, 160, 208) : frame.pixels;
    // Each 8-line zone spans 40 bytes per row. Pack six zones into
    // one group of eight reversed pages, leaving the last 16 bytes unused.
    for (let z = 0; z < 26; z++)
      for (let part = 0; part < 5; part++) {
        const counts = [0, 0, 0, 0];
        for (let y = 0; y < 8; y++)
          for (let x = 0; x < 32; x++) {
            const p = pixels[(z * 8 + y) * 160 + part * 32 + x];
            if (p) counts[p >> 2]++;
            const page = ((z / 6) | 0) * 8 + 7 - y;
            bank[page * 256 + (z % 6) * 40 + part * 8 + (x >> 2)] |= (p & 3) << (6 - 2 * (x % 4));
          }
        bank[0x3800 + z * 5 + part] = 24 + 32 * counts.indexOf(Math.max(...counts));
      }
    [frame.x, frame.y, frame.size, frame.clip].forEach((data, k) => bank.set(data, 0x2800 + k * 1024));
    files["view" + i + ".bin"] = bank;
    cfg += "V" + i + ":start=$8000,size=$4000,file=%O,fill=yes;\n";
    seg += "V" + i + ":load=V" + i + ",type=ro;\n";
    source += '.segment "V' + i + '"\n.incbin "view' + i + '.bin",0,16376\n.byte $ff,$47\n.word irq,boot,irq\n';
  }
  const read = (name) => readFile(new URL(name, import.meta.url), "utf8");
  // MARIA and TIA own the low 64 bytes of zero page. Relocate direct
  // and indirect scratch operands, leaving immediate constants alone.
  const common = (await read("move.s"))
    .replace(/(?<!#)\$([12][0-9a-f])\b/gi, (_, addr) => "$" + (parseInt(addr, 16) + 64).toString(16))
    .replaceAll("@MASK@", "7")
    .replaceAll("@PROJECT@", "$a8")
    .replaceAll("@WALK@", "$68");
  return {
    cfg: cfg + "}\n" + seg + "}\n",
    files,
    asm: [source, await read("atari7800.s"), common, tables].join("\n"),
  };
}

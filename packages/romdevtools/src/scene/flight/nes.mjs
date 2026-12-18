import { titleSky } from "./logo.mjs";
import { readFileSync } from "node:fs";
import { sprites } from "./art.mjs";
import { bake } from "./nes-terrain.mjs";
const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
export function makeProject(options) {
  const { chr, sky, maps } = bake(options);
  function dot(id, x, y, v) {
    for (let p = 0; p < 2; p++) chr[id * 16 + y + 8 * p] |= ((v >> p) & 1) << (7 - x);
  }
  let tables = "",
    next = 1;
  function stamp(k, rows, w, h) {
    tables += "T_" + k + "=" + next + "\n";
    for (let y = 0; y < h; y += 8)
      for (let x = 0; x < w; x += 8) {
        for (let j = 0; j < 8; j++)
          for (let i = 0; i < 8; i++)
            dot(
              next,
              i,
              j,
              +rows[Math.floor(((y + j) * rows.length) / h)][Math.floor(((x + i) * rows[0].length) / w)],
            );
        next++;
      }
  }
  for (let [k, rows] of Object.entries(sprites)) {
    stamp(k, rows, rows[0].length, 16);
    stamp(k + "Small", rows, 8, 8);
  }
  const font = [
    "3E63636B73633E",
    "0C1C0C0C0C0C3F",
    "3E63030618307F",
    "3E63031E03633E",
    "060E1E36667F06",
    "7F607E0303633E",
    "1E30607E63633E",
    "7F6303060C1818",
    "3E63633E63633E",
    "3E63633F03063C",
    "1C3663637F6363",
    "7E63637E63637E",
    "3E63606060633E",
    "7C66636363667C",
    "7F60607C60607F",
    "7F60607C606060",
    "3E63606F63633E",
    "6363637F636363",
    "3F0C0C0C0C0C3F",
    "1F06060606663C",
    "63666C786C6663",
    "6060606060607F",
    "63777F6B636363",
    "63737B6F676363",
    "3E63636363633E",
    "7E63637E606060",
    "3E6363636B663B",
    "7E63637E6C6663",
    "3E63603E03633E",
    "7E181818181818",
    "6363636363633E",
    "63636363361C08",
    "6363636B7F7763",
    "6363361C366363",
    "6363361C181818",
    "7F03060C18307F",
  ];
  tables += "T_num=" + next + "\n";
  for (let s of font) {
    let rows = Buffer.from(s, "hex");
    for (let y = 0; y < 7; y++)
      for (let x = 0; x < 7; x++)
        if (rows[y] & (64 >> x)) {
          dot(next, x, y, 3);
          dot(next, x, y + 1, 1);
        }
    next++;
  }
  stamp(
    "span",
    ["11111111", "33333333", "22211222", "11111111", "00110000", "01111000", "01111000", "11111100"],
    8,
    8,
  );
  stamp(
    "bolt",
    ["00033000", "00233200", "00233200", "00233200", "00022000", "00022000", "00022000", "00000000"],
    8,
    8,
  );
  stamp(
    "pip",
    ["00000000", "02222220", "03333320", "03333320", "03333320", "02222220", "00000000", "00000000"],
    8,
    8,
  );
  stamp(
    "shade",
    ["00000000", "00000000", "00000000", "01111110", "11111111", "00111100", "00000000", "00000000"],
    8,
    8,
  );
  tables +=
    "scaleTable: .byte " +
    Array.from({ length: 96 }, (_, i) => Math.round((255 * 24) / (24 + i))).join(",") +
    "\n";
  const words = [
    "SKY",
    "ESTUARY",
    "START",
    "LOST",
    "CLEAR",
    "RETRY",
    "FLIGHT",
    "FUEL",
    "PTS",
    "ZONE",
    "JET",
    "HIGH",
    "GO",
    "HOME",
  ];
  for (let w of words)
    tables += "txt" + w + ": .byte " + [...w].map((a) => "T_num+" + (a.charCodeAt() - 55)).join(",") + ",0\n";
  const title = titleSky(chr, sky);
  // Keep fixed lettering in CHR to leave sprites available for numeric counters.
  const hud = Buffer.from(sky);
  let glyph = 401;
  for (const [x, y, word] of [
    [2, 1, "FUEL"],
    [12, 1, "JET"],
    [21, 1, "ZONE"],
    [20, 2, "PTS"],
  ]) {
    for (let i = 0; i < word.length; i++) {
      const id = glyph++,
        j = 32 * y + x + i;
      hud[j] = id & 255;
      hud[j + 320] = 0x81;
      const shape = Buffer.from(font[word.charCodeAt(i) - 55], "hex");
      for (let row = 0; row < 7; row++)
        for (let a = 0; a < 7; a++) if (shape[row] & (64 >> a)) dot(id, a, row + 1, 3);
    }
  }

  let mem = "",
    seg = "",
    src = "";
  function section(id, start, size, file, offset) {
    mem += id + ":start=" + start + ",size=" + size + ",file=%O,fill=yes;\n";
    seg += id + ":load=" + id + ",type=ro;\n";
    src += '.segment "' + id + '"\n';
    if (file) src += '.incbin "' + file + '",' + offset + "," + size + "\n";
  }
  section("HEADER", 0, 16);
  src += ".byte $4e,$45,$53,$1a,64,32,$50,0,0,0,0,0,0,0,0,0\n";
  for (let n = 0; n < 63; n++) section("V" + n, 32768, 16384, "maps.bin", n * 16384);
  section("AUX", 49152, 8192);
  section("FIXED", 57344, 8186);
  section("VECTORS", 65530, 6);
  for (let n = 0; n < 8; n++) section("C" + n, 0, 32768, "tiles.chr", n * 32768);
  src += '.segment "AUX"\n' + tables + read("flight.s") + '\n.segment "FIXED"\n' + read("sound.inc");
  return {
    ext: "nes",
    views: 504,
    asm: src,
    files: { "maps.bin": maps, "hud.bin": hud, "sky.bin": sky, "title.bin": title, "tiles.chr": chr },
    cfg: "MEMORY {\n" + mem + "}\nSEGMENTS {\n" + seg + "}\n",
    controls:
      "Start or A launches and restarts. Steer left/right, hold A to shoot, Up+A for rapid fire, Down to brake.",
  };
}

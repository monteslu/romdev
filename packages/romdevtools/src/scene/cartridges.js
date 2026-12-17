import { maria } from "./maria.js";
import { readFile } from "node:fs/promises";
import { coast, gem, pilot } from "./art.js";

const colors = [
  0x2a9aca, 0x15447b, 0x62cde0, 0xfff5d9, 0, 0x124c45, 0x278649, 0x8ccd50, 0, 0x8a2532, 0xec4c27, 0xffc441, 0,
  0x434465, 0x9999ad, 0xfff6de,
];
const ink = [0, 0x241633, 0xf94728, 0xfff8e3];
function rgb15(c) {
  return ((c >> 19) & 31) | ((c >> 6) & 992) | ((c << 7) & 31744);
}
function planar(data, at, sample, planes) {
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const color = sample(x, y);
      for (let p = 0; p < planes; p++)
        data[at + 2 * y + (p & 1) + 16 * (p >> 1)] |= ((color >> p) & 1) << (7 - x);
    }
}
function actor(n, x, y, max) {
  const h = Math.round(((9 + n) * max) / 24),
    w = Math.round(h * 0.68);
  return Number(pilot[Math.floor(((y - max + h) * 16) / h)]?.[Math.floor(((x + w / 2) * 12) / w)] ?? 0);
}
function objects(platform) {
  if (platform === "c64") {
    const bytes = Buffer.alloc(17 * 64);
    for (let n = 0; n <= 16; n++)
      for (let y = 0; y < 21; y++)
        for (let x = 0; x < 12; x++) {
          const c = n === 16 ? Number(gem[y]?.[x] ?? 0) : actor(n, (x - 6) * 1.55, y, 21);
          bytes[64 * n + 3 * y + (x >> 2)] |= c << (6 - 2 * (x % 4));
        }
    return bytes;
  }
  const gb = platform === "gbc",
    bytes = Buffer.alloc(gb ? 65 * 16 : 100 * 32);
  for (let n = 0; n < 16; n++)
    for (let i = 0; i < (gb ? 4 : 6); i++) {
      planar(
        bytes,
        (n * (gb ? 4 : 6) + i) * (gb ? 16 : 32),
        (x, y) => actor(n, x + 8 * (i % 2) - 8, y + 8 * (i >> 1), gb ? 16 : 24),
        gb ? 2 : 4,
      );
    }
  planar(bytes, gb ? 1024 : 3072, (x, y) => Number(gem[y][x]), gb ? 2 : 4);
  return bytes;
}
function gbcView(bank, pixels) {
  // Each page spans 180 tiles in each VRAM bank. Unsigned tile IDs fetch
  // 16..195, signed IDs fetch 196..375. Leave 0..15 free for OBJ.
  for (let i = 0; i < 360; i++) {
    const start = (i % 20) * 8 + Math.floor(i / 20) * 1280;
    const counts = [0, 0, 0, 0];
    planar(
      bank,
      i * 16,
      (x, y) => {
        const c = pixels[start + x + y * 160];
        if (c) counts[c >> 2]++;
        return c & 3;
      },
      2,
    );
    const pos = (i % 20) + Math.floor(i / 20) * 32;
    bank[0x1800 + pos] = 16 + (i % 180);
    bank[0x1a40 + pos] = (196 + (i % 180)) & 255;
    bank[0x1d00 + pos] = counts.indexOf(Math.max(...counts)) + (i < 180 ? 0 : 8);
  }
}
function c64View(bank, pixels) {
  // VIC-II multicolor bitmap. Pick the three most frequent non-water inks per cell.
  const palette = [14, 6, 3, 1, 14, 9, 5, 13, 14, 2, 8, 7, 14, 11, 12, 1];
  for (let i = 0; i < 1000; i++) {
    const start = (i % 40) * 4 + Math.floor(i / 40) * 1280;
    const counts = new Map();
    for (let k = 0; k < 32; k++) {
      const c = palette[pixels[start + (k % 4) + 160 * (k >> 2)]];
      if (c !== 14) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    const inks = [14, ...[...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a)).slice(0, 3)];
    bank[8192 + i] = (inks[1] << 4) | (inks[2] ?? 0);
    bank[9216 + i] = inks[3] ?? 0;
    for (let k = 0; k < 32; k++) {
      const c = palette[pixels[start + (k % 4) + 160 * (k >> 2)]];
      let j = inks.indexOf(c);
      if (j < 0) j = 1;
      bank[i * 8 + (k >> 2)] |= j << (6 - 2 * (k % 4));
    }
  }
}
function snesView(bank, pixels) {
  for (let i = 0; i < 896; i++) {
    const pos = (i % 32) * 8 + (i >> 5) * 2048;
    planar(bank, i * 32, (x, y) => pixels[pos + x + y * 256], 4);
  }
}
function tables({ frames, spots }, platform) {
  const dirs = [];
  for (let i = 0; i < frames.length; i++) {
    const a = (Math.round((i * 8) / frames.length) * Math.PI) / 4;
    const c = Math.round(Math.cos(a)),
      s = Math.round(Math.sin(a));
    dirs.push(c - 32 * s, -c + 32 * s, s + 32 * c, -s - 32 * c);
  }
  const db = platform === "atari7800" || platform === "c64" ? ".byte" : "db";
  const row = (label, values) => label + ":\n " + db + " " + values.map((v) => v & 255).join(",");
  return [
    row("directions", dirs),
    row("spotLo", spots),
    row(
      "spotHi",
      spots.map((v) => v >> 8),
    ),
    row("bits", [0, 1, 2, 4]),
  ].join("\n");
}
function easyFlash(count) {
  // CRT records in file order. Bootstrap in Ultimax ROMH, then copy the game
  // from ROML to RAM so that both cartridge windows can switch together.
  const mem = [],
    seg = [],
    asm = [];
  function area(name, start, size) {
    mem.push(name + ": start=" + start + ", size=" + size + ", file=%O, fill=yes;");
    seg.push(name + ": load=" + name + ", type=ro;");
    asm.push('.segment "' + name + '"');
  }
  // Literal strings would be translated to PETSCII by the ca65 C64 target.
  area("HEADER", 0, 64);
  asm.push(".byte 67,54,52,32,67,65,82,84,82,73,68,71,69,32,32,32,0,0,0,64,1,0,0,32,1,0");
  for (let n = 0; n <= count; n++)
    for (let h = 0; h < 2; h++) {
      const id = n * 2 + h;
      area("PACKET" + id, 0, 16);
      asm.push(".byte 67,72,73,80,0,0,32,16,0,2,0," + n + "," + (h ? 160 : 128) + ",0,32,0");
      if (!n) {
        if (!h) {
          area("GAME", 8192, 8192);
        } else {
          area("BOOT", 57344, 8186);
          area("VECTORS", 65530, 6);
        }
      } else {
        area("DATA" + id, h ? 40960 : 32768, 8192);
        asm.push('.incbin "scene.bin", ' + (id - 2) * 8192 + ",8192");
      }
    }
  return {
    source: asm.join("\n"),
    cfg: "MEMORY {\n" + mem.join("\n") + "\n}\nSEGMENTS {\n" + seg.join("\n") + "\n}\n",
  };
}

export async function cartridge(platform, scene, ocean) {
  if (platform === "atari7800") return maria(scene, ocean, tables(scene, platform));
  const { frames, walk } = scene,
    count = frames.length;
  const gb = platform === "gbc",
    snes = platform === "snes",
    length = snes ? 32768 : 16384;
  const banks = Buffer.alloc(length * count);
  const files = { "actors.bin": objects(platform) };
  let source = "",
    cfg;
  for (const [i, f] of frames.entries()) {
    const bank = banks.subarray(i * length, (i + 1) * length);
    const image = ocean ? coast(f.pixels, snes ? 256 : 160, snes ? 224 : gb ? 144 : 200) : f.pixels;
    (gb ? gbcView : snes ? snesView : c64View)(bank, image);
    [f.x, f.y, f.size, f.clip].forEach((data, j) =>
      bank.set(data, (snes ? 28 : gb ? 8 : 10) * 1024 + j * 1024),
    );
    if (!snes) bank.set(walk, gb ? 12288 : 14336);
    if (gb)
      source +=
        'SECTION "View' +
        i +
        '", ROMX[$4000], BANK[' +
        (i + 1) +
        ']\n INCBIN "scene.bin", ' +
        i * length +
        ", 16384\n";
    if (snes) {
      files["view" + i + ".bin"] = bank;
      source +=
        "org $" + ((i + 1) * 65536 + 32768).toString(16).padStart(6, "0") + '\nincbin "view' + i + '.bin"\n';
    }
  }
  if (!snes) files["scene.bin"] = banks;
  if (gb || snes) {
    const pal = Buffer.alloc(48);
    [...colors, ...ink, 0, 0x481539, 0xffcc22, 0xffffff].forEach((c, i) =>
      pal.writeUInt16LE(rgb15(i < 16 && !(i % 4) ? colors[0] : c), i * 2),
    );
    files["colors.bin"] = pal;
  } else ({ source, cfg } = easyFlash(count));
  if (snes) files["walk.bin"] = walk;
  const read = (name) => readFile(new URL(name, import.meta.url), "utf8");
  const runtime = await read(platform + (platform === "c64" ? ".s" : ".asm"));
  const common = gb ? "" : await read("move.s");
  const asm = [snes ? "lorom" : source, runtime, common, tables(scene, platform), snes ? source : ""]
    .join("\n")
    .replaceAll("@ROMSIZE@", String(Math.log2(count) + 6))
    .replaceAll("@MASK@", String(count - 1))
    .replaceAll("@PROJECT@", snes ? "$08" : "$a8")
    .replaceAll("@WALK@", snes ? "$18" : "$b8");
  return { asm, cfg, files };
}

import { hollow6502 } from "./fox6502.js";
import { bake } from "./c64-pce.js";
function easyFlash(count) {
  // CRT records in file order. Bootstrap in Ultimax ROMH, then copy the game
  // from ROML to RAM so that both cartridge windows can switch together.
  const mem = [],
    seg = [],
    asm = [];
  function area(name, start, size) {
    mem.push(
      name + ": start=" + start + ", size=" + size + ", file=%O, fill=yes;",
    );
    seg.push(name + ": load=" + name + ", type=ro;");
    asm.push('.segment "' + name + '"');
  }
  // Literal strings would be translated to PETSCII by the ca65 C64 target.
  area("HEADER", 0, 64);
  asm.push(
    ".byte 67,54,52,32,67,65,82,84,82,73,68,71,69,32,32,32,0,0,0,64,1,0,0,32,1,0",
  );
  for (let n = 0; n <= count; n++)
    for (let h = 0; h < 2; h++) {
      const id = n * 2 + h;
      area("PACKET" + id, 0, 16);
      asm.push(
        ".byte 67,72,73,80,0,0,32,16,0,2,0," +
          n +
          "," +
          (h ? 160 : 128) +
          ",0,32,0",
      );
      if (!n) {
        if (!h) {
          area("GAME", 8192, 8192);
        } else {
          area("BOOT", 57344, 8186);
          area("VECTORS", 65530, 6);
        }
      } else {
        area("DATA" + id, h ? 40960 : 32768, 8192);
        asm.push('.incbin "views.bin", ' + (id - 2) * 8192 + ",8192");
      }
    }
  return {
    source: asm.join("\n"),
    cfg:
      "MEMORY {\n" +
      mem.join("\n") +
      "\n}\nSEGMENTS {\n" +
      seg.join("\n") +
      "\n}\n",
  };
}

export function makeProject({ foxHollow = false } = {}) {
  const { files, main, game, table } = bake("c64");
  const { cfg, source } = easyFlash(61);
  return {
    files,
    asm: [source, foxHollow ? "FOX_HOLLOW=1" : "", main, hollow6502("c64", game, foxHollow), table].join("\n"),
    cfg,
    ext: "crt",
    views: 60,
    controls:
      "Joystick port 2 moves, Fire (B) jumps, Fire + Down rotates, add Left to reverse. After seven crystals, Fire + Up resets.",
  };
}

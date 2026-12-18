import { hollow6502 } from "./fox6502.js";
import { bake } from "./c64-pce.js";
export function makeProject({ foxHollow = false } = {}) {
  const { files, game, main, table } = bake("pce");
  let mem =
    "MEMORY { BOOT:start=$e000,size=$1ff6,file=%O,fill=yes; V:start=$fff6,size=10,file=%O;\n";
  let seg = "SEGMENTS { CODE:load=BOOT,type=ro; VEC:load=V,type=ro;\n";
  let source = [hollow6502("pce", game, foxHollow), main, table].join('\n.segment "CODE"\n');
  for (let i = 0; i < 127; i++) {
    mem += "B" + i + ":start=$4000,size=8192,file=%O,fill=yes;\n";

    seg += "B" + i + ":load=B" + i + ",type=ro;\n";
    source +=
      '.segment "B' + i + '"\n.incbin "views.bin",' + 8192 * i + ",8192\n";
  }
  return {
    files,
    asm:
      '.setcpu "huc6280"\n.segment "CODE"\nSCREENW=256\nSCREENH=224\n' + source,
    cfg: mem + "}\n" + seg + "}\n",
    ext: "pce",
    views: 60,
    controls:
      "D-pad moves, I (A) jumps, II (B) rotates, Left + II reverses rotation. Run resets. Collect seven crystals.",
  };
}

// Pack the local build and emit the operator-approved catalog. No publishing.
import {execFileSync} from "node:child_process";
import {mkdir, writeFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";

function arcade(main,describe) {
  return { main, describe, language:"c", runtime:["dos.h","arcade.h","music.h"].map(dst => ({src:"lib/"+dst,dst})) };
}

export async function pack(dir) {
  await mkdir(dir, {recursive:true});
  const [release] = JSON.parse(execFileSync("npm", ["pack","--ignore-scripts","--json","--pack-destination",dir], {
    cwd:fileURLToPath(new URL("../",import.meta.url)), encoding:"utf8"
  }));
  const catalog = path.resolve(dir,"catalog.json");
  const files = new Set(release.files.map(file => file.path));
  for (const file of ["dosbox_libretro.js","dosbox_libretro.wasm","nasm.js","nasm.wasm","ndisasm.js","ndisasm.wasm","NASM-LICENSE","ZLIB-LICENSE","smlrc.js","smlrc.wasm","SMALLERC-LICENSE"]) {
    if (!files.has("wasm/" + file)) throw new Error("Missing " + file + ". Run npm run build first.");
  }
  for (const file of ["source/dosbox.tar.gz","source/common.tar.gz","source/nasm.tar.xz","source/smallerc/v0100/smlrc.c","source/smallerc/v0100/fp.c","source/smallerc/v0100/cgx86.c","source/smallerc/v0100/cgmips.c","source/smallerc/license.txt","source/libco-wasm.c","scripts/build.sh","scripts/patches/romdev.patch","scripts/patches/romdev-dos.h"]) {
    if (!files.has(file)) throw new Error("Missing release source " + file + ". Run npm run build first.");
  }
  await writeFile(catalog, JSON.stringify([{
    platform:"dos", displayName:"DOS (DOSBox-SVN)", api:1, coreName:"dosbox", cpuState:"dos-x86", disassembler:"ndisasm",
    pkg:release.name, version:release.version, integrity:release.integrity,
    archive:path.resolve(dir,release.filename), extension:".com", language:"asm",
    toolchain:"smallerc-nasm", additionalLanguages:["c"], templates:{default:{main:"skywire.asm",
      describe:"Skywire • steer a hovercraft through falling plasma. Mode 13h, keyboard IRQs, PC speaker."},
      platformer:{main:"platformer.c",language:"c",describe:"Star Ferry • jump between islands, collect stars and return home. Edit game.h for PICKUP_NAME and PICKUP_GOAL (1-5). Hold arrows and Space.",
        runtime:[{src:"lib/dos.h",dst:"dos.h"},{src:"lib/platformer-game.h",dst:"game.h"},{src:"lib/platformer-art.h",dst:"art.h"}]},
      shmup:arcade("shmup.c","Night Orchard • clear four drone waves with Space and arrows."),
      racing:arcade("racing.c","Causeway 84 • weave through traffic. Space brakes."),
      puzzle:arcade("puzzle.c","Lantern Logic • solve five boards with arrows and Space."),
      sports:arcade("sports.c","Solar Rally • serve with Space and aim with Up and Down."),
      comet:{main:"comet.c",language:"c",describe:"Comet Run • chase 20 stars over a neon city. Held keys, mouse, PC speaker and F1 controls overlay in 16-bit C.",
        runtime:[{src:"lib/dos.h",dst:"dos.h"}]},
      plasma:{main:"plasma.asm",describe:"Aurora • cycle the VGA palette with a reusable include and a binary cosine table.",
        runtime:[{src:"lib/dac.inc",dst:"vga/dac.inc"},{src:"assets/wave.bin",dst:"assets/wave.bin"}]}}
  }], null, 2) + "\n");
  return catalog;
}

if (import.meta.main) {
  if (!process.argv[2]) throw new Error("Provide an output directory for the catalog and archive");
  console.log(await pack(path.resolve(process.argv[2])));
}

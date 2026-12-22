import { mkdir, copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Keep native templates away from the directory builder's assembler inputs.
const templates = {
  gb: ["gbc.js", "gbc.asm", "fit.js", "ridge-tiles.js"],
  gg: ["fox-ports.js", "sms.js", "gbc.js", "sms.c", "ridge-tiles.js"],
  sms: ["fox-ports.js", "gbc.js", "sms.c", "ridge-tiles.js"],
  msx: ["fox-ports.js", "msx.c", "msx_crt0.s", "ridge-tiles.js"],
  msx2: ["fox-ports.js", "msx.js", "msx.c", "msx_crt0.s", "ridge-tiles.js"],
  lynx: ["fox6502.js", "lynx.s", "lynx-actors.inc", "lynx-music.inc", "ridge-tiles.js"],
  gba: ["fox-ports.js", "gba.c", "gba-strip.s"],
  amiga: ["fox-ports.js", "amiga.c", "amiga.s", "fit.js", "ridge-tiles.js"],
  gametank: ["fox6502.js", "gametank.s", "ridge-tiles.js"],
  atari5200: ["fox6502.js", "atari5200.s", "c64-pce.s", "ridge-tiles.js"],
  mac: ["fox-ports.js", "mac.c"],
  maccolor: ["fox-ports.js", "mac.js", "maccolor.c"],

  atari2600: ["fox6502.js", "atari2600.asm"],
  nes: ["coverage.js", "nes-main.s", "nes-scroll.s", "nes-actors.s"],
  atari7800: ["fox6502.js", "atari7800.cfg", "atari7800.s"],
  gbc: ["ridge-tiles.js", "gbc.asm"],
  genesis: ["fox-ports.js", "shore.js", "ridge-tiles.js", "genesis.c", "genesis.s"],
  snes: ["ridge-tiles.js", "shore.js", "snes-music.js", "snes.asm"],
  pce: ["fox6502.js", "c64-pce.js", "c64-pce.s", "pce.s"],
  c64: ["fox6502.js", "c64-pce.js", "c64-pce.s", "c64.s"],
};

export async function exportRidgeSources(outputDir, platform, layout, terrain = {}, foxHollow = false) {
  const dir = join(outputDir, ".ridge");
  await mkdir(dir);
  if (platform === "snes") {
    await copyFile(new URL("../../platforms/snes/brr.js", import.meta.url), join(dir, "brr.js"));
  }
  for (const name of [
    "LICENSE.txt",
    "surface.js",
    "world.js",
    "orchard.js",
    "art.js",
    platform + ".js",
    ...templates[platform],
    ...(platform === "nes" && foxHollow ? ["nes-fox.s"] : []),
  ]) {
    await copyFile(new URL(name, import.meta.url), join(dir, name));
  }
  await writeFile(join(dir, "terrain.json"), JSON.stringify(terrain, null, 2));
  await writeFile(join(dir, "package.json"), JSON.stringify({ private: true, type: "module" }));
  // The user can rerun this offline after changing the terrain or the character.
  // Always write to a new directory to preserve edits to the exported project.
  await writeFile(
    join(dir, "bake.js"),
    `import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { makeProject } from "./${platform}.js";

import {route} from "./world.js";
route();
if (!process.argv[2]) throw Error("Use node .ridge/bake.js ../new-project");
const out = resolve(process.argv[2]);
await mkdir(out);
const { files, sources, asm, cfg, banks } = await makeProject(${foxHollow ? "{foxHollow:true}" : ""});
const native = sources ?? { [cfg ? "main.s" : "main.asm"]: asm };
const entries = { ...files, ...native };
if (banks) entries["ridge.banks"] = banks;
if (cfg) entries[${JSON.stringify(layout ?? "unused")}] = cfg;
for (const [name, data] of Object.entries(entries)) {
  await writeFile(join(out, name), data, { flag: "wx" });
}
console.log("Build the new ${platform} project with romdev at", out);
`,
  );
}

import { mkdir, copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Keep native templates away from the directory builder's assembler inputs.
const templates = {
  gb: ["gbc.js", "gbc.asm", "fit.js", "ridge-tiles.js"],
  gg: ["sms.js", "gbc.js", "sms.c", "ridge-tiles.js"],
  sms: ["gbc.js", "sms.c", "ridge-tiles.js"],
  msx: ["msx.c", "msx_crt0.s", "ridge-tiles.js"],
  msx2: ["msx.js", "msx.c", "msx_crt0.s", "ridge-tiles.js"],
  lynx: ["lynx.s", "lynx-actors.inc", "lynx-music.inc", "ridge-tiles.js"],
  gba: ["gba.c", "gba-strip.s"],
  amiga: ["amiga.c", "amiga.s", "fit.js", "ridge-tiles.js"],
  gametank: ["gametank.s", "ridge-tiles.js"],
  atari5200: ["atari5200.s", "c64-pce.s", "ridge-tiles.js"],
  mac: ["mac.c"],
  maccolor: ["mac.js", "maccolor.c"],

  atari2600: ["atari2600.asm"],
  nes: ["nes-main.s", "nes-scroll.s", "nes-actors.s"],
  atari7800: ["atari7800.cfg", "atari7800.s"],
  gbc: ["ridge-tiles.js", "gbc.asm"],
  genesis: ["shore.js", "ridge-tiles.js", "genesis.c", "genesis.s"],
  snes: ["ridge-tiles.js", "shore.js", "snes-music.js", "snes.asm"],
  pce: ["c64-pce.js", "c64-pce.s", "pce.s"],
  c64: ["c64-pce.js", "c64-pce.s", "c64.s"],
};

export async function exportRidgeSources(outputDir, platform, layout, terrain = {}) {
  const dir = join(outputDir, ".ridge");
  await mkdir(dir);
  for (const name of [
    "LICENSE.txt",
    "surface.js",
    "world.js",
    "orchard.js",
    "art.js",
    platform + ".js",
    ...templates[platform],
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
const { files, sources, asm, cfg, banks } = await makeProject();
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

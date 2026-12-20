import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

// The exported generator has no runtime or network dependencies.
export async function exportSprint(out) {
  const dir = join(out, ".sprint");
  await mkdir(dir);
  for (const f of ["LICENSE.txt", "nes.js", "nes.s", "nes-race.s", "channel.js",
    "sea.js", "gba-light.js", "gba-sky.js", "bay.js", "art.js", "ridge-tiles.js",
    "nes-ocean.js", "slalom.js"]) {
    await copyFile(new URL(f, import.meta.url), join(dir, f));
  }
  await writeFile(join(dir, "package.json"), '{"private":true,"type":"module"}');
  await writeFile(join(dir, "bake.js"), `import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { makeProject } from "./nes.js";
const out = process.argv[2];
if (!out) throw Error("Use node .sprint/bake.js ../new-course");
await mkdir(out);
const { asm, cfg, files } = makeProject();
for (const [name, data] of Object.entries({ ...files, "main.s": asm, "scene-mmc5.cfg": cfg }))
  await writeFile(join(out, name), data, { flag: "wx" });
`);
}

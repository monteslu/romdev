import { mkdir, copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
export async function exportFlight(out, platform, options) {
  const dir = join(out, ".flight");
  await mkdir(dir);
  const assets =
    platform === "nes"
      ? ["art.mjs", "logo.mjs", "flight.s", "sound.inc"]
      : ["flight.asm", "screen.asm", "logic.asm", "panel.mjs"];
  for (const f of ["course.mjs", platform + ".mjs", platform + "-terrain.mjs", ...assets])
    await copyFile(new URL(f, import.meta.url), join(dir, f));
  await writeFile(join(dir, "course.json"), JSON.stringify(options, null, 2));
  await writeFile(
    join(dir, "bake.mjs"),
    `import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {makeProject} from './${platform}.mjs';
const out=process.argv[2];
if(!out)throw Error("Use node .flight/bake.mjs ../new-course");
const {asm,cfg,files}=makeProject(JSON.parse(await readFile(new URL('./course.json',import.meta.url))));
await mkdir(out);
const source=cfg?{'main.s':asm,'scene-mmc5.cfg':cfg}:{'main.asm':asm};
for(const [file,data] of Object.entries({...source,...files}))await writeFile(join(out,file),data,{flag:'wx'});
`,
  );
}

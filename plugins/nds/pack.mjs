// Prepare a private offline npm-format archive and its operator catalog.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

import path from "node:path";
import { c } from "tar";

if (process.argv.length !== 4) throw new Error("usage: node pack.mjs CORE_OUTPUT_DIR DESTINATION");
const core = path.resolve(process.argv[2]);
const out = path.resolve(process.argv[3]);
const here = import.meta.dirname;
const name = "romdev-plugin-nds";
const version = "0.0.1-preview.3";
const archive = path.join(out, name + "-" + version + ".tgz");
await mkdir(out, { recursive:true });
const stage = await mkdtemp(path.join(out, ".stage-"));
const pkg = path.join(stage, "package");
const copy = (src, dest) => cp(src, path.join(pkg, dest), { recursive:true });
try {
  await mkdir(pkg);
  await writeFile(path.join(pkg, "package.json"), JSON.stringify({
    name, version, type:"module", private:true, romdev:{ api:1, platform:"nds" },
  }));
  for (const ext of ["js", "wasm"]) {
    const file = "melonds_libretro." + ext;
    await copy(path.join(core, file), "wasm/" + file);
  }
  const wasm = path.join(pkg, "wasm/melonds_libretro.wasm");
  if (!WebAssembly.validate(await readFile(wasm))) throw Error("Invalid DS payload melonds_libretro.wasm");
  for (const file of ["arm7.c","build.mjs"]) await copy(path.join(here,file), file);
  await copy(path.join(here,"main.c"), "examples/nds/main.c");
  await copy(path.join(here,"MENTAL_MODEL.md"), "src/platforms/nds/MENTAL_MODEL.md");
  await c({ cwd:stage, file:archive, gzip:true, portable:true, noMtime:true }, ["package"]);
  const integrity = "sha512-" + createHash("sha512").update(await readFile(archive)).digest("base64");
  const catalog = [{
    platform:"nds", displayName:"Nintendo DS (experimental)", pkg:name, version, api:1, archive, integrity,
    coreName:"melonds", extension:".nds", language:"c", toolchain:"nds-gcc",
    coreOptions:{ melonds_touch_mode:"Touch", melonds_screen_layout:"Top/Bottom" },
    templates:{ default:{ main:"main.c", describe:"Starfall • steer or touch across two displays. Chain four catches to repair a shield." } },
  }];
  await writeFile(path.join(out,"nds.json"),JSON.stringify(catalog,null,2));
  console.log(archive, integrity);
} finally { await rm(stage,{recursive:true,force:true}); }

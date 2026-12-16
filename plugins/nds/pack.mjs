// Prepare a public npm archive and its operator catalog.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

import { execFileSync } from "node:child_process";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { c } from "tar";

if (process.argv.length !== 4) throw new Error("usage: node pack.mjs CORE_OUTPUT_DIR DESTINATION");
const core = path.resolve(process.argv[2]);
const out = path.resolve(process.argv[3]);
const here = import.meta.dirname;
const name = "romdev-plugin-nds";
const version = "0.2.0";
const archive = path.join(out, name + "-" + version + ".tgz");
await mkdir(out, { recursive:true });
const stage = await mkdtemp(path.join(out, ".stage-"));
const pkg = path.join(stage, "package");
const copy = (src, dest) => cp(src, path.join(pkg, dest), { recursive:true });
try {
  await mkdir(pkg);
  await writeFile(path.join(pkg, "package.json"), JSON.stringify({
    name, version, type:"module",
    description:"Nintendo DS homebrew for romdev with melonDS, ARM7 support and six playable C starters",
    repository:{ type:"git", url:"git+https://github.com/monteslu/romdev.git", directory:"plugins/nds" },
    license:"(GPL-3.0-or-later AND MIT)", romdev:{ api:1, platform:"nds" },
  }));
  const source = path.join(core,"melonds-source.tar.gz");
  const digest = bytes => createHash("sha256").update(bytes).digest("hex");
  if (digest(gunzipSync(await readFile(source))) !== "5757a41f3221fd9221e11a7083456cc1f1b88e8e37ccd4933578a2e9140932f1")
    throw Error("Incorrect melonDS source archive");
  await copy(source,"source/melonds-source.tar.gz");
  await copy(path.join(here,"core.sh"),"source/core.sh");
  await copy(path.join(here,"README.md"),"README.md");
  const [mit] = (await readFile(path.join(here,"../../LICENSE"),"utf8")).split("\n---\n");
  await mkdir(path.join(pkg,"licenses"));
  await writeFile(path.join(pkg,"licenses/ROMDEV-MIT.txt"),mit);
  await copy(path.join(core,"EMSCRIPTEN-LICENSE"),"licenses/EMSCRIPTEN.txt");
  for (const [src,dst] of [
    ["LICENSE","LICENSE"],
    ["freebios/drastic_bios_readme.txt","licenses/FreeBIOS.txt"],
    ["src/teakra/LICENSE","licenses/Teakra.txt"],
    ["src/fatfs/LICENSE.txt","licenses/FatFs.txt"],
    ["src/tiny-AES-c/unlicense.txt","licenses/tiny-AES.txt"],
    ["src/xxhash/xxhash.c","licenses/xxHash.txt"],
    ["src/libretro/libretro-common/include/libretro.h","licenses/libretro.txt"],
  ]) {
    const text = execFileSync("tar",["-xOzf",source,src],{encoding:"utf8"});
    await writeFile(path.join(pkg,dst), /\.(c|h)$/.test(src) ? text.slice(0,text.indexOf("*/")+2)+"\n" : text);
  }
  // Release payloads verified against two clean Emscripten 4.0.18 builds.
  const hashes = {
    js:"54420848a5cd6d70bf759169dcd34f5c92bb2dcda6993aa1813d28d2e8031ea5",
    wasm:"07482da40ee691b01877281e7428a7ad97e82f15a7046a02a45f9cd11fffeec6",
  };
  for (const ext of ["js", "wasm"]) {
    const file = "melonds_libretro." + ext;
    if (digest(await readFile(path.join(core,file))) !== hashes[ext]) throw Error("Unverified DS payload " + file);
    await copy(path.join(core, file), "wasm/" + file);
  }
  const wasm = path.join(pkg, "wasm/melonds_libretro.wasm");
  if (!WebAssembly.validate(await readFile(wasm))) throw Error("Invalid DS payload melonds_libretro.wasm");
  for (const file of ["arm7.c","build.mjs"]) await copy(path.join(here,file), file);
  const templates = { default:{ main:"main.c", describe:"Starfall • steer or touch across two displays. Chain four catches to repair a shield." } };
  await copy(path.join(here,"main.c"), "examples/nds/main.c");
  await copy(path.join(here,"arcade.h"), "src/platforms/nds/lib/arcade.h");
  for (const [id,describe] of Object.entries({
    platformer:"Cloudbound • jump across sky islands, collect five gems and reach the gate.",
    shmup:"Nova Wasp • intercept twelve diving fighters across two screens.",
    racing:"Jet Mile • change lanes with the stylus and pass ten rivals.",
    sports:"Reef Rally • angle your shots past a paddle opponent. Score five goals.",
    puzzle:"Halo Grid • flip adjacent lenses to clear four logic boards.",
  })) {
    const main = id+".c";
    templates[id] = {main,describe,runtime:[{src:"lib/arcade.h",dst:"arcade.h"}]};
    await copy(path.join(here,main), "examples/nds/"+main);
  }
  await copy(path.join(here,"MENTAL_MODEL.md"), "src/platforms/nds/MENTAL_MODEL.md");
  await copy(path.join(here,"TROUBLESHOOTING.md"), "src/platforms/nds/TROUBLESHOOTING.md");
  await c({ cwd:stage, file:archive, gzip:true, portable:true, noMtime:true }, ["package"]);
  const integrity = "sha512-" + createHash("sha512").update(await readFile(archive)).digest("base64");
  const catalog = [{
    platform:"nds", displayName:"Nintendo DS (experimental)", pkg:name, version, api:1, archive, integrity,
    coreName:"melonds", extension:".nds", language:"c", toolchain:"nds-gcc",
    coreOptions:{ melonds_touch_mode:"Touch", melonds_screen_layout:"Top/Bottom" },
    templates,
  }];
  await writeFile(path.join(out,"catalog.json"),JSON.stringify(catalog,null,2));
  console.log(archive, integrity);
} finally { await rm(stage,{recursive:true,force:true}); }

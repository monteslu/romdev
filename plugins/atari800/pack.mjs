// Usage: node pack.mjs CORE_DIR OUTPUT_DIR
import {execFileSync} from "node:child_process";
import {mkdtemp,writeFile,copyFile,mkdir,rm} from "node:fs/promises";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
const here = fileURLToPath(new URL(".",import.meta.url));
const [coreDir,out]=process.argv.slice(2,4).map(arg=>resolve(arg));
if(!out) throw Error("Supply the atari800 WASM directory and plugin output directory");
const pkg="romdev-plugin-atari800", version="0.1.1", platform="atari800", coreName="atari800";
const stage=await mkdtemp(join(tmpdir(),"romdev-atari800-"));
try {
  await mkdir(out,{recursive:true});
  const copy=async (src,dst)=>{
    const target=join(stage,dst);
    await mkdir(join(target,".."),{recursive:true});
    await copyFile(src,target);
  };
  for (const ext of ["js","wasm"]) {
    const file=coreName+"_libretro."+ext;
    await copy(join(coreDir,file),"wasm/"+file);
  }
  await copy(join(here,"build.mjs"),"build.mjs");
  const templates={};
  await copy(join(here,"arcade.inc"),"src/platforms/atari800/lib/arcade.inc");
  for (const [genre,describe] of Object.entries({
    platformer:"Sunspire • leap between the bluffs to reach the hilltop pennant.",
    shmup:"Mist Wing • shoot eight invaders before three escape.",
    sports:"Moon Volley • score three points in a seaside rally.",
    puzzle:"Firefly Code • light all nine lamps within six moves.",
    racing:"Dusk Sprint • steer through eight archways before three misses.",
  })) {
    const main=genre+".s";
    templates[genre]={main,describe,runtime:[{src:"lib/arcade.inc",dst:"arcade.inc"},{src:"lib/"+genre+".inc",dst:"scenery.inc"}]};
    await copy(join(here,"../atari5200",main),"examples/atari800/"+main);
    await copy(join(here,"../atari5200",genre+".inc"),"src/platforms/atari800/lib/"+genre+".inc");
  }
  await copy(join(here,"../atari5200/scenery.mjs"),"scenery.mjs");
  for (const file of ["MENTAL_MODEL.md","TROUBLESHOOTING.md"]) await copy(join(here,file),"src/platforms/atari800/"+file);
  for (const file of ["ATARI800-COPYING","EMSCRIPTEN-LICENSE","atari800-source.tar.gz"]) await copy(join(coreDir,file),file);
  for (const file of ["core.sh","atari800.patch","README.md","MENTAL_MODEL.md","TROUBLESHOOTING.md"]) await copy(join(here,file),file);
  await writeFile(join(stage,"package.json"),JSON.stringify({name:pkg,version,type:"module",
    description:"Atari 8-bit for romdev with atari800, Altirra firmware and five ca65 arcade games",
    repository:{type:"git",url:"git+https://github.com/monteslu/romdev.git",directory:"plugins/atari800"},
    license:"GPL-2.0-only",publishConfig:{access:"public"},romdev:{api:1,platform}}));
  const [{integrity,filename}]=JSON.parse(execFileSync("npm",["pack","--ignore-scripts","--json","--pack-destination",out],{cwd:stage}));
  const row={platform,displayName:"Atari 8-bit (400/800, XL/XE)",cpuState:"atari800-6502",api:1,coreName,pkg,version,integrity,
    archive:join(out,filename),extension:".car",language:"asm",toolchain:"atari800-ca65",
    coreOptions:{atari800_system:"800XL (64K)",atari800_ntscpal:"NTSC"},templates};
  const catalog=[row];
  await writeFile(join(out,"catalog.json"),JSON.stringify(catalog,null,2));
} finally {await rm(stage,{recursive:true,force:true});}

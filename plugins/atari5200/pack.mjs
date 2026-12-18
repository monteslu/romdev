// Usage: node pack.mjs CORE_DIR OUTPUT_DIR
import {execFileSync} from "node:child_process";
import {mkdtemp,writeFile,copyFile,mkdir,rm} from "node:fs/promises";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
const here = fileURLToPath(new URL(".",import.meta.url));
const [coreDir,out]=process.argv.slice(2,4).map(arg=>resolve(arg));
if(!out) throw Error("Supply the a5200 WASM directory and plugin output directory");
const pkg="romdev-plugin-atari5200", version="0.1.0", platform="atari5200", coreName="a5200";
const stage=await mkdtemp(join(tmpdir(),"romdev-atari5200-"));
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
  await copy(join(here,"arcade.inc"),"src/platforms/atari5200/lib/arcade.inc");
  for (const [genre,describe] of Object.entries({
    platformer:"Sunspire • leap between the bluffs to reach the hilltop pennant.",
    shmup:"Mist Wing • shoot eight invaders before three escape.",
    sports:"Moon Volley • score three points in a seaside rally.",
    puzzle:"Firefly Code • light all nine lamps within six moves.",
    racing:"Dusk Sprint • steer through eight archways before three misses.",
  })) {
    const main=genre+".s";
    templates[genre]={main,describe,runtime:[{src:"lib/arcade.inc",dst:"arcade.inc"},{src:"lib/"+genre+".inc",dst:"scenery.inc"}]};
    await copy(join(here,main),"examples/atari5200/"+main);
    await copy(join(here,genre+".inc"),"src/platforms/atari5200/lib/"+genre+".inc");
  }
  for (const file of ["MENTAL_MODEL.md","TROUBLESHOOTING.md"]) await copy(join(here,file),"src/platforms/atari5200/"+file);
  for (const file of ["A5200-COPYING","EMSCRIPTEN-LICENSE","a5200-source.tar.gz"]) await copy(join(coreDir,file),file);
  for (const file of ["core.sh","a5200.patch","README.md","scenery.mjs","MENTAL_MODEL.md","TROUBLESHOOTING.md"]) await copy(join(here,file),file);
  await writeFile(join(stage,"package.json"),JSON.stringify({name:pkg,version,type:"module",
    description:"Atari 5200 for romdev with a5200, Altirra firmware and five ca65 arcade games",
    repository:{type:"git",url:"git+https://github.com/monteslu/romdev.git",directory:"plugins/atari5200"},
    license:"GPL-2.0-only",publishConfig:{access:"public"},romdev:{api:1,platform}}));
  const [{integrity,filename}]=JSON.parse(execFileSync("npm",["pack","--ignore-scripts","--json","--pack-destination",out],{cwd:stage}));
  const row={platform,displayName:"Atari 5200 (a5200)",cpuState:"atari5200-6502",api:1,coreName,pkg,version,integrity,
    archive:join(out,filename),extension:".a52",language:"asm",toolchain:"atari5200-ca65",
    coreOptions:{a5200_bios:"internal"},templates};
  const catalog=[row];
  await writeFile(join(out,"catalog.json"),JSON.stringify(catalog,null,2));
} finally {await rm(stage,{recursive:true,force:true});}

// Usage: node pack.mjs CORE_DIR OUTPUT_DIR [--offline]
import {execFileSync} from "node:child_process";
import {mkdtemp,writeFile,copyFile,mkdir,rm} from "node:fs/promises";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
const here = fileURLToPath(new URL(".",import.meta.url));
const [coreDir,out]=process.argv.slice(2,4).map(arg=>resolve(arg));
if(!out) throw Error("Supply the Yabause WASM directory and plugin output directory");
const pkg="romdev-plugin-saturn", version="0.1.0", platform="saturn", coreName="yabause";
const stage=await mkdtemp(join(tmpdir(),"romdev-saturn-"));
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
  const templates={default:{main:"main.c",describe:"Neon Pass • dodge red crystals and catch twelve gold gems on the skyway."}};
  await copy(join(here,"main.c"),"examples/saturn/main.c");
  await copy(join(here,"arcade.h"),"src/platforms/saturn/lib/arcade.h");
  for (const [genre,describe] of Object.entries({
    platformer:"Cloud Reef • jump between islands to collect five stars.",
    shmup:"Aurora Wing • steer through incoming fire and destroy fifteen foes.",
    racing:"Sunline GP • steer and accelerate to beat the clock.",
    puzzle:"Prism Bloom • flip crosses of lights to solve three boards.",
    sports:"Polar Cup • time power shots and score five goals.",
  })) {
    const main=genre+".c";
    templates[genre]={main,describe,runtime:[{src:"lib/arcade.h",dst:"arcade.h"}]};
    await copy(join(here,main),"examples/saturn/"+main);
  }
  for (const file of ["MENTAL_MODEL.md","TROUBLESHOOTING.md"]) await copy(join(here,file),"src/platforms/saturn/"+file);
  for (const file of ["YABAUSE-COPYING","EMSCRIPTEN-LICENSE","yabause-source.tar.gz"]) await copy(join(coreDir,file),file);
  for (const file of ["core.sh","README.md"]) await copy(join(here,file),file);
  await writeFile(join(stage,"package.json"),JSON.stringify({name:pkg,version,type:"module",
    description:"Sega Saturn for romdev with Yabause, a C disc builder and six playable starters",
    repository:{type:"git",url:"git+https://github.com/monteslu/romdev.git",directory:"plugins/saturn"},
    license:"GPL-2.0-only",publishConfig:{access:"public"},romdev:{api:1,platform}}));
  const [{integrity,filename}]=JSON.parse(execFileSync("npm",["pack","--ignore-scripts","--json","--pack-destination",out],{cwd:stage}));
  const row={platform,displayName:"Sega Saturn (Yabause)",cpuState:"saturn-sh2",api:1,coreName,pkg,version,integrity,
    archive:join(out,filename),extension:".iso",language:"c",toolchain:"sh2-gcc",
    requires:["romdev-toolchain-sh-gcc"],
    coreOptions:{yabause_force_hle_bios:"enabled",yabause_frameskip:"disabled"},
    templates};
  const catalog=[row];
  if (process.argv.includes("--offline")) {
    const {sharedPackage}=await import("../../packages/romdevtools/src/plugins/catalog.js");
    const {official,...pin}=sharedPackage(row.requires[0]);
    if (!official) throw Error("Only the official compiler pin can be mirrored");
    const [{filename,integrity}]=JSON.parse(execFileSync("npm",["pack","--ignore-scripts","--json","--pack-destination",out],
      {cwd:join(here,"../../packages",pin.pkg)}));
    if (integrity!==pin.integrity) throw Error("Local compiler pack differs from the official pin");
    catalog.push({...pin,archive:join(out,filename)});
  }
  await writeFile(join(out,"catalog.json"),JSON.stringify(catalog,null,2));
} finally {await rm(stage,{recursive:true,force:true});}

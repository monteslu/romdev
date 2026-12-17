// Usage: node pack.mjs CORE_DIR OUTPUT_DIR
import {execFileSync} from "node:child_process";
import {mkdtemp,writeFile,copyFile,mkdir,rm} from "node:fs/promises";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
const here = fileURLToPath(new URL(".",import.meta.url));
const [coreDir,out]=process.argv.slice(2,4).map(arg=>resolve(arg));
if(!out) throw Error("Supply the MINIVMAC WASM directory and plugin output directory");
const pkg="romdev-plugin-mac", version="0.1.0", platform="mac", coreName="minivmac";
const stage=await mkdtemp(join(tmpdir(),"romdev-mac-"));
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
  const templates={default:{main:"main.c",describe:"Night Signal • shoot seven falling comets over the observatory."}};
  await copy(join(here,"main.c"),"examples/mac/main.c");
  for (const file of ["MENTAL_MODEL.md","TROUBLESHOOTING.md"]) await copy(join(here,file),"src/platforms/mac/"+file);
  for (const file of ["MINIVMAC-COPYING","EMSCRIPTEN-LICENSE","minivmac-source.tar.gz","common-source.tar.gz"]) await copy(join(coreDir,file),file);
  for (const file of ["core.sh","minivmac.patch","README.md"]) await copy(join(here,file),file);
  await writeFile(join(stage,"package.json"),JSON.stringify({name:pkg,version,type:"module",
    description:"Classic Mac homebrew preview with Mini vMac and Night Signal",
    repository:{type:"git",url:"git+https://github.com/monteslu/romdev.git",directory:"plugins/mac"},
    license:"GPL-2.0-only",private:true,romdev:{api:1,platform}}));
  const [{integrity,filename}]=JSON.parse(execFileSync("npm",["pack","--ignore-scripts","--json","--pack-destination",out],{cwd:stage}));
  const row={platform,displayName:"Macintosh II (Mini vMac)",cpuState:"mac-m68k",api:1,coreName,pkg,version,integrity,
    archive:join(out,filename),extension:".bin",language:"c",additionalLanguages:["asm"],toolchain:"mac-m68k-gcc",
    templates};
  const catalog=[row];
  await writeFile(join(out,"catalog.json"),JSON.stringify(catalog,null,2));
} finally {await rm(stage,{recursive:true,force:true});}

// CI runs before npm has the next plugin versions. Exercise installation and
// forking from tracked sources without building or executing a WASM core.
// Release checks supply ROMDEV_PLUGIN_CATALOG to use the actual packs instead.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { c } from "tar";

export async function starterArchives(root) {
  const tools = fileURLToPath(new URL("../../", import.meta.url));
  const pins = JSON.parse(await readFile(path.join(tools,"src/plugins/official.json"),"utf8"));
  const catalog = [];
  for (const pin of pins.filter(p=>p.api)) {
    const id = pin.platform;
    const src = id==="psp" ? path.join(tools,"scripts/psp") : path.resolve(tools,"../../plugins",id);
    const stage = path.join(root,id);
    const pkg = path.join(stage,"package");
    const guides = path.join("src/platforms",id);
    const copy = async (out,input) => {
      const target=path.join(pkg,out);
      await mkdir(path.dirname(target),{recursive:true});
      await copyFile(path.join(src,input),target);
    };
    for (const guide of ["MENTAL_MODEL.md","TROUBLESHOOTING.md"]) {
      await copy(path.join(guides,guide),id==="dos" ? path.join(guides,guide) : guide);
    }
    // Match plugins/atari800/pack.mjs. The games and scenery are shared
    // with the 5200, while the computer supplies its own arcade kernel.
    const gameSource = file => id === "atari800" ? path.join("../atari5200",file) : file;
    for (const entry of Object.values(pin.templates)) {
      const main = path.join("examples",id,entry.main);
      await copy(main,id==="dos" ? main : gameSource(entry.main));
      for (const file of entry.runtime ?? []) {
        const name = path.basename(file.src);
        const input = name === "arcade.inc" ? name : gameSource(name);
        await copy(path.join(guides,file.src),id==="dos" ? path.join(guides,file.src) : input);
      }
    }
    await copy("build.mjs","build.mjs");
    await writeFile(path.join(pkg,"package.json"),JSON.stringify({
      name:pin.pkg, version:pin.version, romdev:{api:pin.api,platform:id},
    }));
    if (pin.systemDir) await mkdir(path.join(pkg,pin.systemDir),{recursive:true});
    await mkdir(path.join(pkg,"wasm"));
    for (const ext of ["js","wasm"]) {
      await writeFile(path.join(pkg,"wasm",pin.coreName+"_libretro."+ext),"fixture for file copy tests only");
    }
    const archive = path.join(stage,"source.tgz");
    await c({cwd:stage,file:archive,gzip:true},["package"]);
    const integrity = "sha512-"+createHash("sha512").update(await readFile(archive)).digest("base64");
    // These source-only fixtures never invoke a compiler. Release checks
    // exercise the real dependency graph with the complete catalog.
    catalog.push({...pin,requires:undefined,archive,integrity});
  }
  const file=path.join(root,"catalog.json");
  await writeFile(file,JSON.stringify(catalog));
  return file;
}

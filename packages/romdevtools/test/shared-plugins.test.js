import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdir,mkdtemp,writeFile,readFile,rm,readdir} from "node:fs/promises";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";
import {c} from "tar";

test("two plugins install one verified shared artifact, repair it and reuse it offline",async t=>{
  const root=await mkdtemp(join(tmpdir(),"romdev-shared-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const config=join(root,"catalog.json"), cache=join(root,"cache");
  process.env.ROMDEV_PLUGIN_DIR=cache;
  process.env.ROMDEV_PLUGIN_CATALOG=config;
  process.env.ROMDEV_PLUGIN_OFFLINE="1";
  async function fixture(row,files) {
    const dir=join(root,row.pkg);
    const manifest={name:row.pkg,version:"1.0.0",scripts:{postinstall:"exit 1"},dependencies:{ignored:"*"}};
    if (row.api) manifest.romdev={platform:row.platform,api:row.api};
    for(const [file,text] of Object.entries({...files,"package.json":JSON.stringify(manifest)})) {
      const dest=join(dir,"package",file);
      await mkdir(dirname(dest),{recursive:true});
      await writeFile(dest,text);
    }
    const archive=dir+".tgz";
    await c({cwd:dir,file:archive,gzip:true},["package"]);
    const integrity="sha512-"+createHash("sha512").update(await readFile(archive)).digest("base64");
    return {...row,archive,integrity,version:manifest.version};
  }
  const dep=await fixture({kind:"shared",pkg:"compiler",files:["wasm/tool"]},{"wasm/tool":"verified"});
  const consumers=await Promise.all(["alpha","beta"].map(platform=>fixture({
    platform,pkg:"preview-"+platform,api:1,displayName:platform,extension:".bin",coreName:"test",
    language:"c",toolchain:"cc-"+platform,requires:["compiler"],
  },{"build.mjs":"export const build=(args,tools)=>tools.dependencies.compiler;",
    "wasm/test_libretro.js":"example","wasm/test_libretro.wasm":"example"})));
  for (const [i,invalid] of [
    [consumers[0]], [dep,dep], [{...dep,files:["../escape"]}], [{...dep,version:"latest"}],
    [{...dep,requires:["compiler"]}],[{...dep,pkg:"romdev-toolchain-sh-gcc"}],
  ].entries()) {
    await writeFile(config,JSON.stringify(invalid));
    await assert.rejects(import("../src/plugins/catalog.js?bad="+i));
  }
  await writeFile(config,JSON.stringify([...consumers,dep]));
  const {packageDir,pluginFor,sharedPackage,fallbackFor}=await import("../src/plugins/catalog.js");
  const {installationStatus,ensureInstalled,installed,pluginBuilder}=await import("../src/plugins/install.js");
  const a=pluginFor("alpha"),b=pluginFor("beta");
  const dir=packageDir(sharedPackage(dep.pkg));
  assert.equal(installationStatus(a),"local");
  assert.equal(installationStatus(fallbackFor("dreamcast")),"offline");
  await assert.rejects(readdir(cache),{code:"ENOENT"});
  const original=await readFile(dep.archive);
  await writeFile(dep.archive,"invalid");
  await assert.rejects(ensureInstalled(a),/integrity/i);
  assert.equal(installed(a),false);
  await writeFile(dep.archive,original);
  await Promise.all([ensureInstalled(a),ensureInstalled(b)]);
  assert.equal((await pluginBuilder("alpha")).build({}),dir);
  assert.equal((await pluginBuilder("beta")).build({}),dir);
  assert.equal((await readdir(dirname(dir))).length,1);
  await rm(join(dir,"wasm/tool"));
  assert.equal(installed(a),false);
  assert.equal(installed(b),false);
  await ensureInstalled(b);
  await rm(dep.archive);
  assert.equal(installationStatus(a),"ready");
  await ensureInstalled(a);
  assert.equal(await readFile(join(dir,"wasm/tool"),"utf8"),"verified");
});

test("Dreamcast and Saturn share one compiler pin and remain discoverable offline",async()=>{
  const manifest=JSON.parse(await readFile(new URL("../package.json",import.meta.url)));
  const {listPlatformsCore}=await import("../src/mcp/tools/platforms.js");
  const dc=listPlatformsCore({platform:"dreamcast",slim:true});
  assert.equal(dc.plugin.status,"offline");
  assert.deepEqual(dc.plugin.examples,{op:"list",platform:"dreamcast"});
  assert.ok(dc.toolchains.some(t=>t.id==="sh-elf-gcc" && t.tier==="plugin"));
  assert.equal(dc.plugin.package,"romdev-core-flycast");
  assert.equal(dc.plugin.dependencies[0].package,"romdev-toolchain-sh-gcc");
  const saturn=listPlatformsCore({platform:"saturn",slim:true});
  assert.equal(saturn.plugin.status,"offline");
  assert.equal(saturn.plugin.package,"romdev-plugin-saturn");
  assert.deepEqual(saturn.plugin.dependencies,dc.plugin.dependencies);
  for(const name of [dc.plugin.package,saturn.plugin.package,dc.plugin.dependencies[0].package]) {
    assert.ok(!(name in manifest.dependencies));
  }
});

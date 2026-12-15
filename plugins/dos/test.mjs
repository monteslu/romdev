import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp, readFile, rm} from "node:fs/promises";
import path from "node:path";
import {pack} from "./scripts/catalog.mjs";
import {build} from "./build.mjs";

test("flat COM assembly, errors and image size", async () => {
  const code = await build({source:"bits 16\norg 100h\nmov ax,4c00h\nint 21h"});
  assert.deepEqual([...code.binary],[184,0,76,205,33]);
  assert.equal((await build({source:"notanopcode ax,dx"})).ok,false);
  assert.equal((await build({source:"times 65536 db 0"})).ok,false);
});

test("cold install, fork, assemble, run, input, PC speaker and ROM reload", async t => {
  const root = await mkdtemp(path.join(import.meta.dirname,"build.test-"));
  t.after(() => rm(root,{recursive:true,force:true}));
  process.env.ROMDEV_PLUGIN_DIR = path.join(root,"cache");
  process.env.ROMDEV_PLUGIN_OFFLINE = "1";
  process.env.ROMDEV_PLUGIN_CATALOG = await pack(root);
  const {buildToolRegistry,runTool} = await import("../../packages/romdevtools/src/http/tool-registry.js");
  const {getHost,clearHost} = await import("../../packages/romdevtools/src/mcp/state.js");
  const key = "dos-offline-test";
  const registry = buildToolRegistry(key);
  const platform = "dos";
  const call = async (name,args) => {
    const response = await runTool(registry.get(name),args,key);
    assert.ok(response.ok, response.error);
    return response.result;
  };
  try {
    const project = path.join(root,"project");
    const status = () => call("platform",{op:"list",platform,slim:true});
    assert.equal((await status()).plugin.installed,false);
    await call("examples",{op:"fork",example:"dos/default",name:"Skywire",path:project});
    assert.equal((await status()).plugin.installed,true);
    assert.match(await readFile(path.join(project,"main.asm"),"utf8"),/SKYWIRE/);
    await call("build",{output:"run",platform,path:project,frames:30});
    const host = getHost(key);
    // Pink wing pixels identify the player's horizontal position.
    const playerX = () => {
      const {width,height,rgba} = host.screenshotRgba();
      const y = Math.floor(height * 168 / 200);
      for(let x=0;x<width;x++){
        const i = (y*width+x)*4;
        if(rgba[i]>220 && rgba[i+1]<120 && rgba[i+2]>180) return x;
      }
      throw new Error("No hovercraft on screen");
    };
    const initial = playerX();
    await call("frame",{op:"screenshot",path:path.join(root,"screen.png")});
    assert.ok((await readFile(path.join(root,"screen.png"))).length > 512);
    await call("input",{op:"press",button:"right",frames:6});
    const moved = playerX();
    assert.ok(moved > initial);
    host.stepFrames(8);
    const stopped = playerX();
    host.stepFrames(8);
    assert.equal(playerX(),stopped);
    const outputPath = path.join(root,"game.com");
    const result = await call("build",{output:"rom",platform,path:project,outputPath});
    assert.ok(result.ok,result.log);
    await call("loadMedia",{platform,path:outputPath});
    const fresh = getHost(key);
    fresh.state.audioRing.length=0;
    fresh.stepFrames(120);
    assert.ok(fresh.state.audioRing.some(chunk => chunk.some(v => Math.abs(v)>100)));
    assert.equal(fresh.readMemory("system_ram",0,128).length,128);
  } finally {
    clearHost(key);
  }
});

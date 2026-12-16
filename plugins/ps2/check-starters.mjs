// Fresh offline installation. Exercise forks with runtime headers and
// validate inputs against EE RAM, visible animation and the SPU2 mix.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { starters } from "./starters.mjs";
import { checkAudio } from "./playthrough.mjs";

const work = path.resolve(process.argv[2]);
const temp = await mkdtemp(path.join(work, "starters-"));
process.env.ROMDEV_PLUGIN_CATALOG = path.join(work, "catalog.json");
process.env.ROMDEV_PLUGIN_DIR = path.join(temp, "plugins");
process.env.ROMDEV_PLUGIN_OFFLINE = "1";
process.env.ROM_DEV_WASM_POOL_SIZE = "1";
const { buildToolRegistry, runTool } = await import("../../packages/romdevtools/src/http/tool-registry.js");
const { clearHost, getHost } = await import("../../packages/romdevtools/src/mcp/state.js");
const key = "ps2-starters";
const tools = buildToolRegistry(key);
async function call(name,args) {
  const res = await runTool(tools.get(name),args,key);
  assert.ok(res.ok, res.error || res.result?.log);
  return res.result;
}
try {
  for (const id of Object.keys(starters)) {
    const game = await call("examples",{op:"fork",example:"ps2/"+id,name:id,path:path.join(temp,id)});
    const build = await call("build",{ ...game.build, frames:24 });
    assert.ok(getHost(key), JSON.stringify(build).slice(0,500));
    const host = getHost(key);
    const word = i => Buffer.from(host.readMemory("system_ram",0x200000+i*4,4)).readUInt32LE();
    const first = host.screenshotRgba();
    assert.equal(first.width,320);
    assert.equal(first.height,240);
    const advance = (frames,input={}) => {
      host.setInput({ports:[input]});
      host.stepFrames(frames);
    };
    const pulse = (input,frames=2) => { advance(frames,input); advance(2); };
    const start = word(0);
    console.log(id, start);
    if (id==="platformer") {
      pulse({right:true},14);
      assert.equal(word(2),1);
      for (const frames of [26,30,30,31]) {
        pulse({right:true,b:true},frames);
        advance(6);
      }
      assert.equal(word(2),5);
      pulse({left:true},138);
      assert.equal(word(4),1);
      pulse({b:true});
      assert.equal(word(2),0);
      pulse({right:true,b:true},38);
    } else if (id==="shmup") {
      pulse({b:true},28);
      assert.ok(word(2)>0);
    } else if (id==="sports") {
      pulse({right:true,b:true},10);
      assert.ok(word(1)>160 && word(6)<185);
    } else if (id==="racing") {
      pulse({b:true},40);
      assert.ok(word(2)>60 && word(3)>60);
    } else if (id==="puzzle") {
      pulse({b:true}); pulse({right:true}); pulse({down:true});
      assert.equal(word(1),5);
      pulse({b:true});
      assert.equal(word(2),1);
    }
    await call("frame",{op:"screenshot",path:path.join(work,id+".png")});
    assert.notDeepEqual(host.screenshotRgba().rgba,first.rgba);
    assert.ok(word(0)>start);
    checkAudio(host);
    if(id==="puzzle") {
      const play = cells => {
        for(const c of cells) {
          for(let i=0;i<3 && word(1)%4!==c%4;i++) pulse({right:true});
          for(let i=0;i<3 && (word(1)>>2)!==(c>>2);i++) pulse({down:true});
          pulse({b:true});
        }
      };
      play([1,7,12]);
      assert.equal(word(2),2);
      play([0,6,9,15]);
      assert.equal(word(4),1);
      pulse({b:true});
      assert.equal(word(2),0);
      play(Array(10).fill(0));
      assert.equal(word(4),0xffffffff);
    }
    clearHost(key);
  }
} finally {
  clearHost(key);
  await rm(temp,{recursive:true,force:true});
}

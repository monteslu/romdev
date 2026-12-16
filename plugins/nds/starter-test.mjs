// Exercise actual installed forks through romdev with a clean offline cache.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const [, , catalog, output, ...only] = process.argv;
if (!catalog) throw Error("usage: node starter-test.mjs catalog.json [evidence-dir [genre ...]]");
const root=await mkdtemp(path.join(tmpdir(),"starters-nds-"));
process.env.ROMDEV_PLUGIN_DIR=path.join(root,"cache");
process.env.ROMDEV_PLUGIN_CATALOG=path.resolve(catalog);
process.env.ROMDEV_PLUGIN_OFFLINE="1";
process.env.ROM_DEV_WASM_POOL_SIZE="1";
try {
  const { buildToolRegistry, runTool } = await import("../../packages/romdevtools/src/http/tool-registry.js");
  const { getHost, clearHost } = await import("../../packages/romdevtools/src/mcp/state.js");
  const key="ds-starters", tools=buildToolRegistry(key);
  const call=async (tool,args)=>{
    const res=await runTool(tools.get(tool),args,key);
    assert.ok(res.ok,res.result?.log || res.error);
    return res.result;
  };
  if (output) await mkdir(output,{recursive:true});
  const names={platformer:"Cloudbound",shmup:"Nova Wasp",sports:"Reef Rally",racing:"Jet Mile",puzzle:"Halo Grid"};
  for (const id of (only.length?only:["platformer","shmup","racing","sports","puzzle"])) {
    try {
      const project=path.join(root,id);
      const fork=await call("examples",{op:"fork",example:"nds/"+id,name:names[id],path:project});
      const built=await call("build",fork.exportRom);
      assert.ok(built.ok,built.log);
      await call("loadMedia",{platform:"nds",path:fork.exportRom.outputPath});
      const host=getHost(key);
      host.stepFrames(140);
      const shot=async label=>{
        const {width,height,rgba}=host.screenshotRgba();
        assert.deepEqual([width,height],[256,384]);
        if(output)await writeFile(path.join(output,id+"-"+label+".png"),Buffer.from(host.screenshot().pngBase64,"base64"));
        return Buffer.from(rgba);
      };
      const before=await shot("boot");
      const mark=(buf,x,y)=>buf.readUInt32LE(4*(y*256+x));
      assert.notEqual(mark(before,10,146),mark(before,10,148),"upper HUD");
      if(id==="puzzle")await call("input",{op:"pointer",x:68,y:36,left:true});
      else await call("input",{op:"set",ports:[{right:true,a:true}]});
      host.stepFrames(id==="puzzle"?35:12);
      const after=await shot("play");
      // Check the old player position, or the first goal lamp after the
      // opening touch. An animated opponent or scrolling road is insufficient.
      const [x,y]={platformer:[28,357],shmup:[128,345],racing:[128,350],
        sports:[128,361],puzzle:[50,156]}[id];
      assert.notEqual(mark(after,x,y),mark(before,x,y),id+" did not respond to input");
      assert.ok(host.state.audioRing.some(chunk=>chunk.some(n=>n)),"silent "+id);
      console.log(id,"passed");
    } finally {
      clearHost(key);
    }
  }
} finally {
  await rm(root,{recursive:true,force:true});
}

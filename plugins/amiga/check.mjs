// Acceptance through romdev's registered tools. No standalone emulator.
import assert from "node:assert/strict";
import {resolve,join} from "node:path";
import {readFile,mkdir} from "node:fs/promises";
import {buildToolRegistry,runTool} from "../../packages/romdevtools/src/http/tool-registry.js";
import {clearHost} from "../../packages/romdevtools/src/mcp/state.js";
import {adf,checksum,diskBytes} from "./build.mjs";
const key="amiga-acceptance",tools=buildToolRegistry(key);
const out=resolve(process.argv[2]);
await mkdir(out,{recursive:true});
async function call(name,args) {
  const response=await runTool(tools.get(name),args,key);
  assert.ok(response.ok && response.result?.ok!==false,response.result?.log || response.error);
  return response.result;
}
async function status() {
  const {hex}=await call("memory",{op:"read",region:"system_ram",offset:0x30000,length:16,inline:true});
  const ram=Buffer.from(hex,"hex");
  assert.equal(ram.readUInt16BE(0),0xf3aa);
  const [tick,x,y,score,miss,joy,fire]=Array.from({length:7},(_,i)=>ram.readUInt16BE(2+2*i));
  return {tick,x,y,score,miss,joy,fire};
}
const step=(frames,...keys)=>({frames,input:{ports:[Object.fromEntries(keys.map(k=>[k,true]))]}});
const seq=steps=>call("input",{op:"sequence",steps});
const shot=name=>call("frame",{op:"screenshot",path:join(out,name+".png")});
const close=()=>clearHost(key);

try {
  const fork=await call("examples",{op:"fork",example:"amiga/default",name:"StarFerry",path:join(out,"project")});
  const {outputPath}=await call("build",{...fork.exportRom,outputPath:join(out,"StarFerry.adf")});
  await call("loadMedia",{platform:"amiga",path:outputPath});
  await call("frame",{op:"step",frames:800});
  const disk=await readFile(outputPath);
  assert.equal(disk.length,diskBytes);
  assert.equal(checksum(disk),0);
  assert.throws(()=>adf(Buffer.alloc(1013),Buffer.alloc(4)));
  const start=await status();
  assert.equal(start.x,160);
  await shot("bay");
  await call("state",{op:"save",name:"start"});
  await seq([step(20,"right","b")]);
  const right=await status();
  assert.ok(right.x>start.x && right.fire===1);
  await seq([step(20,"left"),step(4)]);
  const back=await status();
  assert.ok(back.x<right.x && back.fire===0);
  const sound=await call("audioDebug",{op:"record",frames:180,path:join(out,"catch.wav")});
  assert.ok(sound.peak>0 && !sound.silent);
  const caught=await status();
  console.log({start,right,back,caught,peak:sound.peak});
  assert.equal(caught.score,1);
  await seq([step(220,"left"),step(900)]);
  const lost=await status();
  console.log({lost});
  assert.equal(lost.miss,3);
  await seq([step(8,"b"),step(4)]);
  const restart=await status();
  assert.equal(restart.miss,0);
  assert.equal(restart.score,0);
  await call("state",{op:"load",name:"start",render:false,probeLiveness:false});
  // PUAE runs its emulation loop during unserialize, advancing one update here.
  const restored=await status();
  assert.deepEqual(restored,{...start,tick:start.tick+1,y:start.y+1});
  await seq([step(30,"right","b")]);
  const replay=await status();
  assert.ok(replay.x>restored.x && replay.fire===1);
  await call("state",{op:"load",name:"start",render:false,probeLiveness:false});
  assert.deepEqual(await status(),restored);
  await seq([step(30,"right","b")]);
  assert.deepEqual(await status(),replay);
  console.log("Star Ferry passed",out);
} finally {await close();}

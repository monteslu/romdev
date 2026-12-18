import {PNG} from "pngjs";
import {macBinary} from "./build.mjs";
// Acceptance through romdev's registered tools. No standalone emulator.
import assert from "node:assert/strict";
import {resolve,join} from "node:path";
import {mkdir} from "node:fs/promises";
import {buildToolRegistry,runTool} from "../../packages/romdevtools/src/http/tool-registry.js";
import {clearHost} from "../../packages/romdevtools/src/mcp/state.js";

const key="mac-acceptance",tools=buildToolRegistry(key);
const out=resolve(process.argv[2]);
await mkdir(out,{recursive:true});
async function call(name,args) {
  const response=await runTool(tools.get(name),args,key);
  assert.ok(response.ok && response.result?.ok!==false,response.result?.log || response.error);
  return response.result;
}
async function status() {
  const {hex}=await call("memory",{op:"read",region:"system_ram",offset:0x20000,length:16,inline:true});
  const ram=Buffer.from(hex,"hex");
  assert.equal(ram.readUInt16BE(0),0x4d43);
  const [x,y,score,lives,target]=Array.from({length:5},(_,i)=>ram.readUInt16BE(2+2*i));
  return {x,y,score,lives,target};
}
const step=(frames,...keys)=>({frames,input:{ports:[Object.fromEntries(keys.map(k=>[k,true]))]}});
const seq=steps=>call("input",{op:"sequence",steps});
const shot=name=>call("frame",{op:"screenshot",path:join(out,name+".png")});
const close=()=>clearHost(key);

try {
  const fork=await call("examples",{op:"fork",example:"mac/default",name:"NightSignal",path:join(out,"project")});
  const nightRun=await call("build",fork.testGameplay);
  assert.equal(nightRun.review?.passed,true,JSON.stringify(nightRun.review));
  const {outputPath}=await call("build",{...fork.exportRom,outputPath:join(out,"NightSignal.bin")});
  await call("loadMedia",{platform:"mac",path:outputPath});
  await seq([step(120)]);
  const cpu=await call("cpu",{op:"read"});
  assert.ok(cpu.pc>=65536 && cpu.pc<98304);
  assert.equal((await status()).x,320);
  await shot("sky");
  await seq([step(5,"b")]);
  const sound=await call("audioDebug",{op:"record",frames:180,path:join(out,"hit.wav")});
  console.log(await status(),sound.peak);
  assert.ok(sound.peak>0 && !sound.silent);
  assert.equal((await status()).score,1);
  await seq([step(20,"right")]);
  assert.ok((await status()).x>320);
  await seq([step(800)]);
  assert.equal((await status()).lives,0);
  await seq([step(3,"b"),step(120)]);
  assert.equal((await status()).lives,3);
  await call("loadMedia",{platform:"mac",path:outputPath});
  await seq([step(120)]);
  assert.deepEqual(await status(),{x:320,y:80,score:0,lives:3,target:320});
  for(let i=0;i<180;i++){
    const {x,target,score,lives}=await status();
    assert.equal(lives,3);
    if(score===7)break;
    const d=target-x;
    await seq([Math.abs(d)<=10?step(8,"b"):step(Math.min(12,Math.floor(Math.abs(d)/4)),d<0?"left":"right")]);
  }
  console.log(await status());
  assert.equal((await status()).score,7);
  await shot("win");
  console.log("Night Signal passed",out);
  const {readFile,writeFile}=await import("node:fs/promises");
  const path=join(out,"color");
  await mkdir(path,{recursive:true});
  await writeFile(join(path,"main.c"),await readFile(new URL("color-test.c",import.meta.url)));
  const data=Buffer.alloc(129);
  assert.throws(()=>macBinary(Buffer.alloc(2),Buffer.alloc(0x2c0001)),/data fork/);
  data[0]=3;data[1]=5;data[128]=254;
  await writeFile(join(path,"data.bin"),data);
  const color=await call("build",{platform:"mac",path,output:"project",language:"c",outputPath:join(out,"Color.bin")});
  await call("loadMedia",{platform:"mac",path:color.outputPath});
  for(const [frames,depth] of [[24,32],[40,16],[40,8],[40,1]]){
    await seq([step(frames)]);
    const {hex}=await call("memory",{op:"read",region:"system_ram",offset:0x20000,length:2,inline:true});
    const result=parseInt(hex,16);
    assert.equal(result,10*depth,"color-test.c failed at line "+result+" for depth "+depth);
    await shot("depth-"+depth);
    const png=PNG.sync.read(await readFile(join(out,"depth-"+depth+".png")));
    assert.deepEqual([png.width,png.height],[640,480]);
    const offset=depth===8?0:png.data.length-4;
    const rgb={1:[255,255,255],8:[0,0,255],16:[0,255,0],32:[255,0,0]};
    assert.deepEqual([...png.data.subarray(offset,offset+3)],rgb[depth]);
  }
  console.log("QuickDraw and data fork passed",out);
  const sample=await call("examples",{op:"fork",example:"mac/color",name:"Aurora",path:join(out,"aurora")});
  const auroraRun=await call("build",sample.testGameplay);
  assert.equal(auroraRun.review?.passed,true,JSON.stringify(auroraRun.review));
  const demo=await call("build",{...sample.exportRom,outputPath:join(out,"Aurora.bin")});
  await call("loadMedia",{platform:"mac",path:demo.outputPath});
  await seq([step(45),step(24,"right","b")]);
  const x=await call("memory",{op:"read",region:"system_ram",offset:0x20000,length:2,inline:true});
  assert.ok(parseInt(x.hex,16)>320);
  await shot("aurora");
  console.log("Aurora movement passed",out);
} finally {await close();}

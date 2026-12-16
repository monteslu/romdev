// Acceptance through romdev's registered tools. No standalone emulator.
import assert from "node:assert/strict";
import {resolve,join} from "node:path";
import {mkdir,writeFile} from "node:fs/promises";
import {buildToolRegistry,runTool} from "../../packages/romdevtools/src/http/tool-registry.js";
import {clearHost} from "../../packages/romdevtools/src/mcp/state.js";
const key="neon-pass",tools=buildToolRegistry(key);
const out=resolve(process.argv[2]);
await mkdir(out,{recursive:true});
async function call(name,args) {
  const response=await runTool(tools.get(name),args,key);
  assert.ok(response.ok && response.result?.ok!==false,response.error ?? response.result?.log);
  return response.result;
}
async function status() {
  const {hex}=await call("memory",{op:"read",region:"system_ram",offset:0xff800,length:14,inline:true});
  const ram=Buffer.from(hex,"hex");
  assert.equal(ram.readUInt16LE(0),0xbeef);
  const [mode,tick,x,score,shields,lane]=Array.from({length:6},(_,i)=>ram.readInt16LE(2+2*i));
  return {mode,tick,x,score,shields,lane};
}
const step=(frames,key)=>({frames,input:{ports:[key?{[key]:true}:{}]}});
const seq=steps=>call("input",{op:"sequence",steps});
const shot=name=>call("frame",{op:"screenshot",path:join(out,name+".png")});
try {
  const fork=await call("examples",{op:"fork",example:"saturn/default",name:"NeonPass",path:join(out,"project")});
  const {outputPath}=await call("build",{...fork.exportRom,outputPath:join(out,"NeonPass.iso")});
  await call("loadMedia",{platform:"saturn",path:outputPath});
  await call("frame",{op:"step",frames:80});
  const title=await status();
  console.log({title});
  assert.equal(title.mode,0);
  await shot("title");
  const steps=[step(6,"start"),step(58),step(25,"left"),step(12)];
  await seq(steps);
  const first=await status();
  console.log({first});
  assert.equal(first.mode,1);
  assert.ok(first.x<0);
  assert.equal(first.score,1);
  await shot("race");
  await seq([step(12,"right"),step(10)]);
  assert.equal((await status()).lane,0);
  const sound=await call("audioDebug",{op:"record",frames:90,path:join(out,"game.wav")});
  assert.ok(sound.peak>0 && !sound.silent);
  console.log("peak",sound.peak);
  const measured=await call("frame",{op:"timing",frames:3600,window:600});
  await writeFile(join(out,"timing.json"),JSON.stringify(measured,null,2));
  const lost=await status();
  console.log({lost});
  assert.equal(lost.mode,2);
  await shot("loss");
  await seq([step(5,"start"),step(5)]);
  const again=await status();
  assert.equal(again.mode,1);
  assert.equal(again.score,0);
  assert.equal(again.shields,3);
  // Fixed checkpoint frames for the original course. Move between contacts
  // using controller edges only. Each pair gives a crossing and a safe lane.
  const route=[[95,-1],[143,1],[191,-1],[238,0],[285,0],[332,1],[378,0],[424,0],[469,-1],[514,1],[558,0],[602,0],[645,1],[688,0],[730,-1],[772,0],[813,0],[854,0],[894,-1],[934,0],[973,0],[1012,0],[1050,1]];
  const drive=[];
  let frame=9,lane=0;
  for (const [cross,target] of route) {
    while (lane!==target) {
      const dir=Math.sign(target-lane);
      drive.push(step(3,dir<0?"left":"right"),step(3));
      frame+=6;
      lane+=dir;
    }
    drive.push(step(cross+8-frame));
    frame=cross+8;
  }
  const start=performance.now();
  await seq(drive);
  const elapsed=performance.now()-start;
  const won=await status();
  console.log({won,playFps:Math.round((frame-9)*1000/elapsed)});
  assert.equal(won.mode,3);
  assert.equal(won.score,12);
  assert.equal(won.shields,3);
  await shot("win");
  if (process.argv.includes("--video")) {
    await call("loadMedia",{platform:"saturn",path:outputPath});
    const clip=await call("frame",{op:"video",frames:480,warmup:80,
      steps:[step(132),step(5,"start"),step(5),...drive],path:join(out,"NeonPass.mp4"),video:{scale:3}});
    console.log({audio:clip.audio,frames:clip.frames});
    assert.ok(clip.audio?.peak>0);
  }
} finally {
  await clearHost(key);
}

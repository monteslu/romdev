import assert from "node:assert/strict";
import {join} from "node:path";
import {readFile} from "node:fs/promises";
import {adf,checksum,diskBytes} from "./build.mjs";
import {out,call,status,step,seq,shot,close} from "./acceptance.mjs";
try {
  const fork=await call("examples",{op:"fork",example:"amiga/default",name:"StarFerry",path:join(out,"project")});
  const {outputPath}=await call("build",{...fork.exportRom,outputPath:join(out,"StarFerry.adf")});
  const loaded=await call("loadMedia",{platform:"amiga",path:outputPath});
  assert.equal(loaded.mediaKind,"disk");
  await call("frame",{op:"step",frames:800});
  const disk=await readFile(outputPath);
  assert.equal(disk.length,diskBytes);
  assert.equal(checksum(disk),0);
  assert.throws(()=>adf(Buffer.alloc(1013),Buffer.alloc(4)));
  const cpu=await call("cpu",{op:"read"});
  assert.ok(cpu.pc>=0x40000 && cpu.pc<0x6c000);
  assert.ok(cpu.sp>=0x6c000 && cpu.sp<=0x70000);
  assert.equal(cpu.flags.S,true);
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

// A standalone assembly project should also survive cold boot. Omit frames
// here to check the default through the registered build tool.
try {
  const result=await call("build",{output:"run",platform:"amiga",language:"asm",
    source:".text\n.global main\nmain:\n move.l #0x12345678,0x30000\n move.w #0x0ac,0xdff180\n bra main\n",
    outputPath:join(out,"Assembly.adf")});
  assert.equal(result.framesRun,850);
  const value=await call("memory",{op:"read",region:"system_ram",offset:0x30000,length:4,inline:true});
  assert.equal(value.hex,"12345678");
} finally {await close();}

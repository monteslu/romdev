import assert from "node:assert/strict";
import {join} from "node:path";
import {writeFile} from "node:fs/promises";
import {out, call, status, step, seq, shot, close} from "./acceptance.mjs";

try {
  const fork=await call("examples",{op:"fork",example:"saturn/default",name:"NeonPass",path:join(out,"project")});
  const {outputPath}=await call("build",{...fork.exportRom,outputPath:join(out,"NeonPass.iso")});
  await call("loadMedia",{platform:"saturn",path:outputPath});
  await call("frame",{op:"step",frames:80});
  const title=await status();
  console.log({title});
  assert.equal(title.mode,0);
  await shot("title");
  // The boot IP places R15 above the image, in the reserved stack area.
  // Signed header decoding used to put it at 0600f000, inside game data.
  const master=await call("cpu",{op:"read"});
  assert.ok(master.running && master.pc>=0x06004000 && master.pc<0x060f0000);
  assert.ok(master.sp>=0x060f0000 && master.sp<=0x060ff000);
  const slave=await call("cpu",{op:"read",cpu:"slave"});
  assert.equal(slave.running,false);
  assert.deepEqual(await call("cpu",{op:"read"}),master);
  await call("state",{op:"save",name:"title"});
  await call("frame",{op:"step",frames:12});
  await call("state",{op:"load",name:"title",render:false,probeLiveness:false});
  assert.deepEqual(await call("cpu",{op:"read"}),master);
  assert.deepEqual(await status(),title);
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
  await close();
}

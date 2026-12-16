// Run through the same fork, build, input and capture tools used by MCP.
import assert from "node:assert/strict";
import {join} from "node:path";
import {out, call, status, step, seq, shot, close} from "./acceptance.mjs";

const tap=k=>[step(3,k),step(3)];
const routes={
  racing:[step(54,"b"),step(36,"left","b"),step(139,"b"),step(72,"right","b"),
    step(184,"b"),step(72,"left","b"),step(184,"b"),step(72,"right","b"),
    step(139,"b"),step(36,"left","b"),step(80,"b")],
  platformer:Array.from({length:5},()=>[step(26,"right","b"),step(8)]).flat(),
  puzzle:"b left up b up b down down left b right right b left b right b right b left down b".split(" ").flatMap(tap),
  sports:["up","down","up","down","up"].map(dir=>step(56,dir,"b")),
  shmup:[step(40,"b"),...Array.from({length:14},(_,i)=>[
    step(24,["left","right","right","left"][i%4],"b"),step(40,"b"),
  ]).flat(),step(40,"b")],
};
const losses={
  racing:[step(1100,"b")],
  platformer:[step(200,"right")],
  puzzle:Array.from({length:6},()=>tap("b")).flat(),
  sports:[step(1250,"up")],
  shmup:[step(500)],
};
const scores={platformer:5,puzzle:3,shmup:15,racing:16,sports:5};
for (const [genre,route] of Object.entries(routes)) {
  try {
    const fork=await call("examples",{op:"fork",example:"saturn/"+genre,name:"Arcade",path:join(out,genre)});
    const {outputPath}=await call("build",{...fork.exportRom,outputPath:join(out,genre+".iso")});
    await call("loadMedia",{platform:"saturn",path:outputPath});
    await call("frame",{op:"step",frames:80});
    assert.equal((await status()).mode,0);
    await shot(genre+"-title");
    // Capture while moving, before the first jump or shot lands.
    const first=route[0];
    const frames=Math.min(first.frames,16);
    await seq([step(2,"start"),step(2),{...first,frames}]);
    const playing=await status();
    assert.equal(playing.mode,1);
    await shot(genre);
    const remaining=route.slice(1);
    if (first.frames>frames) remaining.unshift({...first,frames:first.frames-frames});
    await seq([...remaining,step(4)]);
    const final=await status();
    console.log(genre,playing,final);
    assert.equal(final.mode,3,genre);
    assert.equal(final.score,scores[genre],genre);
    await shot(genre+"-win");
    await seq(tap("start"));
    assert.equal((await status()).mode,1);
    await seq(losses[genre]);
    assert.equal((await status()).mode,2,genre+" loss");
    await shot(genre+"-loss");
    await seq(tap("start"));
    assert.equal((await status()).mode,1);
    const audio=await call("audioDebug",{op:"record",frames:60,path:join(out,genre+".wav")});
    assert.ok(audio.peak>0 && !audio.silent,genre);
  } finally {
    await close();
  }
}

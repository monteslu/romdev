// Exercise the packaged ADFs with the public tool registry.
import assert from "node:assert/strict";
import {join} from "node:path";
import {out,call,step,seq,shot,close} from "./acceptance.mjs";
async function state(){
  const {hex}=await call("memory",{op:"read",region:"system_ram",offset:0x30000,length:16,inline:true});
  const [id,tick,x,y,score,lives,mode,fire]=hex.match(/.{4}/g).map(v=>parseInt(v,16));
  assert.equal(id,0xa500);
  return {tick,x,y,score,lives,mode,fire};
}
const games=["platformer","shmup","puzzle","sports","racing"];
for(const genre of games){
  try{
    const fork=await call("examples",{op:"fork",example:"amiga/"+genre,name:"Arcade",path:join(out,genre)});
    const result=await call("build",{...fork.testGameplay,outputPath:join(out,genre+".adf")});
    assert.equal(result.review?.passed,true,JSON.stringify(result.review));
    const played=await state();
    console.log(genre,played);
    await shot(genre+"-played");
    assert.equal(played.mode,1);
    assert.equal(played.lives,3);
    if(genre==="sports")assert.ok(played.y>103);
    else assert.equal(played.score,1);
    const failed=genre==="puzzle"?Array.from({length:6},()=>[step(8,"b"),step(50)]).flat()
      :[step(750,...(genre==="platformer"?["right"]:genre==="sports"?["up"]:[]))];
    await seq(failed);
    assert.equal((await state()).mode,2,genre+" defeat");
    await seq([step(20),step(8,"b"),step(160)]);
    const reset=await state();
    assert.equal(reset.lives,3);
    assert.equal(reset.score,0);
    assert.equal(reset.mode,1);
  }finally{await close();}
}

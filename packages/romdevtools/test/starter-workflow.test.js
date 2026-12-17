import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";
import { sequenceReview } from "../src/mcp/tools/sequence-review.js";
import { courts } from "../src/mcp/starters/replay.js";

const key="starter-workflow", registry=buildToolRegistry(key);
async function call(name,args,expected=true) {
  const r=await runTool(registry.get(name),args,key);
  assert.equal(r.ok,expected,r.error);
  return r.result;
}

for (const platform of Object.keys(courts)) {
  test(platform+" catch replay, source and delivery", {timeout:120000}, async t=>{
    const dir=await mkdtemp(path.join(tmpdir(),"harvest-"));
    t.after(async()=>{clearHost(key);await rm(dir,{recursive:true,force:true});});
    const list=await call("examples",{op:"list",platform,query:"catch falling pears and avoid rocks"});
    assert.equal(list.fork.example,platform+"/catch_game");
    const fork=await call("examples",{...list.fork,name:"Harvest",path:dir});
    const settings=await readFile(path.join(dir,"game.h"),"utf8");
    assert.ok(fork.edit[0].lines.some(line=>line.startsWith("ROCK_PERCENT@")));
    assert.deepEqual(JSON.parse(await readFile(path.join(dir,"romdev-test.json"))),{...fork.testGameplay,path:"."});
    const run=await call("build",fork.testGameplay);
    assert.equal(run.review?.passed,true,JSON.stringify(run.review??run.issues));
    assert.equal(run.review.checks.length,10);
    const verify=await call("build",fork.verifyDelivery);
    assert.equal(verify.verification?.passed,true,JSON.stringify(verify.verification??verify.issues));
    if (platform!=="nes") return;
    const compact=await call("build",{...fork.build,verify:"catch"});
    assert.equal(compact.review.passed,true);
    const saved=await readFile(run.outputPath);
    await writeFile(path.join(dir,"game.h"),settings.replace("START_LIVES 3","START_LIVES 4"));
    const stale=await call("build",fork.verifyDelivery,false);
    assert.equal(stale.ok,false);
    assert.equal(stale.verification.passed,false);
    assert.deepEqual(await readFile(run.outputPath),saved);
    const missing=await call("build",{...fork.verifyDelivery,outputPath:path.join(dir,"missing.nes")},false);
    assert.equal(missing.verification.reason,"missing");
  });
}

test("visual baselines compare boot and step endpoints inside the selected rectangle",async()=>{
  const host={screenshotRgba:()=>({width:3,height:1,rgba:Buffer.alloc(12)})};
  const steps=[{frames:40,input:{ports:[{right:true}]}}];
  const review=async(baseline,data)=>{
    const r=sequenceReview(host,steps,{region:{x:1,y:0,w:2,h:1},baseline,track:"#ff0000",expect:["right"]});
    r.capture(40,{width:3,height:1,rgba:Buffer.from(data)});
    return (await r.finish(true)).report;
  };
  const first=await review("record",Array(12).fill(0));
  assert.deepEqual(first.diagnostics.map(d=>d.code),["missingColor","flat","missingColor","noResponse"]);
  const outside=await review(first.baseline,[255,...Array(11).fill(0)]);
  assert.deepEqual(outside.differences,[]);
  const changed=await review(first.baseline,[0,0,0,0,255,...Array(7).fill(0)]);
  assert.equal(changed.differences[0].frame,40);
  assert.equal(changed.passed,false);
  assert.throws(()=>sequenceReview(host,steps,{baseline:[]}),/digest/);
});

test("visible, hidden and failed state checks give actionable diagnostics",async()=>{
  const host={screenshotRgba:()=>({width:2,height:1,rgba:Buffer.alloc(8)})};
  const steps=[{frames:1},{frames:2}];
  const opts={track:"#ff0000",expect:["visible","hidden"],checks:[
    {name:"lose a heart",from:0,to:2,expect:"changed"},
  ]};
  const r=sequenceReview(host,steps,opts);
  r.capture(1,{width:2,height:1,rgba:Buffer.from([255,0,0,255,0,0,0,0])});
  r.capture(3);
  const {report}=await r.finish(true);
  assert.deepEqual(report.failures,[2]);
  assert.ok(report.diagnostics.some(d=>d.code==="state" && d.hint.includes("lose a heart")));
  const invisible=sequenceReview(host,[steps[0]],{track:"#ff0000",expect:["visible"]});
  invisible.capture(1);
  assert.equal((await invisible.finish(true)).report.passed,false);
  assert.throws(()=>sequenceReview(host,[steps[0]],{expect:["visible"]}),/require review.track/);
});

test("boot and replay hashes round trip through the public build tool", {timeout:30000},async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),"visual-"));
  t.after(async()=>{clearHost(key);await rm(dir,{recursive:true,force:true});});
  const fork=await call("examples",{op:"fork",example:"nes/catch_game",name:"Harvest",path:dir});
  const play={steps:[{frames:6,input:{ports:[{start:true}]}},{frames:90}],review:{inline:false,baseline:"record"}};
  const args={...fork.build,play,frames:180};
  const first=await call("build",args);
  play.review.baseline=first.review.baseline;
  const same=await call("build",args);
  assert.equal(same.review.passed,true);
  const settings=path.join(dir,"game.h");
  await writeFile(settings,(await readFile(settings,"utf8")).replace("CATCH_POINTS 10","CATCH_POINTS 25"));
  const changed=await call("build",args);
  assert.equal(changed.review.passed,false);
  assert.deepEqual(changed.review.differences.map(d=>d.frame),[96]);
});

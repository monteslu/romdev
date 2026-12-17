import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm, symlink, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";
import { matchingDelivery } from "../src/cli/agent-verify.mjs";
import { smallContext } from "../src/mcp/discovery.js";
import { sequenceReview } from "../src/mcp/tools/sequence-review.js";
import { deliver } from "../src/mcp/tools/delivery.js";

const key="agent-delivery", registry=buildToolRegistry(key);
async function call(name,args) {
  const r=await runTool(registry.get(name),args,key);
  assert.ok(r.ok,r.error);
  return r.result;
}

async function folder(t) {
  const dir=await mkdtemp(path.join(tmpdir(),"delivery-"));
  t.after(async()=>{clearHost(key);await rm(dir,{recursive:true,force:true});});
  return dir;
}

for (const [platform,ext] of [["gbc","gbc"],["nes","nes"],["genesis","bin"]]) {
  test("agent benchmark: "+platform+" fork, edit, save and play through",async t=>{
    const dir=await folder(t);
    const fork=await call("examples",{op:"fork",example:platform+"/platformer",name:"Wildlight",path:path.join(dir,"work")});
    assert.equal(fork.autoExport,path.join(fork.path,".romdev","game."+ext));
    assert.ok(fork.edit.some(a=>a.file==="game.h"&&a.lines.some(line=>line.startsWith("PICKUP_NAME@"))));
    const original=await call("build",fork.build);
    assert.ok(original.ok,JSON.stringify(original.issues));
    assert.deepEqual(original.starter.changed,[]);
    assert.equal(original.outputPath,fork.autoExport);
    const first=await readFile(original.outputPath);
    assert.equal(first.length,original.binaryBytes);
    const h=path.join(fork.path,"game.h");
    const settings=await readFile(h,"utf8");
    await writeFile(h,settings.replace('"COINS"','"LIGHTS"'));
    const checked=await call("build",fork.testGameplay);
    assert.ok(checked.gameplay?.passed,JSON.stringify(checked.gameplay));
    assert.equal(checked.gameplay.checks.length,7);
    assert.deepEqual(checked.starter.changed,["game.h"]);
    const edited=await readFile(checked.outputPath);
    assert.equal(edited.length,checked.binaryBytes);
    assert.ok(!first.equals(edited));
    const dest=path.join(dir,"delivery","out."+ext);
    const explicit=await call("build",{...fork.build,outputPath:dest});
    assert.equal(explicit.outputPath,dest);
    assert.ok(edited.equals(await readFile(dest)));
    const project=await call("build",{output:"project",path:fork.path,platform});
    assert.equal(project.outputPath,fork.autoExport);
    assert.ok(!(project.binaryIncludes??[]).some(f=>f.startsWith(".romdev/")));
    assert.equal(matchingDelivery(platform,fork.path,fork.path,dest),fork.autoExport);
    const dbg=await call("build",{output:"romWithDebug",platform,path:fork.path,outputPath:path.join(dir,"debug."+ext)});
    assert.ok((await readFile(dbg.binaryPath)).equals(edited),"debug ROM must match the preview");
    assert.ok((await readFile(dbg.mapPath ?? dbg.dbgPath)).length>0);
    if(platform==="genesis"){
      const named=path.join(fork.path,"game.bin");
      await writeFile(named,edited);
      assert.equal((await call("build",{...fork.build,outputPath:named})).outputPath,named);
    }
    if(platform==="gbc"){
      const status=await call("catalog",{op:"search",query:"export ROM"});
      assert.equal(status.matches[0].example.platform,"gbc");
      assert.match(status.matches[0].example.outputPath,/\.gbc$/);
      assert.equal((await call("catalog",{op:"search",query:"compile NES code"})).matches[0].example.platform,"nes");
      assert.equal((await call("catalog",{op:"help",tool:"build"})).examples[0].platform,"gbc");
      const steps=[{frames:4,input:{ports:[{start:true}]}},{frames:80},{frames:10,input:{ports:[{a:true}]}}];
      const checks=[
        {name:"leaves ground",region:{x:24,y:96,w:8,h:8},from:2,to:3,expect:"changed"},
        {name:"keeps lives",region:{x:152,y:136,w:8,h:8},from:2,to:3,expect:"unchanged"},
      ];
      const jump=await call("build",{...fork.build,play:{steps,review:{checks}}});
      assert.equal(jump.review.passed,true,JSON.stringify(jump.review));
      assert.equal(jump.review.checks[1].name,"keeps lives");
      await assert.rejects(call("build",{...fork.build,play:{steps,review:{checks:[{...checks[0],from:3}]}}}),/step count/);
      await assert.rejects(call("build",{...fork.build,outputPath:dest,screenshotPath:dest}),/separate paths/);
      await writeFile(h,settings.replace(/#define PICKUP_GOAL +5/,"#define PICKUP_GOAL 2"));
      await assert.rejects(call("build",{...fork.build,outputPath:h}),/separate paths/);
      const mismatch=await call("build",{...fork.testGameplay,path:undefined,sourcePath:fork.path,saveRom:false});
      assert.equal(mismatch.outputPath,null);
      assert.equal(mismatch.gameplay.passed,false);
      assert.equal(mismatch.gameplay.failure.state,"outbound");
      assert.ok(mismatch.gameplay.replay.build.play.steps.length);
      await writeFile(h,"#error expected failure\n");
      const fail=await runTool(registry.get("build"),fork.build,key);
      assert.equal(fail.result.ok,false);
      assert.ok((await readFile(checked.outputPath)).equals(edited));
    }
  });
}

test("an implicit export never follows a redirected metadata directory",async t=>{
  const dir=await folder(t);
  const elsewhere=path.join(dir,"elsewhere");
  await mkdir(elsewhere);
  await symlink(elsewhere,path.join(dir,".romdev"),"dir");
  const result=await deliver({dir,platform:"nes"},Buffer.of(1,2,3));
  assert.match(result.exportError,/not saved/);
  assert.equal(result.outputPath,null);
  assert.deepEqual(await readdir(elsewhere),[]);
});

test("named checks catch a lost life even with successful movement",async()=>{
  const rgba=Buffer.alloc(16,255);
  const review=sequenceReview({screenshotRgba:()=>({width:2,height:2,rgba})},
    [{frames:2},{frames:5}],{expect:["changed","changed"],checks:[
      {name:"lives",from:0,to:2,region:{x:0,y:0,w:1,h:1},expect:"unchanged"},
    ]});
  rgba[8]=0;
  review.capture(2);
  rgba[0]=0;
  review.capture(7);
  const {report}=await review.finish(true);
  assert.equal(report.passed,false);
  assert.deepEqual(report.failures,[2]);
  assert.deepEqual(report.checks[0],{name:"lives",from:0,to:2,frame:7,expect:"unchanged",actual:"changed",pass:false});
});

test("OpenCode gets a smaller listing unless the client chooses otherwise",()=>{
  const init={method:"initialize",params:{clientInfo:{name:"opencode"}}};
  assert.equal(smallContext({},init),true);
  assert.equal(smallContext({"user-agent":"opencode/1.18.25"}),true);
  assert.equal(smallContext({"x-romdev-context":"full"},init),false);
  assert.equal(smallContext({"user-agent":"another-client/2"}),false);
  assert.equal(smallContext({"x-romdev-context":"small"}),true);
});

test("delivery scoring ignores replaced binaries, asset subdirectories and symlinks",async t=>{
  const dir=await folder(t), project=path.join(dir,"source"), binary=path.join(dir,"verify.bin");
  await mkdir(path.join(project,"assets"),{recursive:true});
  await writeFile(binary,"new");
  await writeFile(path.join(project,"game.bin"),"old");
  await writeFile(path.join(project,"assets","sound.bin"),"new");
  await symlink(binary,path.join(project,"link.bin"));
  assert.equal(matchingDelivery("genesis",project,project,binary),null);
});

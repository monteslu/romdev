import { spriteNames, tuneNames, instrumentNames } from "../src/mcp/tools/asset-presets.js";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";
import { sequenceReview } from "../src/mcp/tools/sequence-review.js";
import { docWindow } from "../src/mcp/tools/doc-window.js";

const key="agent-loop-test", registry=buildToolRegistry(key);
async function call(name,args) {
  const r=await runTool(registry.get(name),args,key);
  assert.ok(r.ok,r.error);
  return r.result;
}
test("visual expectations use the selected region and immutable step endpoints",async()=>{
  const rgba=Buffer.alloc(16,255);
  const host={screenshotRgba:()=>({width:2,height:2,rgba})};
  const steps=[{frames:2},{frames:3}];
  const r=sequenceReview(host,steps,{region:{x:1,y:0,w:1,h:2},expect:["changed","changed"],inline:true});
  rgba[0]=0;
  r.capture(2);
  rgba[4]=0;
  r.capture(5);
  const {report,image}=await r.finish(true);
  assert.deepEqual(report.failures,[1]);
  assert.equal(report.passed,false);
  assert.equal(report.samples[2].changedPixels,1);
  const sheet=PNG.sync.read(Buffer.from(image.data,"base64"));
  assert.equal(sheet.width,6);
  assert.equal(sheet.data[0],255);
  assert.equal(sheet.data[8],0);
  assert.throws(()=>sequenceReview(host,steps,{expect:["any"]}),/per step/);
  assert.throws(()=>sequenceReview(host,steps,{region:{x:2,y:0,w:1,h:1}}),/outside/);
  assert.throws(()=>sequenceReview(host,[{frames:3601}],{}),/3600/);
});
test("discovered sequence works against a real software framebuffer",async t=>{
  t.after(()=>clearHost(key));
  await call("loadMedia",{platform:"wasmcart",path:fileURLToPath(new URL("fixtures/avsync.wasc",import.meta.url))});
  await call("frame",{op:"step",frames:3});
  const [match]=(await call("catalog",{op:"search",query:"automated playtest"})).matches;
  assert.equal(match.tool,"input");
  const r=await call("input",match.example);
  assert.equal(r.review.completed,true);
  assert.equal(r.review.samples[1].frame,30);
  assert.equal(r.preview.mimeType,"image/png");
  const plain=await call("input",{op:"sequence",steps:[{frames:1,input:{ports:[{}]}}]});
  assert.equal(plain.review,undefined);
});
test("editable sprite presets round-trip through PNG and reject malformed frames",async()=>{
  for(const preset of spriteNames){
    const args={stage:"pixel",intent:"homebrew",inline:true};
    const art=await call("encodeArt",{...args,preset});
    const png=PNG.sync.read(Buffer.from(art.preview.data,"base64"));
    assert.deepEqual([png.width,png.height],[art.frames*8,8]);
    assert.ok(png.data.some((v,i)=>i%4===3 && v===0));
    for (const platform of ["nes","gbc","genesis","snes"]) {
      const native=await call("encodeArt",{stage:"tiles",intent:"homebrew",platform,inline:true,pngBase64:art.preview.data});
      assert.equal(native.totalTiles,art.frames);
      assert.ok(native.tilesBytes>0);
    }
    const copy=await call("encodeArt",{...args,pixels:art.pixels,colors:art.colors});
    assert.equal(copy.preview.data,art.preview.data);
    await assert.rejects(call("encodeArt",{...args,pixels:[["11","1"]]}),/width/);
    await assert.rejects(call("encodeArt",{...args,pixels:[["f"]]}),/palette/);
  }
});
test("all music presets compile with each note driver",async()=>{
  for(const target of ["gb","gbc","sms","gg","c64","lynx","atari7800","sync32","spc"]){
    const results=[];
    for(const preset of tuneNames){
      const r=await call("encodeAudio",{target,preset});
      results.push(r.cSource ?? r.tableBase64 ?? r.asm);
    }
    assert.ok(results.every(Boolean),target);
    assert.equal(new Set(results).size,tuneNames.length,target);
  }
  await assert.rejects(call("encodeAudio",{target:"brr",preset:"glide"}),/note driver/);
});
test("doc sections allow lossless paging and ignore fenced headings",async t=>{
  const args={op:"doc",name:"mental_model",platform:"nes"};
  const doc=await call("platform",args);
  const first=await call("platform",{...args,slim:true,limit:800});
  assert.ok(first.headings.length);
  assert.deepEqual(await call("platform",{...args,name:first.file,offset:first.nextOffset}),
    await call("platform",{...args,offset:first.nextOffset}));
  await assert.rejects(call("platform",{...args,name:"../MENTAL_MODEL.md"}),/unknown doc/);
  assert.ok(first.contents.length<=800);
  const section=await call("platform",{...args,offset:first.headings[1].offset});
  assert.ok(section.contents.startsWith("## "));
  let joined=first.contents, offset=first.nextOffset;
  while(offset!=null){
    const page=await call("platform",{...args,offset,limit:16000});
    joined+=page.contents;
    offset=page.nextOffset;
  }
  assert.equal(joined,doc.contents);
  t.diagnostic(JSON.stringify(doc).length+" chars full, "+JSON.stringify(first).length+" slim");
  const example={contents:"a🌻\n~~~\n# fake\n~~~\n## real"};
  const page=docWindow(example,{slim:true,limit:2});
  assert.equal(page.contents,"a");
  assert.deepEqual(page.headings.map(h=>h.title),["real"]);
});
test("direction checks follow a player pixel through animation and fail on disappearance",async()=>{
  const rgba=Buffer.alloc(16);
  const host={screenshotRgba:()=>({width:4,height:1,rgba})};
  const steps=Array.from({length:3},()=>({frames:1}));
  rgba[4]=255;
  const r=sequenceReview(host,steps,{track:{x:1,y:0},expect:["right","left","left"]});
  rgba[4]=0; rgba[12]=255; rgba[2]=80;
  r.capture(1);
  rgba[12]=0; rgba[4]=255; rgba[2]=160;
  r.capture(2);
  rgba[4]=0;
  r.capture(3);
  const {report}=await r.finish(true);
  assert.deepEqual(report.samples.map(s=>s.centroid?.x),[1,3,1,undefined]);
  assert.deepEqual(report.failures,[3]);
  assert.equal(report.trackedColor,"#ff0000");
  assert.throws(()=>sequenceReview(host,steps,{expect:["up","any","down"]}),/require/);
});

test("benchmark uses fixed prompts and invalidates proof after the final edit",async()=>{
  const {score,plan}=await import("../src/cli/agent-benchmark.mjs");
  assert.equal(plan("dos","rescue").prompt,"Make me a fun little DOS game in C where I fly a rescue helicopter, dodge lightning and pick up stranded hikers.");
  assert.equal(plan("dos","rescue").promptHash,plan("dos","rescue").promptHash);
  assert.throws(()=>plan("nes","toString"));
  const trace=[];
  const call=(tool,input,output)=>trace.push(JSON.stringify({type:"tool_use",part:{tool,state:{
    input,output:JSON.stringify(output),status:"completed"}}}));
  call("edit",{},{});
  call("romdev_build",{platform:"gbc",output:"run"},{ok:true});
  call("romdev_input",{op:"sequence"},{review:{passed:true,failures:[]}});
  const report=()=>score(trace.join("\n"),"gbc");
  assert.equal(report().latestEditChecked,true);
  assert.equal(score(trace.join("\n"),"nes").latestEditChecked,false);
  call("write",{},{});
  assert.equal(report().latestEditChecked,false);
  assert.equal(report().latestEditBuilt,false);
  call("romdev_build",{platform:"gbc",output:"run"},{ok:false});
  assert.equal(report().errors,1);
  assert.equal(report().builds,1);
  const replay = {platform:"gbc",output:"run",play:{steps:[{frames:1}]}};
  call("romdev_build",replay,{ok:true,review:{passed:false,failures:[1]}});
  assert.equal(report().failedChecks,1);
  assert.equal(report().latestEditChecked,false);
  call("romdev_build",replay,{ok:true,review:{passed:true,failures:[]}});
  assert.equal(report().latestEditChecked,true);
  call("romdev_build",{output:"project",platform:"gbc"},{ok:true});
  assert.equal(report().latestEditChecked,true);
  call("romdev_build",{output:"run",platform:"nes"},{ok:true});
  call("romdev_input",{op:"sequence"},{review:{passed:true}});
  assert.equal(report().latestEditChecked,false);
  call("edit",{},{});
  assert.equal(report().latestEditChecked,false);
});
test("benchmark CLI keeps runs separate and refuses mismatched prompts",{skip:process.platform==="win32"},async t=>{
  const {mkdtemp,rm,writeFile,mkdir,readFile}=await import("node:fs/promises");
  const {join}=await import("node:path");
  const {tmpdir}=await import("node:os");
  const {spawnSync}=await import("node:child_process");
  const dir=await mkdtemp(join(tmpdir(),"agent-compare-"));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const script=fileURLToPath(new URL("../src/cli/agent-benchmark.mjs",import.meta.url));
  // Use a fixture instead of contacting a provider or starting another server.
  const bin=join(dir,"bin");
  await mkdir(bin);
  await writeFile(join(bin,"opencode"),'#!/bin/sh\nprintf \'%s\\n\' \'{"type":"step_finish","part":{"tokens":{"total":200}}}\'\n',{mode:0o755});
  const run=(...args)=>spawnSync(process.execPath,[script,...args],{env:{...process.env,PATH:bin},encoding:"utf8"});
  const folders=["nes","gbc"].map(id=>join(dir,id));
  for(const [i,system] of ["nes","gbc"].entries()){
    const result=run("run",system,"orchard","here/local",folders[i]);
    assert.equal(result.status,1,"An empty run cannot pass");
    assert.equal(JSON.parse(result.stdout).peakContext,200);
    const config=JSON.parse(await readFile(join(folders[i],"opencode.json"),"utf8"));
    assert.equal(config.mcp.romdev.headers["x-romdev-context"],"small");
    assert.equal(config.permission.glob,"allow");
    assert.match(config.plugin[0],/agent-edit.mjs$/);
    assert.equal(config.permission.external_directory,"deny");
    assert.notEqual(run("run",system,"orchard","here/local",folders[i]).status,0);
  }
  assert.equal(JSON.parse(run("compare",...folders).stdout).length,2);
  const summary=JSON.parse(run("summary",...folders).stdout);
  assert.deepEqual(summary.map(group=>[group.system,group.trials,group.passed]),[["nes",1,0],["gbc",1,0]]);
  assert.match(run("summary",folders[0],folders[0]).stderr,/Duplicate benchmark/);
  await writeFile(join(folders[0],"prompt"),"changed");
  assert.match(run("compare",...folders).stderr,/Prompt differs/);
  assert.match(run("summary",...folders).stderr,/Prompt differs/);
});

test("instruments produce distinct, deterministic native sample data",async()=>{
  for(const target of ["brr","xgm2pcm","sync32pcm"]) {
    const outputs=new Set();
    for(const instrument of instrumentNames){
      const args={target,instrument,durationMs:100};
      const bytes=r=>r.brrBase64 ?? r.cSource;
      const data=bytes(await call("encodeAudio",args));
      assert.ok(data,target);
      assert.equal(bytes(await call("encodeAudio",args)),data);
      outputs.add(data);
    }
    assert.equal(outputs.size,instrumentNames.length);
  }
  await assert.rejects(call("encodeAudio",{target:"gb",instrument:"bell"}),/needs/);
  await assert.rejects(call("encodeAudio",{target:"brr",instrument:"bell",loop:true}),/one-shot/);
});

test("a GBC fork supplied as sourcePath reaches the project recipe",async t=>{
  const {mkdtemp,rm}=await import("node:fs/promises");
  const {join}=await import("node:path");
  const {tmpdir}=await import("node:os");
  const dir=await mkdtemp(join(tmpdir(),"agent-gbc-"));
  t.after(async()=>{clearHost(key);await rm(dir,{force:true,recursive:true});});
  const sourcePath=join(dir,"LightJump");
  const fork=await call("examples",{op:"fork",example:"gbc/platformer",name:"LightJump",path:sourcePath});
  assert.ok(fork.nextStep.includes(JSON.stringify({output:"run",platform:"gbc",path:sourcePath})));
  assert.match(fork.nextStep,/small edits/);
  for(const output of ["project","rom","run"]){
    const result=await call("build",{platform:"gbc",sourcePath,output,outputPath:join(dir,output+".gbc"),screenshotPath:join(dir,"check.png")});
    assert.equal(result.ok,true,output);
    assert.ok(result.binaryBytes>=32768);
  }
  // Wait out the title transition before following the white player detail.
  const play={
    steps:[{frames:3,input:{ports:[{start:true}]}},{frames:64},
      {frames:12,input:{ports:[{right:true}]}},{frames:12,input:{ports:[{left:true}]}},
      {frames:10,input:{ports:[{a:true}]}}],
    review:{region:{x:0,y:45,w:100,h:60},track:"#fffbff",expect:["any","any","right","left","up"]},
  };
  const args={platform:"gbc",path:sourcePath,output:"run",play};
  const checked=await call("build",args);
  assert.equal(checked.ok,true);
  assert.equal(checked.playFrames,101);
  assert.equal(checked.review.passed,true);
  assert.deepEqual(checked.review.samples.map(s=>s.frame),[0,3,67,79,91,101]);
  assert.equal(checked.preview.mimeType,"image/png");
  const mismatch=await call("build",{...args,screenshotPath:join(dir,"title.png"),
    play:{...play,review:{...play.review,expect:["any","any","right","right","up"],path:join(dir,"check.png")}}});
  assert.equal(mismatch.ok,true);
  assert.equal(mismatch.review.passed,false);
  assert.deepEqual(mismatch.review.failures,[4]);
  assert.equal(mismatch.preview,undefined);
  const {readFile}=await import("node:fs/promises");
  const boot=PNG.sync.read(await readFile(join(dir,"title.png")));
  const sheet=PNG.sync.read(await readFile(join(dir,"check.png")));
  assert.equal(sheet.width,boot.width*3);
  assert.equal(sheet.height,boot.height*2);
  await assert.rejects(call("build",{...args,play:{steps:[{frames:3601}]}}),/3600/);
  await assert.rejects(call("build",{...args,screenshotPath:join(dir,"title.png"),play:{...play,review:{path:join(dir,"title.png")}}}),/separate paths/);
  await assert.rejects(call("build",{...args,output:"project"}),/requires output/);
  await assert.rejects(call("build",{...args,play:{steps:play.steps,review:{expect:["changed"]}}}),/per step/);
  const start=await call("input",{op:"press",button:"start",frames:3});
  assert.equal(start.framesStepped,5);
  assert.match(start.nextStep,/stepAndShot/);
  const file=join(dir,"preview.png");
  const preview=await call("frame",{op:"screenshot",inline:true,path:file});
  assert.equal((await readFile(file)).toString("base64"),preview.content.find(c=>c.type==="image").data);
  await assert.rejects(call("build",{platform:"gbc",output:"run",screenshotPath:file}),/pass path/);
  await assert.rejects(call("build",{platform:"gbc",sourcePath:join(sourcePath,"main.c"),output:"project"}),/project directory/);
  await assert.rejects(call("build",{platform:"gbc",sourcePath,source:"",output:"project"}),/project directory/);
});

test("automatic verification reboots with neutral input, exports, and surfaces compiler errors",async t=>{
  const {verify,recoveryPrompt}=await import("../src/cli/agent-verify.mjs");
  const {mkdtemp,rm,writeFile,mkdir}=await import("node:fs/promises");
  const {join}=await import("node:path");
  const {tmpdir}=await import("node:os");
  const dir=await mkdtemp(join(tmpdir(),"romdev-verify-"));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const game=join(dir,"game"), project=join(game,"demo");
  await mkdir(project,{recursive:true});
  await writeFile(join(project,"main.c"),"");
  const calls=[];
  let mode="broken";
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    const args=JSON.parse(init.body);
    calls.push({url,args,key:init.headers["x-romdev-session"]});
    if(args.op==="shutdown") return Response.json({text:"shutdown complete"});
    assert.equal(args.path,project);
    if(mode==="broken") return Response.json({ok:false,log:"x".repeat(10000),
      issues:[{severity:"error",file:"main.c",line:73,message:"undefined light_x"}]},{status:400});
    if(args.output==="project") {
      await writeFile(args.outputPath,"ROM");
      return Response.json({ok:true,binaryBytes:3});
    }
    const {steps,review}=args.play;
    const moved=steps[2].keys?.includes("right");
    await writeFile(review.path,mode==="idle"||!moved?"A":"B");
    return Response.json({ok:true,playFrames:109,review:{completed:true,passed:true,sheet:{},
      samples:[{changedPixels:20}]}});
  });
  const check = name=>verify("dos",game,join(dir,name));
  const broken=await check(mode);
  assert.match(recoveryPrompt(broken,{}),/main.c: 73: undefined light_x/);
  assert.ok(broken.reason.length<100);
  assert.equal(calls.at(-1).args.op,"shutdown");
  mode="idle";
  const idle=await check(mode);
  assert.equal(idle.smokePassed,false);
  assert.equal(idle.changed,true);
  assert.equal(idle.inputDifference,false);
  mode="working";
  const working=await check(mode);
  assert.equal(working.smokePassed,true);
  assert.ok(working.artifact.endsWith(".com"));
  assert.equal(working.delivery,null);
  assert.match(recoveryPrompt(working,{edits:1,latestEditChecked:true}),/no matching ROM/);
  assert.equal(recoveryPrompt({...working,delivery:"game.com"},{edits:1,latestEditChecked:true}),null);
  assert.match(recoveryPrompt(working,{edits:0}),/starter/);
  assert.equal(new Set(calls.map(c=>c.key)).size,3);
  assert.equal(calls.filter(c=>c.args.op==="shutdown").length,3);
  await assert.rejects(check(mode),/EEXIST/);
  await mkdir(join(game,"other"));
  await writeFile(join(game,"other","main.asm"),"");
  assert.equal((await check("ambiguous")).project,null);
  assert.equal(calls.at(-1).args.op,"shutdown");
});

test("OpenCode reports compiler results after edits and releases each session",async t=>{
  const {default:plugin}=await import("../src/cli/agent-edit.mjs");
  const {mkdtemp,rm,writeFile}=await import("node:fs/promises");
  const {join}=await import("node:path");
  const {tmpdir}=await import("node:os");
  const dir=await mkdtemp(join(tmpdir(),"agent-edit-"));
  const old=process.env.ROMDEV_EDIT_SYSTEM;
  t.after(async()=>{
    if(old===undefined) delete process.env.ROMDEV_EDIT_SYSTEM;
    else process.env.ROMDEV_EDIT_SYSTEM=old;
    await rm(dir,{recursive:true,force:true});
  });
  process.env.ROMDEV_EDIT_SYSTEM="nes";
  await writeFile(join(dir,"main.c"),"");
  const calls=[];
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    const args=JSON.parse(init.body);
    calls.push([url.split("/").pop(),args]);
    if (args.op==="shutdown") return Response.json({});
    return Response.json(calls.length===1 ? {ok:false,issues:[{severity:"error",message:"unknown PICKUP"}]} :
      {ok:true,binaryBytes:12});
  });
  const hooks=await plugin({directory:dir});
  const edit=async filePath=>{
    const output={output:"Edited"};
    await hooks["tool.execute.after"]({tool:"edit",args:{filePath}},output);
    return output.output;
  };
  assert.equal(await edit("README.md"),"Edited");
  const [a,b]=await Promise.all([edit("game.h"),edit("main.c")]);
  assert.match(a,/compile failed.*\nunknown PICKUP/);
  assert.match(b,/compile passed/);
  assert.deepEqual(calls.map(c=>c[0]),["build","host","build","host"]);
  assert.equal(calls[0][1].path,dir);
  assert.equal(calls[0][1].output,"project");
});

test("goal checks reject blank endings, transient wins and wrong restarts",async t=>{
  const {routeFor,verifyRoutes}=await import("../src/cli/agent-routes.mjs");
  const {mkdtemp,rm,writeFile}=await import("node:fs/promises");
  const {tmpdir}=await import("node:os");
  const {join}=await import("node:path");
  const dir=await mkdtemp(join(tmpdir(),"agent-route-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  assert.equal(routeFor("nes","orchard"),undefined);
  const plan=routeFor("nes","beacon");
  let mode;
  const call=async(tool,args)=>{
    if(tool==="build") return {ok:true};
    if(tool==="input") return {framesRun:args.steps.reduce((n,s)=>n+s.frames,0)};
    const image=new PNG({width:128,height:64});
    const [x,y]=plan.point;
    const state=args.path.endsWith("-restart.png")?"restart":args.path.includes("victory-")?"victory":"defeat";
    const color=args.path.endsWith("-outbound.png") && mode!=="early" ? "abcdef" : mode==="wrong" && state==="restart" ? "abcdef" : plan.colors[state];
    for(let i=0;i<image.data.length;i+=4) image.data.writeUInt32BE(parseInt(color+"ff",16),i);
    if(mode!=="blank") image.data[0]^=255;
    if(args.path.endsWith("-outbound.png") && mode!=="missing") {
      const {x:col,y:row}=plan.five;
      [126,96,124,6,6,102,60,0].forEach((bits,j)=>{
        for(let i=0;i<8;i++) if(bits & (128>>i)) image.data.writeUInt32BE(0xffffffff,4*((row+j)*128+col+i));
      });
    }
    if(mode==="transient" && args.path.endsWith("-hold.png")) image.data[4*(y*128+x)]^=255;
    await writeFile(args.path,PNG.sync.write(image));
    return {};
  };
  for(mode of ["blank","early","missing","transient","wrong","working"]){
    const result=await verifyRoutes(call,{platform:"nes"},dir,plan);
    assert.equal(result.passed,mode==="working");
    if(result.passed) assert.equal(result.checks.length,7);
    else assert.match(result.reason,/frame/);
  }
});

test("recovery shares proven startup timing instead of sending an untouched fork into input debugging",async()=>{
  const {recoveryPrompt}=await import("../src/cli/agent-verify.mjs");
  const report={system:"nes",project:"/game/demo",gameplay:{passed:true}};
  const message=recoveryPrompt(report,{edits:0});
  assert.match(message,/already verified/);
  assert.match(message,/game\.h/);
  const build=JSON.parse(message.slice(message.indexOf("{")));
  assert.equal(build.path,report.project);
  assert.deepEqual(build.play.steps,[{frames:4,input:{ports:[{start:true}]}},{frames:110}]);
  assert.equal(recoveryPrompt(report,{edits:1}),null);
  assert.doesNotMatch(recoveryPrompt({...report,reason:"No export"},{edits:0}),/already verified/);
});

test("failed playthrough recovery reloads the same project before input",async()=>{
  const {recoveryPrompt}=await import("../src/cli/agent-verify.mjs");
  const report={system:"gbc",project:"/game/demo",gameplay:{passed:false},reason:"Mismatch at frame 272"};
  const message=recoveryPrompt(report,{edits:1});
  assert.match(message,/Verification closed the session/);
  assert.match(message,/first failed objective/);
  assert.match(message,/frame 272/);
  const build=JSON.parse(message.split("\n").find(line=>line.includes("use build with ")).split("use build with ")[1]);
  assert.deepEqual(build,{platform:"gbc",path:report.project,output:"run"});
});

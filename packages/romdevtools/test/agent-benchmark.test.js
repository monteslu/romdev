import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {PNG} from "pngjs";
import {summarize} from "../src/cli/agent-benchmark.mjs";
import {verifyRoutes, routeFor, pickupCount} from "../src/cli/agent-routes.mjs";
import {recoveryPrompt} from "../src/cli/agent-verify.mjs";

test("GBC recovery decodes the HUD and supplies the exact failed route from boot",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"agent-hud-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const profile=routeFor("gbc","beacon");
  const image=new PNG({width:160,height:144});
  assert.equal(pickupCount(image,profile.five),null);
  const call=async(tool,args)=>{
    if(tool==="build") return {ok:true};
    if(tool==="input") return {framesRun:args.steps.reduce((sum,s)=>sum+s.frames,0)};
    const pixel=(x,y)=>image.data.writeUInt32BE(0xfffbffff,4*(y*160+x));
    // Two pickups on the far side, as observed in the failed GBC benchmark.
    [56,68,4,8,16,32,124,0].forEach((row,y)=>{
      for(let x=0;x<8;x++) if(row & (128>>x)) pixel(56+x,136+y);
    });
    if(args.path.endsWith("restart.png")) pixel(...profile.points.restart);
    else if(!args.path.endsWith("outbound.png")) pixel(...profile.points.defeat);
    await writeFile(args.path,PNG.sync.write(image));
    return {};
  };
  const gameplay=await verifyRoutes(call,{platform:"gbc",path:dir},dir,profile);
  assert.equal(gameplay.passed,false);
  assert.equal(gameplay.failure.pickups,2);
  assert.equal(gameplay.failure.frame,272);
  assert.equal(gameplay.checks.length,4);
  assert.equal(gameplay.checks.at(-1).pass,true);
  const {build}=gameplay.replay;
  assert.equal(build.frames,90);
  assert.deepEqual(build.play.steps.map(s=>s.frames),[4,80,58,40]);
  assert.deepEqual(build.play.steps[2].input.ports,[{right:true,a:true}]);
  const message=recoveryPrompt({system:"gbc",project:dir,gameplay,reason:gameplay.reason},{edits:1});
  assert.match(message,/2\/5 pickups/);
  assert.ok(message.includes(JSON.stringify(build)));
  assert.ok(message.includes("goal_x={40,60,84,104,136}"));
  assert.ok(message.includes("goal_y={75,59,57,70,72}"));
  assert.ok(message.includes("plat_row={0,0,0,0,10,10,10,0,"));
});

test("benchmark summaries separate models and configurations, keeping unsuccessful trials",()=>{
  const base={model:"local/a",system:"gbc",task:"beacon",configHash:"one",edits:1,generated:32,peakContext:100};
  const good={phase:"repair",verification:{smokePassed:true,artifact:"a.gbc",delivery:"game.gbc",starter:{changed:["game.h"]},gameplay:{passed:true}}};
  const bad={verification:{smokePassed:true,artifact:"b.gbc",delivery:"stale.gbc",starter:{changed:[]},reason:"Mismatch",gameplay:{passed:false,failure:{frame:272}}}};
  const [group,other,changed]=summarize([
    {...base,ran:true,latestEditRun:true,attempts:[bad,good]}, {...base,attempts:[bad]}, {...base,attempts:[]},
    {...base,model:"local/b",edits:0,attempts:[good]}, {...base,configHash:"two",attempts:[bad]},
  ]);
  assert.equal(group.trials,3);
  assert.equal(group.passed,1);
  assert.equal(group.previews,1);
  assert.equal(group.editedPreviews,1);
  assert.equal(group.unchangedStarters,1);
  assert.equal(group.deliveries,2);
  assert.equal(group.verifiedDeliveries,1);
  assert.equal(other.verifiedDeliveries,0);
  assert.equal(group.repaired,1);
  assert.equal(group.smokePassed,2);
  assert.equal(group.routesChecked,2);
  assert.equal(group.routesPassed,1);
  assert.equal(group.generated,96);
  assert.equal(group.failures[0].firstFailure.frame,272);
  assert.equal(group.failures[1].reason,"Missing final verification");
  assert.equal(other.passed,0);
  assert.equal(changed.trials,1);
});

test("a missing gameplay check cannot pass a benchmark that has a reference route",()=>{
  const attempt={verification:{artifact:"demo.gbc",smokePassed:true}};
  const run={system:"gbc",task:"beacon",edits:1,generated:12,peakContext:25,attempts:[attempt]};
  assert.equal(summarize([run])[0].passed,0);
  assert.equal(summarize([{...run,task:"orchard"}])[0].passed,1);
});

test("a grader export cannot stand in for the agent's delivery",()=>{
  const check={project:"/tmp/project",system:"gbc",gameplay:{passed:true},artifact:"/tmp/check/game.gbc",delivery:null};
  assert.match(recoveryPrompt(check,{edits:1}),/no matching ROM/);
  assert.match(recoveryPrompt({...check,starter:{changed:[]}},{edits:1}),/Only the starter/);
});

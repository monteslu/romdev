#!/usr/bin/env node
// Compare OpenCode JSONL runs without making assumptions about an emulator's
// frame rate or asking the model to grade itself. No provider is contacted by
// plan, report or compare. The runner uses an already configured OpenCode.
import { routeFor } from "./agent-routes.mjs";
import { verify, recoveryPrompt, benchmarkEndpoint } from "./agent-verify.mjs";
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, realpathSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const prompts = {
  rescue:"where I fly a rescue helicopter, dodge lightning and pick up stranded hikers.",
  orchard:"where I catch falling pears, avoid rocks and restart after losing three lives.",
  beacon:"where I jump between platforms, collect five lights and return to the starting point.",
};
const systems = {nes:"NES",gbc:"Game Boy Color",genesis:"Genesis",snes:"SNES",gba:"Game Boy Advance",dos:"DOS",pico8:"PICO-8"};
const hash = text=>createHash("sha256").update(text).digest("hex");
export function plan(system,task) {
  if (!Object.hasOwn(systems,system) || !Object.hasOwn(prompts,task)) throw Error("Unknown system or task. Use list.");
  const language=system==="pico8"?"":" in C";
  const prompt = "Make me a fun little "+systems[system]+" game"+language+" "+prompts[task];
  return {system,task,prompt,promptHash:hash(prompt)};
}

export function score(trace,system) {
  const stats={editChecks:0,editFailures:0,steps:0,peakContext:0,generated:0,toolCalls:0,errors:0,forked:false,edits:0,
    builds:0,ran:false,reviewed:0,failedChecks:0,latestEditBuilt:false,latestEditRun:false,latestEditChecked:false};
  let first,last;
  for(const line of trace.split("\n")) {
    if(!line.trim()) continue;
    const {type,part,timestamp}=JSON.parse(line);
    if(Number.isFinite(timestamp)){first??=timestamp;last=timestamp;}
    if(type==="error") stats.errors++;
    if(type==="step_finish"){
      stats.steps++;
      stats.peakContext=Math.max(stats.peakContext,part.tokens?.total??0);
      stats.generated+=part.tokens?.output??0;
      stats.finish=part.reason;
    }
    if(type!=="tool_use") continue;
    stats.toolCalls++;
    const {tool,state}=part, args=state.input??{};
    let result;
    try{result=JSON.parse(state.output);}catch{ /* editor messages are plain text */ }
    if(state.status!=="completed" || result?.ok===false || result?.error){stats.errors++;continue;}
    if(tool==="romdev_examples" && args.op==="fork") stats.forked=true;
    if(["write","edit","apply_patch","multiedit"].includes(tool) || (tool==="romdev_examples" && args.op==="fork")){
      if(tool!=="romdev_examples") {
        stats.edits++;
        const status=state.output?.match?.(/\nromdev compile (passed|failed)/);
        if(status) stats.editChecks++;
        if(status?.[1]==="failed") stats.editFailures++;
      }
      stats.latestEditBuilt=stats.latestEditRun=stats.latestEditChecked=false;
    }
    const build=tool==="romdev_build" && result?.ok===true && (result.platform??args.platform)===system;
    // Replacing the live game invalidates its evidence. Exporting the ROM
    // without changing the source does not replace it.
    if(tool==="romdev_loadMedia" || (tool==="romdev_build" && args.output==="run"))
      stats.latestEditRun=stats.latestEditChecked=false;
    if(build){
      stats.builds++;
      if(result.gameplay) {
        stats.reviewed++;
        if(!result.gameplay.passed) stats.failedChecks++;
      }
      stats.latestEditBuilt=stats.edits>0;
      if(args.output==="run"){
        stats.ran=true;
        stats.latestEditRun=stats.edits>0;
        stats.latestEditChecked=stats.latestEditRun && result.gameplay?.passed===true;
      }
    }
    if(((tool==="romdev_input" && args.op==="sequence") ||
        (build && args.output==="run")) && result?.review){
      stats.reviewed++;
      stats.failedChecks+=result.review.failures?.length??0;
      stats.latestEditChecked=stats.latestEditRun && result.review.passed===true && result.gameplay?.passed!==false;
    }
  }
  if(first!=null) stats.elapsedSeconds=(last-first)/1000;
  return stats;
}

function report(dir){
  const read=file=>readFileSync(join(dir,file),"utf8");
  const meta=JSON.parse(read("benchmark.json"));
  const spec=plan(meta.system,meta.task);
  if(meta.promptHash!==spec.promptHash || hash(read("prompt").trim())!==spec.promptHash) throw Error("Prompt differs from benchmark.");
  return {...meta,...score(read("trace.jsonl"),meta.system)};
}
function passed(run,check) {
  return !!(run.edits && check?.artifact && check.smokePassed && !check.reason &&
    (check.gameplay ? check.gameplay.passed : !routeFor(run.system,run.task)));
}

// Preserve the full runs for inspection. Group only comparable trials, never
// pool a cheaper smoke check with an actual game route or mix configurations.
export function summarize(runs) {
  const groups=new Map();
  for(const run of runs) {
    const {system,task,model,version,configHash,promptHash}=run;
    const keys={system,task,model,version,configHash,promptHash};
    const id=JSON.stringify(keys);
    if(!groups.has(id)) groups.set(id,{...keys,trials:0,passed:0,repaired:0,smokePassed:0,
      previews:0,editedPreviews:0,deliveries:0,verifiedDeliveries:0,unchangedStarters:0,
      routesChecked:0,routesPassed:0,peakContext:0,generated:0,failures:[]});
    const group=groups.get(id);
    group.trials++;
    group.peakContext=Math.max(group.peakContext,run.peakContext);
    group.generated+=run.generated;
    const last=run.attempts?.at(-1);
    const check=last?.verification;
    if(run.ran) group.previews++;
    if(run.latestEditRun) group.editedPreviews++;
    if(check?.starter?.changed?.length===0) group.unchangedStarters++;
    if(check?.delivery) {
      group.deliveries++;
      if(passed(run,check) && check.gameplay?.passed && check.starter?.changed?.length!==0) group.verifiedDeliveries++;
    }
    if(check?.smokePassed) group.smokePassed++;
    if(check?.gameplay) group.routesChecked++;
    if(check?.gameplay?.passed) group.routesPassed++;
    if(passed(run,check)) {
      group.passed++;
      if(last.phase==="repair") group.repaired++;
    } else {
      group.failures.push({started:run.started,reason:check?.reason ??
        (!check ? "Missing final verification" : !run.edits ? "No edits" : "Incomplete verification"),
        firstFailure:check?.gameplay?.failure});
    }
  }
  return [...groups.values()];
}

async function main([op,...args]){
  if(op==="verify" && args.length>=3 && args.length<=5) {
    const [system,root,out,trace,task]=args;
    if(task) plan(system,task);
    const check=await verify(system,root,out,undefined,task);
    if(trace && trace!=="-") {
      const prompt=recoveryPrompt(check,score(readFileSync(trace,"utf8"),system));
      if(prompt) writeFileSync(join(out,"repair.txt"),prompt);
    }
    if(check.reason || !check.smokePassed || !check.artifact) process.exitCode=1;
    return check;
  }
  if(op==="list") return {systems:Object.keys(systems),tasks:Object.keys(prompts)};
  if(op==="plan") return plan(...args);
  if(op==="score") {
    const [system,trace]=args;
    if(!Object.hasOwn(systems,system)) throw Error("Specify system and trace.jsonl");
    return score(readFileSync(trace,"utf8"),system);
  }
  if(op==="summary" && args.length) {
    const dirs=args.map(dir=>realpathSync(dir));
    if(new Set(dirs).size!==dirs.length) throw Error("Duplicate benchmark directory.");
    return summarize(dirs.map(report));
  }
  if(op==="compare" && args.length){
    const rows=args.map(report);
    if(new Set(rows.map(r=>r.task)).size!==1) throw Error("Compare the same task across runs.");
    return rows;
  }
  if(op!=="run" || args.length!==4) throw Error("Use list, plan SYSTEM TASK, run SYSTEM TASK MODEL NEW_DIR, score SYSTEM TRACE, verify SYSTEM GAME_DIR NEW_DIR [TRACE|-] [TASK], compare DIR..., or summary DIR...");
  const [system,task,model,folder]=args;
  const spec=plan(system,task);
  if(!/^[\w.-]+\/[\w./:-]+$/.test(model)) throw Error("Use provider/model");
  const dir=resolve(folder), game=join(dir,"game");
  mkdirSync(dir,{mode:0o700});
  mkdirSync(game);
  const save=(name,data)=>writeFileSync(join(dir,name),data);
  save("prompt",spec.prompt);
  const permission={"*":"deny",glob:"allow",read:"allow",edit:"allow",external_directory:"deny"};
  for(const tool of ["catalog","platform","examples","build","frame","input","loadMedia","encodeArt","encodeAudio","memory","cpu"])
    permission["romdev_"+tool]="allow";
  const config={plugin:[new URL("./agent-edit.mjs",import.meta.url).href],share:"disabled",autoupdate:false,permission,agent:{build:{steps:14}},
    mcp:{romdev:{type:"remote",url:benchmarkEndpoint()+"/mcp",headers:{"x-romdev-context":"small"},enabled:true}}};
  save("opencode.json",JSON.stringify(config,null,2));
  const meta={...spec,model,configHash:hash(JSON.stringify(config)),started:new Date().toISOString(),version:JSON.parse(readFileSync(new URL("../../package.json",import.meta.url))).version};
  save("benchmark.json",JSON.stringify(meta,null,2));
  const trace=join(dir,"trace.jsonl");
  const attempts=[];
  const deadline=Date.now()+1500000;
  let prompt=spec.prompt, sid;
  for(const phase of ["initial","repair"]) {
    const remaining=deadline-Date.now();
    if(remaining<=0) break;
    const out=openSync(trace,phase==="initial"?"wx":"a"), err=openSync(join(dir,"stderr.log"),"a");
    let child;
    try {
      child=spawnSync("opencode",["run","--dir",game,"--format","json","-m",model,...(sid?["--session",sid]:[]),prompt],
        {cwd:game,stdio:["ignore",out,err],timeout:remaining,env:{...process.env,PWD:game,ROMDEV_EDIT_SYSTEM:system,OPENCODE_CONFIG:join(dir,"opencode.json"),OPENCODE_DISABLE_AUTOUPDATE:"true"}});
    } finally {closeSync(out);closeSync(err);}
    const attempt={phase,exitCode:child.status,signal:child.signal};
    attempts.push(attempt);
    const persist=()=>save("benchmark.json",JSON.stringify({...meta,exitCode:child.status,signal:child.signal,attempts},null,2));
    persist();
    if(child.error) throw child.error;
    if(child.status!==0) {process.exitCode=1; break;}
    const text=readFileSync(trace,"utf8");
    const stats=score(text,system);
    const check=await verify(system,game,join(dir,phase),undefined,task);
    attempt.verification=check;
    persist();
    if(phase==="repair") break;
    prompt=recoveryPrompt(check,stats);
    if(!prompt) break;
    sid=text.split("\n").filter(Boolean).map(line=>JSON.parse(line).sessionID).find(Boolean);
    if(!sid) break;
    save("repair.txt",prompt);
  }
  const result=report(dir);
  const final=attempts.at(-1)?.verification;
  if(!passed(result,final)) process.exitCode=1;
  return result;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(await main(process.argv.slice(2)),null,2));}
  catch(e){console.error(e.message);process.exitCode=1;}
}

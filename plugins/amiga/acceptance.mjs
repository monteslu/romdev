// Acceptance through romdev's registered tools. No standalone emulator.
import assert from "node:assert/strict";
import {resolve,join} from "node:path";
import {mkdir} from "node:fs/promises";
import {buildToolRegistry,runTool} from "../../packages/romdevtools/src/http/tool-registry.js";
import {clearHost} from "../../packages/romdevtools/src/mcp/state.js";

const key="amiga-acceptance",tools=buildToolRegistry(key);
const out=resolve(process.argv[2]);
await mkdir(out,{recursive:true});
async function call(name,args) {
  const response=await runTool(tools.get(name),args,key);
  assert.ok(response.ok && response.result?.ok!==false,response.result?.log || response.error);
  return response.result;
}
async function status() {
  const {hex}=await call("memory",{op:"read",region:"system_ram",offset:0x30000,length:16,inline:true});
  const ram=Buffer.from(hex,"hex");
  assert.equal(ram.readUInt16BE(0),0xf3aa);
  const [tick,x,y,score,miss,joy,fire]=Array.from({length:7},(_,i)=>ram.readUInt16BE(2+2*i));
  return {tick,x,y,score,miss,joy,fire};
}
const step=(frames,...keys)=>({frames,input:{ports:[Object.fromEntries(keys.map(k=>[k,true]))]}});
const seq=steps=>call("input",{op:"sequence",steps});
const shot=name=>call("frame",{op:"screenshot",path:join(out,name+".png")});
const close=()=>clearHost(key);

export {out,call,status,step,seq,shot,close};

import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpHandler, McpServer as Modern } from "@modelcontextprotocol/server";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CORES } from "../src/cores/registry.js";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { liveSkillDoc, mcpPreamble } from "../src/http/skill-doc.js";
import { compactListing, supportedSystems, toolSummary } from "../src/mcp/discovery.js";
import { registerTools } from "../src/mcp/tools/index.js";
import { withV1ToolApi } from "../src/mcp/v2-adapter.js";
import { clearHost } from "../src/mcp/state.js";

const key = "discovery-test";
const registry = buildToolRegistry(key);
async function call(name, args) {
  const response = await runTool(registry.get(name), args, key);
  assert.ok(response.ok, response.error);
  return response.result;
}

test("startup advertises all tools and systems independent of local installations", async () => {
  const skill = await liveSkillDoc();
  const manual = await liveSkillDoc({full:true});
  assert.ok(skill.length < 11000 && manual.length > 5 * skill.length);
  assert.ok(mcpPreamble.length < 4096);
  assert.match(supportedSystems({extra:{displayName:"Test console",pkg:"missing"}}), /extra=Test console/);
  assert.deepEqual(Object.keys(toolSummary).sort(), [...registry.keys()].sort());
  for (const doc of [skill,mcpPreamble]) {
    for (const id of [...Object.keys(CORES),"wasmcart","jsgame",...registry.keys()]) {
      assert.ok(doc.toLowerCase().includes(id.toLowerCase()), id);
    }
    assert.match(doc.slice(0,1500), /NEVER install a host compiler.*emulator.*debugger/);
    assert.match(doc, /frame\(\{"op":"screenshot"/);
    assert.match(doc, /frame\(\{"op":"video"/);
    assert.match(doc, /before making a helper/i);
  }
});

test("common tasks lead to a usable built-in operation", async () => {
  for (const [query,tool,op] of [
    ["take a screenshot of gameplay","frame","screenshot"],
    ["save a PNG","frame","screenshot"], ["look at game","frame","screenshot"],
    ["grab screen","frame","screenshot"], ["record gameplay with audio","frame","video"],
    ["make a NES game","examples","list"], ["see my gameplay","frame","screenshot"],
    ["Game Boy Color","platform","doc"], ["MP4","frame","video"], ["capture audio","audioDebug","record"],
    ["check FPS","frame","timing"], ["debugger","cpu","read"],
    ["compile NES code","build","run"], ["load ROM","loadMedia"],
    ["press button","input","press"], ["inspect variables","memory","read"],
    ["peek","memory","read"], ["poke","memory","write"],
    ["convert PNG to SNES tiles","encodeArt","tiles"], ["convert music","encodeAudio","famitone"],
    ["decompile","disasm","decompile"], ["Dreamcast","platform","doc"], ["Sega Saturn","platform","doc"],
    ["wasmcart wildcard snapshot","wasm","debugState"], ["cartwheel rollback","platform","doc"],
    ["trace assertions","input","sequence"],
    ["sample screenshots every interval","recordSession"],
  ]) {
    const {matches} = await call("catalog",{op:"search",query});
    assert.equal(matches[0]?.tool,tool,query);
    const a = matches[0].example;
    assert.equal(a.op ?? a.stage ?? a.output ?? a.target,op,query);
    assert.ok(registry.get(tool).inputSchema.safeParse(a).success,query);
    assert.ok(matches.length <= 3);
  }
  for (const query of ["Game Boy Color","gameboy color","GBC"]) {
    const data = await call("catalog",{op:"search",query});
    assert.equal(data.matches[0].example.platform,"gbc",query);
  }
  const nes = await call("catalog",{op:"search",query:"compile",platform:"nes"});
  assert.equal(nes.matches[0].example.platform,"nes");
  assert.doesNotMatch(JSON.stringify(nes), /dreamcast/i);
  const help = await call("catalog",{op:"help",tool:"frame",fields:["path"]});
  assert.deepEqual(Object.keys(help.fields),["path"]);
  assert.match(help.fields.path.description,/screenshot/);
  assert.ok(!help.schema);
  for (const args of [{op:"search"},{op:"help",tool:"__proto__"},{op:"help",tool:"frame",fields:["oops"]}]) {
    assert.equal((await runTool(registry.get("catalog"),args,key)).ok,false);
  }
});

test("suggested screenshot and MP4 actions actually produce files in one session", async t => {
  const dir = await mkdtemp(path.join(tmpdir(),"romdev-discover-"));
  t.after(async () => { clearHost(key); await rm(dir,{recursive:true,force:true}); });
  const cart = fileURLToPath(new URL("fixtures/avsync.wasc",import.meta.url));
  const loaded = await call("loadMedia",{platform:"wasmcart",path:cart});
  assert.match(loaded.nextActions.video,/frame.*video/);
  await call("frame",{op:"step",frames:3});
  for (const [query,ext] of [["screenshot","png"],["video","mp4"]]) {
    const {matches:[{tool,example}]} = await call("catalog",{op:"search",query});
    const file = path.join(dir,"game."+ext);
    await call(tool,{...example,path:file,...(ext === "mp4" ? {frames:30} : {})});
    const bytes = await readFile(file);
    assert.equal(ext === "mp4" ? bytes.toString("ascii",4,8) : bytes.toString("ascii",1,4),ext === "mp4" ? "ftyp" : "PNG");
  }
});

const info = {name:"discovery",version:"1"};
async function modernList(compact) {
  const handler = createMcpHandler(() => {
    const s = new Modern(info,{capabilities:{tools:{}}});
    registerTools(withV1ToolApi(s,{sessionParam:true}),z,"modern-discovery");
    if (compact) compactListing(s,z,{modern:true,small:compact==="small"});
    return s;
  },{legacy:"reject"});
  const protocol = "2026-07-28";
  const response = await handler.fetch(new Request("http://localhost/mcp",{
    method:"POST", headers:{"content-type":"application/json","mcp-protocol-version":protocol,
      "mcp-method":"tools/list","mcp-name":"tools/list"},
    body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list",params:{
      _meta:{"io.modelcontextprotocol/protocolVersion":protocol,"io.modelcontextprotocol/clientCapabilities":{}}}}),
  }));
  return (await response.json()).result.tools;
}

async function legacyList(compact) {
  const s = new McpServer(info,{capabilities:{tools:{}}});
  registerTools(s,z,"legacy-discovery");
  if (compact) compactListing(s,z,{small:compact==="small"});
  const [a,b] = InMemoryTransport.createLinkedPair();
  const client = new Client(info);
  await Promise.all([s.connect(b),client.connect(a)]);
  try {
    const result = await client.callTool({name:"catalog",arguments:{op:"help",tool:"frame",detail:true}});
    assert.match(JSON.parse(result.content[0].text).schema.properties.path.description,/screenshot/);
    return (await client.listTools()).tools;
  } finally { await client.close(); await s.close(); }
}

for (const list of [legacyList, modernList]) {
  test(list.name + " reduces discovery text without dropping any options or constraints", async t => {
    const full = await list(false), brief = await list(true);
    const size = x => JSON.stringify(x).length;
    t.diagnostic(`${size(full)} to ${size(brief)} characters`);
    assert.ok(size(brief) < size(full) * 0.45);
    const contract = tools => JSON.parse(JSON.stringify(tools,(k,v) => k === "description" && typeof v === "string" ? undefined : v));
    assert.deepEqual(contract(brief),contract(full));
    const small = await list("small");
    for (const listing of [full,brief,small]) JSON.stringify(listing,(k,v)=>{
      if(k==="items") assert.ok(!Array.isArray(v),"MCP array items must be a single schema");
      return v;
    });
    t.diagnostic("Small listing " + size(small) + " characters");
    const fields = tools => tools.map(t=>[t.name, Object.keys(t.inputSchema.properties), t.inputSchema.required]);
    assert.deepEqual(fields(small),fields(full));
    assert.ok(size(small)<size(brief)*0.72);
    for (const name of ["build","input","examples","platform"]) {
      const schema = tools => tools.find(t=>t.name===name).inputSchema.properties;
      for (const key of ["op","output","play","review"])
        assert.deepEqual(schema(small)[key],schema(brief)[key]);
    }
  });
}

test("examples listing supplies a runnable fork and corrects a misplaced destinationDir", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "romdev-fork-"));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const list = await call("examples", {op:"list", platform:"pico8"});
  assert.ok(list.examples.some(e => e.example === list.fork.example));
  assert.equal(list.fork.op, "fork");
  assert.ok(list.fork.name && list.fork.path);
  const wrong = await runTool(registry.get("examples"), {
    op:"fork", example:"pico8/platformer", title:"Firefly Frog", destinationDir:dir,
  }, key);
  assert.equal(wrong.ok, false);
  assert.match(wrong.error, /destinationDir.*path.*name/);
  await call("examples", {...list.fork, example:"pico8/platformer", name:"Firefly Frog", path:dir});
  assert.match(await readFile(path.join(dir,"main.p8"),"utf8"), /^pico-8 cartridge/);
});

test("a short example name with a separate platform selects the same donor", async () => {
  const expected = await call("examples", {op:"show", example:"genesis/shmup"});
  const actual = await call("examples", {op:"show", platform:"genesis", example:"shmup"});
  assert.deepEqual(actual, expected);
  for (const args of [{example:"shmup"}, {platform:"genesis", example:"shmup", template:"sports"}]) {
    const result = await runTool(registry.get("examples"), {op:"show", ...args}, key);
    assert.equal(result.ok, false);
  }
});

test("small MCP sessions keep every starter and page sources without affecting other clients", async t => {
  const server = new McpServer(info,{capabilities:{tools:{}}});
  registerTools(server,z,"small-pages",{small:true});
  compactListing(server,z,{small:true});
  const [a,b] = InMemoryTransport.createLinkedPair();
  const client = new Client(info);
  await Promise.all([server.connect(b),client.connect(a)]);
  t.after(async()=>{await client.close(); await server.close();});
  const request = async (name,args) => {
    const result = await client.callTool({name,arguments:args});
    assert.ok(!result.isError,result.content[0].text.slice(0,150));
    return JSON.parse(result.content[0].text);
  };
  const status=await request("catalog",{op:"status"});
  assert.match(status.nextStep,/examples.*fork.*build/);
  assert.equal(status.serverHealth.requestTelemetry,undefined);
  assert.ok((await request("catalog",{op:"status",detail:true})).serverHealth.requestTelemetry);
  assert.ok((await call("catalog",{op:"status"})).serverHealth.requestTelemetry);
  for (const platform of [undefined,"nes","nds"]) {
    const spec = {op:"list",platform};
    const short = await request("examples",spec);
    const full = await call("examples",spec);
    const size = x=>JSON.stringify(x).length;
    t.diagnostic((platform ?? "all")+" examples "+size(full)+" to "+size(short)+" characters");
    assert.deepEqual(short.examples.map(x=>x.example),full.examples.map(x=>x.example));
    assert.deepEqual(short.fork,full.fork);
    assert.ok(size(short)<size(full)*0.65);
    assert.deepEqual(await request("examples",{...spec,slim:false}),full);
  }
  const spec = {op:"show",example:"nes/platformer"};
  const original = await call("examples",spec);
  let page = await request("examples",spec);
  assert.ok(page.nextOffset && page.source.length<=2400);
  let text = page.source;
  while (page.nextOffset!=null) {
    page = await request("examples",{...spec,offset:page.nextOffset});
    assert.ok(page.source.length>0);
    text+=page.source;
  }
  assert.equal(text,original.source);
  assert.deepEqual(await request("examples",{...spec,slim:false}),original);
  const doc = {op:"doc",platform:"nes",name:"mental_model"};
  assert.deepEqual(await request("platform",doc),await call("platform",{...doc,slim:true}));
  assert.deepEqual(await request("platform",{...doc,slim:false}),await call("platform",doc));
});

test("platform-specific help suggests calls for the requested target",async()=>{
  const help=(tool,platform)=>call("catalog",{op:"help",tool,platform});
  assert.equal((await help("build","Game Boy Color")).examples[0].platform,"gbc");
  const dos = await help("disasm","dos");
  assert.deepEqual(dos.examples,[{platform:"dos",target:"rom",path:"/absolute/game.com",length:32,inline:true}]);
  assert.deepEqual((await help("examples","wasmcart")).examples,[]);
  assert.deepEqual((await help("encodeAudio","gbc")).examples,[{target:"gbc",preset:"glide"}]);
  assert.equal((await help("build")).examples[0].platform,"nes");
});

test("gameplay queries choose available starters without hiding other choices",async()=>{
  for (const [platform,query,id] of [
    ["gbc","jump between platforms and collect lights","platformer"],
    ["genesis","co-op shooter","shmup_2p"],
    ["sms","two-player shooter","shmup_2p"],
    ["nes","co-op shooter","shmup"],
    ["nes","catch falling apples and dodge stones","catch_game"],
    ["pce","catch fruit in a basket","catch_game"],
    ["msx","catch falling coins","catch_game"],
    ["snes","falling blocks","puzzle"],
    ["dos","brick breaker","sports"],
    ["saturn","kart racing","racing"],
  ]) {
    const spec={op:"list",platform};
    const baseline=await call("examples",spec);
    for(const slim of [false,true]){
      const result=await call("examples",{...spec,query,slim});
      assert.equal(result.fork.example,platform+"/"+id);
      assert.equal(result.examples[0].example,result.fork.example);
      assert.ok(result.adapt);
      assert.deepEqual(result.examples.map(r=>r.example).sort(),baseline.examples.map(r=>r.example).sort());
    }
    assert.deepEqual(await call("examples",spec),baseline);
  }
  const spec={op:"list",platform:"nes"};
  assert.deepEqual(await call("examples",{...spec,query:"unknown"}),await call("examples",spec));
});

test("catalog passes gameplay intent to examples and directs setup requests to built-in tools",async()=>{
  const query="make a GBC game to catch falling food";
  const {matches:[choice]}=await call("catalog",{op:"search",query});
  assert.equal(choice.tool,"examples");
  assert.equal(choice.example.query,query);
  assert.equal((await call(choice.tool,choice.example)).fork.example,"gbc/catch_game");
  for(const query of ["which SDCC for GBC","install cc65 for NES"]){
    const result=await call("catalog",{op:"search",query});
    assert.equal(result.matches[0].tool,"build");
    assert.match(result.hint,/built in/);
  }
  for(const [query,tool] of [["test platformer pickups","build"],["record video of racing","frame"]]){
    assert.equal((await call("catalog",{op:"search",query})).matches[0].tool,tool);
  }
});

test("agents can find verification and visual regression without learning new tool names",async()=>{
  const delivery=await call("catalog",{op:"search",query:"verify saved SNES binary matches source"});
  assert.equal(delivery.matches[0].example.output,"verifyDelivery");
  assert.equal(delivery.matches[0].example.outputPath,"/absolute/game.sfc");
  const review=await call("catalog",{op:"search",query:"visual regression baseline"});
  assert.equal(review.matches[0].example.review.baseline,"record");
});

test("agents can find the lab and the interactive relay in the existing cheats tool", async () => {
  const lab = await call("catalog", {op:"search", query:"ROM hacking lab"});
  assert.equal(lab.matches[0].example.op, "lab");
  const relay = await call("catalog", {op:"search", query:"shared health mashup"});
  assert.equal(relay.matches[0].example.op, "mashup");
  const doc = await call("platform", {op:"doc", platform:"romhacking", name:"lab"});
  assert.match(JSON.stringify(doc), /mashup play/);
});

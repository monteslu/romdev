// SNES C end-to-end through MCP buildSource + loadMedia.
//
// Confirms the language:"c" SNES dispatch produces a ROM that actually
// loads in snes9x via the MCP tool surface - the full agent-facing flow
// for "I want C on SNES."

import { test } from "node:test";
import assert from "node:assert/strict";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";

import { registerTools } from "../src/mcp/tools/index.js";

async function startClient(key) {
  const server = new McpServer({ name: "snes-c-e2e", version: "0.0.1" }, { capabilities: { tools: {} } });
  registerTools(server, z, key);
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "snes-c-e2e-client", version: "0.0.1" }, { capabilities: {} });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return client;
}

function toJSON(res) {
  assert.equal(res.isError, undefined, "tool returned isError: " + JSON.stringify(res));
  return JSON.parse(res.content[0].text);
}

test("buildSource({platform:'snes', language:'c'}) (default pvsneslib) → loadable LoROM ROM", async t => {
  const { clearHost, getHost } = await import("../src/mcp/state.js");
  const key = "snes-c-returns";
  const client = await startClient(key);
  t.after(async () => {
    await clearHost(key);
    await client.close();
  });
  // R18 default: pvsneslib:true → idiomatic SNES C, PVSnesLib runtime linked.
  // Output is ≥ 32KB (PVSnesLib hdr.asm declares ROMBANKS 8 = 256KB allotted).
  const build = toJSON(await client.callTool({
    name: "build",
    arguments: { output: "rom", 
      platform: "snes",
      language: "c",
      source: `
        int scaled(int n) { return (n * 9) / 4; }
        int main(void) {
          volatile int *out = (volatile int *)0x7f0000;
          if (out) *out = scaled(-123);
          for (;;) {}
        }
      `,
    },
  }));
  assert.equal(build.ok, true, "snes C build failed:\n" + build.log);
  assert.equal(build.toolchain, "tcc816+wladx");
  assert.ok(build.binaryBytes >= 32 * 1024, "expected at least 32KB, got " + build.binaryBytes);
  // The build wrote the ROM to a temp path; we can ask the MCP to load it.
  const load = toJSON(await client.callTool({
    name: "loadMedia",
    arguments: { platform: "snes", path: build.binaryPath },
  }));
  assert.equal(load.loaded, true, "loadMedia failed: " + JSON.stringify(load));
  assert.equal(load.platform, "snes");
  // The WRAM pointer has a zero low word. Its bank must survive a null
  // check, and the signed division must truncate toward zero.
  const step = toJSON(await client.callTool({
    name: "frame", arguments: { op: "step",  frames: 4 },
  }));
  assert.ok(step.framesRun >= 4, "stepFrames returned " + JSON.stringify(step));
  const bytes = getHost(key).readMemory("system_ram", 0x10000, 2);
  assert.equal(Buffer.from(bytes).readInt16LE(), -276);
});

test("SNES racing presents the road while samples upload and starts a time trial", {timeout:60000}, async t => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { buildToolRegistry, runTool } = await import("../src/http/tool-registry.js");
  const { clearHost, getHost } = await import("../src/mcp/state.js");
  const key = "snes-racing-boot";
  const tools = buildToolRegistry(key);
  const root = await mkdtemp(join(tmpdir(),"romdev-snes-racing-"));
  t.after(async () => {
    await clearHost(key);
    await rm(root, {recursive:true,force:true});
  });
  const call = async (name, args) => {
    const response = await runTool(tools.get(name),args,key);
    assert.ok(response.ok, response.error || response.result?.log);
    return response.result;
  };
  const path = join(root,"Ember");
  await call("examples",{op:"fork",example:"snes/racing",path,name:"Ember"});
  const start = {frames:5,input:{ports:[{start:true}]}};
  const result = await call("build",{
    output:"run", platform:"snes", path, frames:180,
    play:{
      steps:[{frames:40},{frames:180},start,{frames:15},start,{frames:80,input:{ports:[{a:true,right:true}]}}],
      review:{path:join(root,"road.png"),expect:["nonflat","nonflat","any","nonflat","any","changed"]},
    },
  });
  assert.ok(result.review?.passed, JSON.stringify(result.review || result.log));
  // The Mode 7 title animates even without input. Check the cartridge's
  // existing telemetry block in bank $7E to distinguish it from real play.
  const ram = Buffer.from(getHost(key).readMemory("system_ram",0,65536));
  const offset = ram.indexOf(Buffer.from([0x45,0x43,0xbd]));
  assert.ok(offset >= 0, "missing Ember Circuit telemetry");
  assert.equal(ram[offset+3],2,"expected ST_RACE");
  assert.equal(ram[offset+4],1,"expected lap one");
  assert.equal(ram[offset+6],0x80,"expected SPC running in single-player mode");
  assert.ok(ram.readUInt16LE(offset+11)>0,"throttle did not move the car");
});

// Tests for the one-shot "open playtest" hint that runSource adds when
// no playtest window is open. Two invariants:
//   1. First runSource in a fresh MCP session attaches the hint.
//   2. Second runSource in the SAME session does NOT attach it (one-shot
//      gate prevents nagging legitimate headless flows: CI, automated
//      tests, agent working alone).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";

import { registerTools } from "../src/mcp/tools/index.js";

async function startClient() {
  const server = new McpServer(
    { name: "hint-test", version: "0.0.1" },
    { capabilities: { tools: {} } },
  );
  registerTools(server, z);
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client(
    { name: "hint-test-client", version: "0.0.1" },
    { capabilities: {} },
  );
  await Promise.all([server.connect(st), client.connect(ct)]);
  return client;
}

function parseToolJson(res) {
  const text = res.content.find((c) => c.type === "text")?.text ?? "";
  return JSON.parse(text);
}

// Smallest possible NES C source - compiles cleanly through cc65 and
// runs for a couple of frames without crashing. We don't care what it
// draws, only that the build succeeds so runSource gets to the hint.
const NES_TINY = `
#include <stdint.h>
void main(void) { while (1) {} }
`;

test("runSource: first call in a session attaches the playtest hint", { timeout: 60000 }, async () => {
  const client = await startClient();
  const res = await client.callTool({
    name: "build",
    arguments: { output: "run",  platform: "nes", source: NES_TINY, frames: 2 },
  });
  const parsed = parseToolJson(res);
  assert.equal(parsed.ok, true, "build should succeed:\n" + JSON.stringify(parsed, null, 2));
  const call = parsed.nextActions.screenshot.match(/^frame\((.+)\)$/);
  assert.ok(call);
  const shot = await client.callTool({ name: "frame", arguments: JSON.parse(call[1]) });
  assert.ok(shot.content.some(item => item.type === "image" && item.mimeType === "image/png"));
  assert.match(parsed.nextActions.video, /frame.*video/);
  assert.ok(parsed.hint, "first call must include the playtest hint");
  assert.match(parsed.hint, /playtest/i);
});

test("runSource: second call in the same session does NOT attach the hint", { timeout: 60000 }, async () => {
  const client = await startClient();
  // First call primes the gate.
  parseToolJson(await client.callTool({
    name: "build",
    arguments: { output: "run",  platform: "nes", source: NES_TINY, frames: 2 },
  }));
  // Second call must omit hint.
  const r2 = await client.callTool({
    name: "build",
    arguments: { output: "run",  platform: "nes", source: NES_TINY, frames: 2 },
  });
  const parsed2 = parseToolJson(r2);
  assert.equal(parsed2.ok, true);
  assert.equal(parsed2.hint, undefined, "second call must not nag with another hint");
});

test("PICO-8 cart browser is a failed run and never consumes the playtest hint", async t => {
  const client = await startClient();
  t.after(() => client.close());
  const run = source => client.callTool({
    name: "build", arguments: { output: "run", platform: "pico8", source, frames: 60 },
  });
  const verify = async () => parseToolJson(await client.callTool({
    name: "frame", arguments: { op: "verify", frames: 20 },
  }));
  for (const source of ["function _draw() tri(0) end", "function _init() missing() end", "function _draw( invalid"]) {
    const result = await run(source);
    const parsed = parseToolJson(result);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.stage, "run");
    assert.equal(parsed.check, "fake08CartBrowser");
    assert.match(parsed.error, /Lua/);
    assert.equal(parsed.hint, undefined);
    assert.equal(parsed.nextActions, undefined);
    assert.ok(result.content.some(c => c.type === "image"));
    const check = await verify();
    assert.equal(check.verified, false);
    assert.ok(check.issues.some(i => i.check === "fake08CartBrowser"));
  }
  const good = parseToolJson(await run("function _draw() cls(1) rectfill(10,10,80,80,7) end"));
  assert.equal(good.ok, true);
  assert.match(good.hint, /playtest/);
  assert.equal((await verify()).verified, true);
});

test("PICO-8 starter games run without a cart browser warning", async t => {
  const client = await startClient();
  t.after(() => client.close());
  for (const name of ["shmup", "platformer", "racing", "sports", "puzzle"]) {
    const source = await readFile(new URL(`../examples/pico8/templates/${name}.p8`, import.meta.url), "utf8");
    const result = parseToolJson(await client.callTool({
      name: "build", arguments: { output: "run", platform: "pico8", source, frames: 60 },
    }));
    assert.equal(result.ok, true, name + " " + JSON.stringify(result));
  }
});

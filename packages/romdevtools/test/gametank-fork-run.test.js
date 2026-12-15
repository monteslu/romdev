// A forked GameTank example must build AND RUN through build({output:'run', path}).
//
// The GameTank SDK's assembly pulls in a generated `modules_enabled.inc`, which a
// fork copies into the project. output:'rom' and 'project' forwarded the dir's .inc
// files to ca65 as asmIncludes, but the output:'run' dir path dropped them, so every
// GameTank genre example failed its first run with
//   main.s:8: Error: Cannot open include file 'modules_enabled.inc'
// while output:'rom' on the same dir built fine.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";

import { registerTools } from "../src/mcp/tools/index.js";

async function startClient() {
  const server = new McpServer({ name: "gt-fork-run", version: "0.0.1" }, { capabilities: { tools: {} } });
  registerTools(server, z);
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "gt-fork-run-client", version: "0.0.1" }, { capabilities: {} });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return client;
}

const json = (res) => JSON.parse(res.content.find((c) => c.type === "text")?.text ?? "{}");

test("a forked GameTank example builds and runs with output:'run'", { timeout: 240000 }, async () => {
  const client = await startClient();
  const dir = await mkdtemp(path.join(tmpdir(), "romdev-gt-fork-run-"));
  try {
    const fork = await client.callTool({ name: "examples", arguments: { op: "fork", example: "gametank/shmup", name: "gt_fork_run", path: dir, overwrite: true } });
    assert.notEqual(fork.isError, true, "fork failed: " + JSON.stringify(json(fork)).slice(0, 400));

    const res = await client.callTool({
      name: "build",
      arguments: { output: "run", platform: "gametank", path: dir, frames: 30, screenshotPath: path.join(dir, "shot.png") },
    });
    const text = res.content.find((c) => c.type === "text")?.text ?? "";
    assert.doesNotMatch(text, /Cannot open include file/, "the fork's modules_enabled.inc did not reach ca65");
    const r = JSON.parse(text);
    assert.notEqual(r.ok, false, "run failed: " + text.slice(0, 600));
    assert.ok(r.screenshotPath, "the run should return its screenshot path: " + text.slice(0, 400));
  } finally {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  }
});

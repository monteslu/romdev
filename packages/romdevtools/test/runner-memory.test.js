import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryVictims } from "../src/mcp/runner-memory.js";

const samples = [
  {runner:"active", mb:3200, busy:true},
  {runner:"small", mb:800},
  {runner:"large", mb:1700},
  {runner:"human", mb:3600, windowOpen:true},
  {runner:"exited", mb:null},
];
const victims = (budget) => memoryVictims(samples, 4096, budget).map(v => v.runner);

test("combined RSS budget removes only enough workers, preserving human play last", () => {
  assert.deepEqual(victims(9300), []);
  assert.deepEqual(victims(8192), ["large"]);
  assert.deepEqual(victims(6800), ["large", "small"]);
  assert.deepEqual(victims(3600), ["large", "small", "active"]);
  assert.deepEqual(victims(3000), ["large", "small", "active", "human"]);
});
test("individual violations do not cause duplicate pool evictions", () => {
  const over = {runner:"over", mb:4097};
  const result = memoryVictims([...samples, over], 4096, 9300);
  assert.deepEqual(result.map(v => v.runner), ["over"]);
  assert.match(result[0].reason, /ROMDEV_RUNNER_MAX_RSS_MB/);
});

test("plugin limits tighten the runner ceiling and release pressure on the pool", () => {
  const plugin = { runner: "emulator", mb: 1600, limit: 1536, busy: true };
  const result = memoryVictims([...samples, plugin], 4096, 9300);
  assert.deepEqual(result.map(v => v.runner), ["emulator"]);
  assert.match(result[0].reason, /ROMDEV_PLUGIN_MAX_RSS_MB/);
  assert.match(memoryVictims([plugin], 1024, 4096)[0].reason, /ROMDEV_RUNNER_MAX_RSS_MB/);
});

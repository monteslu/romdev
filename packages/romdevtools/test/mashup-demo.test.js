import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mashupDemo } from "../src/analysis/mashup-demo.js";
import { mashup } from "../src/analysis/mashup.js";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { readPlan } from "../src/cli/mashup.js";

test("relay demo crosses both cartridge boundaries on actual game events", { timeout: 60000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "rd-relay-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const output = join(dir, "relay");
  const key = "demo-mashup";
  const tool = buildToolRegistry(key).get("cheats");
  const demo = await runTool(tool, { op:"mashup", demo:true, outputDir:output }, key);
  assert.ok(demo.ok, JSON.stringify(demo.error));
  const { planPath, plan } = demo.result;
  await assert.rejects(mashupDemo(output), /EEXIST/);
  assert.deepEqual(
    JSON.parse(await readFile(planPath, "utf8")).games.map((g) => g.path),
    ["court.nes", "space.gb"],
  );
  assert.deepEqual(await readPlan(planPath), plan);
  const run = await runTool(tool, {op:"mashup",plan,outputDir:join(dir,"log")}, key);
  assert.ok(run.ok, JSON.stringify(run.error));
  const result = JSON.parse(await readFile(run.result.reportPath));
  assert.equal(run.result.omittedSamples, result.frames - 8);
  assert.equal(run.result.samples.at(-1).frame, result.frames);
  const [point, wave] = result.events;
  assert.equal(point.written, 180);
  assert.equal(wave.rule, 2);
  assert.equal(result.samples[point.frame - 1].values[2], 180);
  assert.equal(result.samples[wave.frame - 1].values[2], 0);
  assert.ok(result.events.some((e) => e.rule === 1 && e.written === undefined));
  assert.deepEqual(
    result.events.slice(0, 2).map((e) => e.active),
    ["space", "court"],
  );
});

test("the published lab walkthrough makes the relay switch on one kill", {timeout:60000}, async t => {
  const dir = await mkdtemp(join(tmpdir(), "rd-fast-"));
  t.after(() => rm(dir, {recursive:true,force:true}));
  const { plan } = await mashupDemo(join(dir, "relay"));
  const guide = await readFile(new URL("../src/platforms/_guides/LAB.md", import.meta.url), "utf8");
  const recipe = [...guide.matchAll(/```json\n([\s\S]*?)\n```/g)].map(m=>JSON.parse(m[1])).find(r=>r.plan.saveVariant);
  const game = plan.games[1];
  const key = "relay-lab";
  const tool = buildToolRegistry(key).get("cheats");
  const response = await runTool(tool, {...recipe,path:game.path,outputDir:join(dir,"fast")}, key);
  assert.ok(response.ok, JSON.stringify(response.error));
  const {verified,variant,patch,winner} = response.result;
  assert.ok(verified, JSON.stringify(response.result));
  assert.equal(winner,"sweep-1");
  assert.equal(variant.sha256,patch.variantHash);
  game.path=variant.path;
  const result = await mashup({plan});
  assert.deepEqual(result.events.slice(0,2).map(r=>r.frame),[312,358]);
});

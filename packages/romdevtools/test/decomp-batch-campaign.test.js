import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { runCampaign } from "../src/decomp/batch-campaign.js";
import { normalizeTarget, runBatch } from "../src/decomp/plan.js";

async function fixture(t) {
  const ws = await mkdtemp(path.join(tmpdir(), "batch-test-"));
  t.after(() => rm(ws, { recursive: true, force: true }));
  const abs = p => path.join(ws, p);
  for (const file of ["rom", "config", "symbols", "map"]) await writeFile(abs(file), "original");
  const project = { ws, abs, id: "test", m: { rom: { path: "rom" }, built: { map: "map" },
    splat: { yaml: "config", symbolAddrs: ["symbols"] }, toolchain: { compiler: "ido" } } };
  const run = (symbols, measure, options) => runCampaign(project, symbols,
    { campaign: "pass", maxFunctions: 12, timeBudgetS: 10, ...options }, normalizeTarget, measure);
  return { project, run };
}

test("bounded campaign resumes in order and counts only local exact bytes", async t => {
  const { run } = await fixture(t);
  const queue = ["A", { symbol: "B", segment: "one", va: "0x80" }, { symbol: "B", segment: "two" }, "C"];
  const seen = [];
  const measure = async target => {
    seen.push(target.symbol);
    if (target.symbol === "C") return { error: "unknown function" };
    if (target.segment === "two") return { sizeBytes: 16, missingDeclarations: ["missing"] };
    return { compileSucceeded: true, exactFunctionMatch: true, sizeBytes: target.segment ? 8 : 72,
      functionLocal: target.segment ? "mismatch" : "exact" };
  };
  const first = await run(queue, measure, { maxFunctions: 1 });
  assert.equal(first.remaining, 3);
  assert.equal(first.resume.campaign, "pass");
  const result = await run(undefined, measure);
  assert.deepEqual(seen, ["A", "B", "B", "C"]);
  assert.equal(result.done, true);
  assert.equal(result.matchedBytes, 72);
  assert.equal(result.attemptedBytes, 96);
  assert.equal(result.matchedBytePercent, 75);
  assert.equal(result.unknownSize, 1);
  assert.equal(result.exactMatches, 1);
  assert.deepEqual(result.nextSteps.map(n => n.call.op), ["context", "diagnose", "resolve"]);
  assert.equal(result.nextSteps[1].call.va, 128);
  assert.equal(result.nextSteps[1].call.segment, "one");
  assert.deepEqual(await run(queue, assert.fail), result);
});

test("checkpoint survives interruption, rejects concurrent writers and stops between functions", async t => {
  const { run } = await fixture(t);
  const expired = await run(["A", "B"], assert.fail, { started: Date.now() - 11000 });
  assert.equal(expired.completed, 0);
  assert.equal(expired.matchedBytePercent, null);
  await assert.rejects(run(undefined, async target => {
    await assert.rejects(run(undefined, assert.fail), { code: "CAMPAIGN_LOCKED" });
    if (target.symbol === "B") throw new Error("interrupted");
    return { error: "resolve" };
  }), /interrupted/);
  const done = await run(undefined, async target => {
    assert.equal(target.symbol, "B");
    return { error: "resolve" };
  });
  assert.equal(done.completed, 2);
});

test("queue and reference mutations cannot mix measurements", async t => {
  const { run, project } = await fixture(t);
  const stale = { code: "CAMPAIGN_STALE" };
  await run(["A", "B"], async () => ({ error: "unresolved" }), { maxFunctions: 1 });
  await assert.rejects(run(["B", "A"], assert.fail), stale);
  for (const name of ["rom", "config", "symbols", "map"]) {
    await writeFile(project.abs(name), "modified");
    await assert.rejects(run(undefined, assert.fail), stale);
    await writeFile(project.abs(name), "original");
  }
  await assert.rejects(run(undefined, async () => {
    project.m.toolchain.compiler = "gcc";
    return { error: "unresolved" };
  }), stale);
  project.m.toolchain.compiler = "ido";
  assert.equal((await run(undefined, assert.fail, { started: Date.now() - 11000 })).completed, 1);
});

test("named runBatch preserves unnamed behavior and rejects unsafe or unbounded input", async t => {
  const { project, run } = await fixture(t);
  const bad = { code: "BAD_ARGS" };
  for (const symbols of [undefined, [], ["A", { symbol: "A" }], Array(513).fill("A"), [{ symbol: "A", va: "BAD!" }]]) {
    await assert.rejects(run(symbols, assert.fail), bad);
  }
  for (const options of [{ campaign: "../pass" }, { timeBudgetS: 0 }, { maxFunctions: 513 }]) {
    await assert.rejects(run(["A"], assert.fail, options), bad);
  }
  project.resolveFunction = async () => { throw new Error("symbol missing"); };
  const first = await runBatch(project, ["A", "B"], { campaign: "new", maxFunctions: 1 });
  assert.equal(first.functions, 1);
  assert.match(first.results[0].error, /symbol missing/);
  assert.equal(first.campaign.remaining, 1);
  const last = await runBatch(project, undefined, first.campaign.resume);
  assert.equal(last.campaign.completed, 2);
  assert.equal(last.results[0].symbol, "B");
  assert.equal((await runBatch(project, ["A"])).campaign, undefined);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMashup, mashup } from "../src/analysis/mashup.js";

const input = { ports: [{ a: true }] };
const pad = { game: "n", offset: 32 };
const health = { game: "g", offset: 33 };
const back = { game: "n", offset: 34 };
const gbPad = { game: "g", offset: 32 };
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "rd-mashup-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Two original pad readers. NES samples A into $20. GB stores A at $C020.
  const nes = Buffer.alloc(16 + 32768 + 8192);
  nes.set([78, 69, 83, 26, 2, 1]);
  nes.set([
    0xa9, 0, 0x85, 34, 0xa9, 1, 0x8d, 0x16, 0x40, 0xa9, 0,
    0x8d, 0x16, 0x40, 0xad, 0x16, 0x40, 0x29, 1, 0x85, 32,
    0x4c, 4, 0x80,
  ], 16);
  nes.writeUInt16LE(0x8000, 16 + 0x7ffc);
  const gb = Buffer.alloc(32768);
  gb.set([0xc3, 0x50, 1], 0x100);
  gb.set([
    0xf3, 0xaf, 0xea, 33, 0xc0, 0x3e, 0x10, 0xe0, 0, 0xf0,
    0, 0x2f, 0xe6, 1, 0xea, 32, 0xc0, 0xc3, 0x55, 1,
  ], 0x150);
  const games = [
    { id: "n", platform: "nes", path: join(dir, "a.nes") },
    { id: "g", platform: "gb", path: join(dir, "b.gb") },
  ];
  await writeFile(games[0].path, nes);
  await writeFile(games[1].path, gb);
  const plan = {
    games, steps: [{ frames: 1, input }],
    rules: [
      { from: pad, on: "equals", value: 1, to: health, set: 100, switchTo: "g" },
      { from: health, to: back },
      { from: gbPad, on: "rise", to: health, add: -12 },
      { from: gbPad, on: "fall", to: health, add: 250, switchTo: "n" },
    ],
    watch: [pad, gbPad, health, back],
  };
  return { plan, dir, nes, gb };
}

test("cross-console transfer, switching, release and deterministic branch replay", async t => {
  const { plan, dir, nes, gb } = await fixture(t);
  const steps = [{ frames: 1, input }, { frames: 1 }];
  plan.branches = [{ id: "a", steps }, { id: "idle", steps: [{ frames: 2 }] }, { id: "b", steps }];
  const outputDir = join(dir, "new");
  const a = await mashup({ plan, outputDir });
  assert.deepEqual(a.samples, [{ frame: 1, active: "g", values: [1, 0, 100, 0] }]);
  const [first, idle, last] = a.branches;
  assert.deepEqual(first.samples, [
    { frame: 2, active: "g", values: [0, 1, 88, 0] },
    { frame: 3, active: "n", values: [0, 0, 255, 0] },
  ]);
  assert.deepEqual(first.events.map(e => e.rule), [2, 3]);
  assert.deepEqual(last, { ...first, id: "b" });
  assert.deepEqual(idle.events, []);
  assert.deepEqual(idle.samples[1].values, [0, 0, 100, 0]);
  assert.deepEqual(JSON.parse(await readFile(a.reportPath)), { plan, ...a });
  assert.deepEqual(await readFile(plan.games[0].path), nes);
  assert.deepEqual(await readFile(plan.games[1].path), gb);
});

test("interactive switching freezes inactive machines and releases both hosts", async t => {
  const { plan } = await fixture(t);
  const session = await createMashup({ ...plan, pauseInactive: true, steps: undefined });
  const first = session.getHost();
  try {
    assert.equal(session.step(input).active, "g");
    assert.notEqual(first, session.getHost());
    assert.deepEqual(session.step(input).values, [1, 1, 88, 0]);
    assert.ok(session.getHost().state.audioRing.length);
    assert.equal(session.step().active, "n");
    assert.equal(first, session.getHost());
  } finally {
    session.dispose();
  }
  assert.throws(() => session.step(), /disposed/);
});

test("invalid plans fail before execution and worker errors release the slot", async t => {
  const { plan } = await fixture(t);
  const run = changes => mashup({ plan: { ...plan, ...changes } });
  await assert.rejects(run({ active: "unknown" }), /Unknown game/);
  await assert.rejects(run({ games: [plan.games[0], plan.games[0]] }), /Duplicate/);
  await assert.rejects(run({ steps: undefined }), /requires steps/);
  await assert.rejects(run({ branches: [{ id: "long", steps: [{ frames: 1800 }] }] }), /total frames/);
  await assert.rejects(run({ rules: [{ from: pad, to: health, add: 1, set: 0 }] }), /Choose/);
  await assert.rejects(run({ rules: [{ from: pad, to: { ...pad, offset: 2048 } }] }), /outside/);
  const a = await run({ rules: [{ from: pad, to: health, on: "always" }], steps: [{ frames: 260, input }] });
  assert.equal(a.events.length, 256);
  assert.equal(a.omittedEvents, 4);
  assert.deepEqual(a.samples[259].values, [1, 0, 1, 0]);
});

test("two instances of one core isolate RAM and apply simultaneous rules in order", async t => {
  const { plan } = await fixture(t);
  plan.games[1] = { ...plan.games[0], id: "g" };
  plan.rules = [
    { from: pad, to: health, on: "rise", set: 200 },
    { from: pad, to: health, on: "rise", add: 30 },
    { from: health, to: back },
    { from: pad, to: back, on: "fall", add: -50 },
  ];
  plan.steps = [{ frames: 1, input }, { frames: 2 }];
  const result = await mashup({ plan });
  assert.deepEqual(result.samples.map(s => s.values), [
    [1, 0, 230, 0], [0, 0, 230, 0], [0, 0, 230, 0],
  ]);
  assert.deepEqual(result.events.map(e => e.written), [200, 230, 0]);
});

test("mashup tool and interactive adapter follow the same live NES to GB switch", async t => {
  const { buildToolRegistry, runTool } = await import("../src/http/tool-registry.js");
  const { interactiveHost, readPlan } = await import("../src/cli/mashup.js");
  const { plan, dir } = await fixture(t);
  const key = "mashup-public";
  const tools = buildToolRegistry(key);
  const reply = await runTool(tools.get("cheats"), { op: "mashup", plan }, key);
  assert.ok(reply.ok, JSON.stringify(reply));
  assert.equal(reply.result.active, "g");
  const file = join(dir, "demo.json");
  const relative = { ...plan, games: plan.games.map(g => ({...g,path:g.path.slice(dir.length+1)})) };
  await writeFile(file, JSON.stringify(relative));
  const parsed = await readPlan(file);
  assert.deepEqual(parsed, plan);
  const session = await createMashup(parsed);
  t.after(() => session.dispose());
  const adapter = await interactiveHost(session);
  assert.equal(adapter.status.platform, "nes");
  adapter.setInput(input);
  adapter.stepFrames(1);
  assert.equal(adapter.status.platform, "gb");
  assert.equal(adapter.getFramebuffer().width, 160);
  assert.equal(session.getHost().readMemory("system_ram", 33, 1)[0], 100);
  adapter.pause();
  assert.equal(adapter.stepFrames(1), 0);
  adapter.resume();
  adapter.stepFrames(1);
  adapter.setInput({ ports: [{}] });
  adapter.stepFrames(1);
  assert.equal(adapter.status.platform, "nes");
  assert.equal(adapter.getFramebuffer().width, 256);
  adapter.stepFrames(20);
  assert.ok(adapter.state.audioRing.length > 0 && adapter.state.audioRing.length <= 16);
  assert.equal(adapter.status.audioSampleRate, 48000);
});

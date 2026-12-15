// input({op:'policy'}): a reactive bot runs inside the host, so a stretch of
// play that a client used to drive with a step and a read per look is ONE
// request. On a fake host (the look cadence, the reaction history, holds,
// stops, shots, the sandbox and its seed) and on wasmcart's test cart (fields
// read through the cart's debug ABI, ports reaching the cart).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { WasmcartHost } from "../src/host/WasmcartHost.js";
import { registerInputTools } from "../src/mcp/tools/input.js";
import { _setHostForTest, clearHost } from "../src/mcp/state.js";
import { compilePolicy, runPolicy, parseShots } from "../src/mcp/tools/policy.js";

const TESTCART = path.join(path.dirname(fileURLToPath(import.meta.resolve("wasmcart"))), "testcart", "testcart.wasc");
const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function tools(sessionKey) {
  const got = {};
  const server = { tool(name, _d, s, h) { got[name] = { handler: h, schema: z.object(s) }; } };
  registerInputTools(server, z, sessionKey);
  return async (name, args) => {
    const t = got[name];
    const parsed = t.schema.safeParse(args);
    if (!parsed.success) throw new Error(`${name} schema: ${parsed.error.message}`);
    const r = await t.handler(parsed.data);
    if (r.isError) throw new Error(r.content?.[0]?.text || "tool error");
    return JSON.parse(r.content.find((c) => c.type === "text").text);
  };
}

/** A one-axis game: g.x moves one unit a frame toward the held direction; g.done is 1 once x reaches g.goal. */
function fakeGame({ x = 0, goal = 30 } = {}) {
  const h = {
    kind: "fake", status: { platform: "wasmcart", loaded: true, frameCount: 0 },
    x, goal, pad: {}, sets: [], steps: [], shots: 0,
    setInput(a) { h.sets.push(a); if (a.ports) h.pad = a.ports[0] ?? {}; },
    stepFrames(n) {
      h.steps.push(n);
      for (let i = 0; i < n; i++) { h.status.frameCount++; h.x += (h.pad.right ? 1 : 0) - (h.pad.left ? 1 : 0); }
      return n;
    },
    readDebugValue(name) {
      if (name === "g.x") return { value: h.x };
      if (name === "g.goal") return { value: h.goal };
      if (name === "g.done") return { value: h.x >= h.goal ? 1 : 0 };
      if (name === "g.frame") return { value: h.status.frameCount };
      return null;
    },
    screenshot() { h.shots++; return { pngBase64: PNG_1X1, width: 1, height: 1 }; },
  };
  return h;
}

const STEER = "(f) => ({ ports: [{ right: f['g.x'] < f['g.goal'], left: f['g.x'] > f['g.goal'] }, {}] })";

test("a closed loop in one call: the bot looks every 6 frames, steers by what it read, and stopWhen ends the run the frame the goal is met", async () => {
  const sk = "policy-fake";
  const h = fakeGame({ x: 0, goal: 31 });
  _setHostForTest(sk, h);
  try {
    const call = tools(sk);
    const r = await call("input", { op: "policy", script: STEER, fields: ["g.x", "g.goal"], maxFrames: 600, stopWhen: { field: "g.done", equals: 1 } });
    assert.equal(r.framesRun, 31, "stopped on the exact frame x reached the goal, inside the sixth look's hold");
    assert.equal(r.looks, 6);
    assert.deepEqual(r.stopped, { reason: "stopWhen", field: "g.done", value: 1 });
    assert.deepEqual(r.fields, { "g.x": 31, "g.goal": 31 });
    assert.deepEqual(h.pad, {}, "the pad is released at the end");
    assert.equal(r.released, true);
    // the control that must fail: the same run with the steering reversed never gets there and spends the budget
    const h2 = fakeGame({ x: 0, goal: 31 });
    _setHostForTest(sk, h2);
    const r2 = await call("input", { op: "policy", script: "(f) => ({ ports: [{ left: true }] })", fields: ["g.x"], maxFrames: 120, stopWhen: { field: "g.done", equals: 1 } });
    assert.deepEqual(r2.stopped, { reason: "maxFrames" });
    assert.equal(r2.framesRun, 120);
    assert.equal(r2.looks, 20);
    assert.equal(r2.fields["g.x"], -120);
  } finally { clearHost(sk); }
});

test("delay: the script gets the earlier looks as history, oldest first, and can act on what it saw `delay` looks ago", async () => {
  const h = fakeGame({ x: 0, goal: 1000 });
  h.pad = { right: true };
  const script = "(f, hist, t) => ({ log: { now: f['g.frame'], hist: hist.map((x) => x['g.frame']), look: t.look, frame: t.frame } })";
  const r = await runPolicy(h, { script, fields: ["g.frame"], every: 5, delay: 2, maxFrames: 20 });
  assert.deepEqual(r.logs.map((l) => l.log), [
    { now: 0, hist: [], look: 0, frame: 0 },
    { now: 5, hist: [0], look: 1, frame: 5 },
    { now: 10, hist: [0, 5], look: 2, frame: 10 },
    { now: 15, hist: [5, 10], look: 3, frame: 15 },
  ]);
  // a script that mutates what it was handed cannot change the history it gets next
  const h2 = fakeGame();
  const r2 = await runPolicy(h2, { script: "(f, hist) => { f['g.frame'] = -1; return { log: hist.map((x) => x['g.frame']) }; }", fields: ["g.frame"], every: 3, delay: 1, maxFrames: 9 });
  assert.deepEqual(r2.logs.map((l) => l.log), [[], [0], [3]]);
});

test("hold, keep holding, stop:true with a result, and the budget", async () => {
  const h = fakeGame({ x: 0, goal: 1000 });
  const script = `(() => {
    let n = 0;
    return (f) => {
      n++;
      if (n === 1) return { ports: [{ right: true }], hold: 10 };
      if (n === 2) return {};                       // keep holding right for the default 6
      if (n === 3) return { ports: [{ left: true }], hold: 2 };
      return { stop: 'done', result: { x: f['g.x'], n } };
    };
  })()`;
  const r = await runPolicy(h, { script, fields: ["g.x"], maxFrames: 1000 });
  assert.deepEqual(h.steps, [10, 6, 2]);
  assert.deepEqual(r.stopped, { reason: "script", value: "done" });
  assert.deepEqual(r.result, { x: 14, n: 4 });
  assert.equal(r.framesRun, 18);
  // the budget cuts the last hold short
  const h2 = fakeGame();
  const r2 = await runPolicy(h2, { script: "() => ({ ports: [{ right: true }], hold: 7 })", fields: [], maxFrames: 20 });
  assert.deepEqual(h2.steps, [7, 7, 6]);
  assert.equal(r2.framesRun, 20);
  // release:false leaves the last ports held
  const h3 = fakeGame();
  await runPolicy(h3, { script: "() => ({ ports: [{ right: true }] })", maxFrames: 6, release: false });
  assert.deepEqual(h3.pad, { right: true });
});

test("the sandbox: seeded rng, no I/O or clock or eval, a time limit a look, a synchronous answer", async () => {
  const draws = (seed) => compilePolicy("() => [rng(), Math.random(), rng()]", { seed }).decide({}, { look: 0, frame: 0 });
  assert.deepEqual(draws(7), draws(7), "the same seed draws the same numbers");
  assert.notDeepEqual(draws(7), draws(8), "another seed draws others");
  const globals = compilePolicy("() => [typeof require, typeof process, typeof Date, typeof fetch, typeof setTimeout, typeof globalThis.console, typeof WebAssembly, typeof __seed]").decide({}, { look: 0, frame: 0 });
  assert.deepEqual(globals, Array(8).fill("undefined"));
  assert.throws(() => compilePolicy("() => eval('1+1')").decide({}, { look: 0, frame: 0 }), /threw at look 0/);
  assert.throws(() => compilePolicy("() => new Function('return 1')()").decide({}, { look: 0, frame: 0 }), /threw at look 0/);
  assert.throws(() => compilePolicy("() => { for (;;) {} }", { timeoutMs: 50 }).decide({}, { look: 3, frame: 18 }), /look 3 \(frame 18\): it ran past timeoutMs \(50 ms\)/);
  assert.throws(() => compilePolicy("async () => ({})").decide({}, { look: 0, frame: 0 }), /returned a promise/);
  assert.throws(() => compilePolicy("42"), /must evaluate to a function/);
  assert.throws(() => compilePolicy("(f) => {"), /did not compile/);
  assert.throws(() => compilePolicy(""), /`script` is required/);
  // a whole run repeats exactly from its seed
  const runOnce = async (seed) => {
    const h = fakeGame({ goal: 1e9 });
    const r = await runPolicy(h, { script: "() => ({ ports: [{ right: rng() < 0.5 }] })", fields: ["g.x"], every: 1, maxFrames: 200, seed });
    return r.fields["g.x"];
  };
  assert.equal(await runOnce(3), await runOnce(3));
  assert.notEqual(await runOnce(3), await runOnce(4));
});

test("shots: at frames, every N, at the end and when the script asks; bad arguments name the shape", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "romdev-policy-shots-"));
  try {
    const h = fakeGame({ goal: 1e9 });
    const r = await runPolicy(h, {
      script: "(f, h, t) => ({ ports: [{ right: true }], hold: 7, shot: t.look === 1 })", fields: ["g.x"], maxFrames: 30,
      shots: { dir, at: [0, 10], every: 25, end: true, prefix: "run" },
    });
    assert.deepEqual(r.shots.map((s) => [s.frame, s.why]), [[0, "scheduled"], [7, "script"], [10, "scheduled"], [25, "scheduled"], [30, "end"]]);
    assert.ok(r.shots.every((s) => fs.existsSync(s.path)));
    assert.equal(h.steps.reduce((a, b) => a + b, 0), 30, "a shot splits a hold but adds no frames");
    await assert.rejects(runPolicy(fakeGame(), { script: "() => ({ shot: true })", maxFrames: 6 }), /needs `shots:\{dir\}`/);
    assert.throws(() => parseShots({ dir: "rel/dir" }), /absolute directory/);
    assert.throws(() => parseShots({ dir, at: [-1] }), /whole frame numbers/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("errors fail fast: an unknown field, a bad answer, a missing budget", async () => {
  await assert.rejects(runPolicy(fakeGame(), { script: STEER, fields: ["g.typo"], maxFrames: 6 }), /no debug field 'g.typo'/);
  await assert.rejects(runPolicy(fakeGame(), { script: "() => ({ ports: {} })", maxFrames: 6 }), /look 0: `ports` must be an array/);
  await assert.rejects(runPolicy(fakeGame(), { script: "() => ({ hold: 0 })", maxFrames: 6 }), /`hold` must be a whole number/);
  await assert.rejects(runPolicy(fakeGame(), { script: "() => 5", maxFrames: 6 }), /returned number/);
  await assert.rejects(runPolicy(fakeGame(), { script: STEER }), /`maxFrames` is required/);
  await assert.rejects(runPolicy(fakeGame(), { script: "(f) => { throw new Error('boom'); }", maxFrames: 6 }), /threw at look 0 \(frame 0\): boom/);
});

test("on wasmcart's test cart: the script reads cart fields through the debug ABI and its ports reach the cart", async () => {
  const sk = "policy-cart";
  const host = new WasmcartHost();
  await host.loadMedia({ platform: "wasmcart", path: TESTCART });
  _setHostForTest(sk, host);
  try {
    const call = tools(sk);
    const f0 = host.status.frameCount;
    // press south on every other look, and record what the cart said it held at each look
    const script = "(f, hist, t) => ({ ports: [{ south: t.look % 2 === 0 }], log: [f.frame, f['pad.buttons'][0]] })";
    const r = await call("input", { op: "policy", script, fields: ["frame", "pad.buttons"], every: 4, maxFrames: 40, stopWhen: { field: "frame", atLeast: f0 + 30 } });
    assert.equal(r.framesRun, 30);
    assert.equal(r.stopped.reason, "stopWhen");
    assert.equal(r.fields.frame, f0 + 30);
    assert.deepEqual(r.logs.map((l) => l.log[0]), [0, 4, 8, 12, 16, 20, 24, 28].map((d) => f0 + d), "a look every 4 frames, read from the cart");
    const held = r.logs.map((l) => l.log[1] !== 0);
    assert.deepEqual(held.slice(1), [true, false, true, false, true, false, true], "the cart saw the pad the script chose at the look before");
  } finally { clearHost(sk); host.destroy(); }
});

test("pointer: the script taps and drags at cart coordinates; a pointer-only answer keeps the pads; the control without a pointer taps nothing", async () => {
  // fake host: what setInput got
  const h = fakeGame({ goal: 1e9 });
  const script = `(() => { let n = 0; return () => { n++;
    if (n === 1) return { ports: [{ right: true }] };
    if (n === 2) return { pointer: { x: 40.4, y: 20, left: true, id: 2 } };
    return { pointer: { x: 60, y: 20, left: true, id: 2 } };
  }; })()`;
  const r = await runPolicy(h, { script, fields: ["g.x"], every: 2, maxFrames: 8 });
  const ptrSets = h.sets.filter((s) => s.pointer);
  assert.deepEqual(ptrSets[0].pointer, { id: 2, x: 40, y: 20, left: true, right: false, active: true });
  assert.ok(ptrSets.slice(0, 3).every((s) => s.ports?.[0]?.right === true), "the pads held with the pointer answers");
  assert.equal(r.fields["g.x"], 8, "right stayed held through the pointer-only looks");
  assert.deepEqual(r.pointer, { id: 2, x: 60, y: 20, left: true, right: false, active: true });
  assert.equal(r.pointerSets, 3);
  assert.equal(h.sets.at(-1).pointer.left, false, "the release lifts a pointer left down");
  await assert.rejects(runPolicy(fakeGame(), { script: "() => ({ pointer: { x: 1 } })", maxFrames: 4 }), /`pointer` must be \{x, y/);
  await assert.rejects(runPolicy(fakeGame(), { script: "() => ({ pointer: { x: 1, y: 1, id: 12 } })", maxFrames: 4 }), /`id` must be 0-9/);

  // the test cart reports its pointer slots (ptr.x, ptr.buttons): a press, a drag and a lift reach it; the control, the
  // same run answering pads only, must see no button
  const sk = "policy-pointer-cart";
  const host = new WasmcartHost();
  await host.loadMedia({ platform: "wasmcart", path: TESTCART });
  _setHostForTest(sk, host);
  try {
    const call = tools(sk);
    const look = "log: [f['ptr.x'][1], f['ptr.y'][1], f['ptr.buttons'][1]]";
    const tap = `(f, h, t) => t.look === 0 ? { pointer: { id: 1, x: 50, y: 40, left: true }, ${look} } : t.look === 1 ? { pointer: { id: 1, x: 70, y: 44, left: true }, ${look} } : t.look === 2 ? { pointer: { id: 1, x: 70, y: 44, left: false }, ${look} } : { ${look} }`;
    const r1 = await call("input", { op: "policy", script: tap, fields: ["ptr.x", "ptr.y", "ptr.buttons"], every: 3, maxFrames: 12 });
    assert.deepEqual(r1.logs.map((l) => l.log).slice(1), [[50, 40, 1], [70, 44, 1], [70, 44, 0]], "pressed at (50,40), dragged to (70,44), lifted: what the cart saw at each next look");
    const ctl = await call("input", { op: "policy", script: `(f) => ({ ports: [{}], ${look} })`, fields: ["ptr.x", "ptr.y", "ptr.buttons"], every: 3, maxFrames: 12 });
    assert.ok(ctl.logs.every((l) => l.log[2] === 0), "control: no pointer answer, no button down");
  } finally { clearHost(sk); host.destroy(); }
});

import test from "node:test";
import assert from "node:assert/strict";
import { ps2ReplaySupport } from "../src/analysis/wide/ps2.js";

const probe = {
  pkg: "romdev-plugin-ps2",
  coreName: "playprobe",
  version: "0.4.1",
};
function valid() {
  const b = Buffer.alloc(88);
  b.write("7f454c46010101", 0, "hex");
  for (const [offset, value] of [
    [16, 0x80002],
    [24, 0x100000],
    [28, 52],
    [42, 0x10020],
    [52, 1],
    [56, 84],
    [60, 0x100000],
    [68, 4],
    [72, 4],
  ])
    b.writeUInt32LE(value, offset);
  return b;
}
test("Play! preflight explains rejected disc executables before replay and accepts probe layout", () => {
  const b = valid();
  assert.equal(ps2ReplaySupport(b, probe).eligible, true);
  for (const [offset, value] of [
    [16, 1],
    [24, 0x100008],
    [28, 0xffffffff],
    [42, 0x20020],
    [52, 2],
    [56, 86],
    [60, 0x110000],
    [68, 3],
    [72, 0x100001],
  ]) {
    const copy = Buffer.from(b);
    copy.writeUInt32LE(value, offset);
    const r = ps2ReplaySupport(copy, probe);
    assert.equal(r.eligible, false);
    assert.match(r.nextStep, /compare/);
  }
  assert.equal(ps2ReplaySupport(Buffer.alloc(2097153), probe).eligible, false);
});
test("unknown PS2 backend never inherits probe-specific restrictions", () => {
  for (const changed of [
    { version: "1.0.0" },
    { coreName: "other" },
    { pkg: "other" },
  ])
    assert.equal(
      ps2ReplaySupport(Buffer.alloc(0), { ...probe, ...changed }).eligible,
      null,
    );
});

import { lrps2Plan } from "../src/analysis/wide/lrps2.js";
test("native CLI restricts inputs, guarded EE words and replay budgets", () => {
  const base = {
    path: "/tmp/game.iso",
    outputDir: "/tmp/experiment",
    state: "/tmp/state",
  };
  const edit = { address: 0x1fffffc, before: 0x3f800000, after: 0x3f400000 };
  assert.deepEqual(lrps2Plan({ ...base, edits: [edit] }).frames, [120]);
  for (const bad of [
    { path: "game.iso" },
    { core: "/tmp/code.so" },
    { frames: 3601 },
    { state: undefined, edits: [edit] },
    { edits: [edit, edit] },
    { edits: [{ ...edit, address: 5 }] },
    { watch: [0] },
    { saveState: true, watch: [0x2000000] },
  ])
    assert.throws(() => lrps2Plan({ ...base, ...bad }));
});

test("LRPS2 HUD markers may change between checkpoints but must refer to captured frames", () => {
  const request = {
    path: "/tmp/game.iso",
    outputDir: "/tmp/out",
    frames: 30,
    checkpoints: [15, 30],
    probes: [{ frame: 15, hud: [{ x: 45, y: 30, width: 12, height: 16 }] }],
  };
  assert.equal(lrps2Plan(request).probes.length, 1);
  assert.throws(
    () => lrps2Plan({ ...request, probes: [{ frame: 25 }] }),
    /checkpoint/,
  );
  assert.throws(
    () => lrps2Plan({ ...request, probes: [{ frame: 15 }, { frame: 15 }] }),
    /checkpoint/,
  );
});

import { compare } from "../src/analysis/mod/performance.js";
test("physics compares values at equal ticks and detects cadence, drift and frozen gameplay", () => {
  const trace = (period) => ({
    hz: 60,
    inputHash: "a".repeat(64),
    samples: Array.from({ length: 61 }, (_, i) => ({
      image: String(Math.floor(i / period)),
      values: { x: i },
    })),
  });
  const plan = {
    action: "compare",
    before: trace(2),
    after: trace(1),
    targets: [30, 60],
    tolerance: { x: 0.1 },
  };
  assert.equal(compare(plan).passed, true);
  assert.equal(compare({ ...plan, after: trace(2) }).passed, false);
  plan.after.samples[20].values.x = 22;
  assert.equal(compare(plan).fields[0].firstFailure.frame, 21);
  for (const t of [plan.before, plan.after])
    for (const s of t.samples) s.values.x = 0;
  assert.equal(compare(plan).passed, false);
  assert.throws(
    () => compare({ ...plan, tolerance: { velocity: 1 } }),
    /Missing/,
  );
  plan.after.inputHash = "b".repeat(64);
  assert.throws(() => compare(plan), /timeline/);
});
test("LRPS2 trace accepts only bounded named EE fields", () => {
  const plan = {
    path: "/tmp/disc.iso",
    outputDir: "/tmp/check",
    trace: { hz: 60, fields: [{ name: "speed", type: "f32", address: 8 }] },
  };
  assert.deepEqual(lrps2Plan(plan).trace, plan.trace);
  plan.trace.fields.push(plan.trace.fields[0]);
  assert.throws(() => lrps2Plan(plan));
  plan.trace.fields.pop();
  plan.trace.fields[0].address = 0x2000000;
  assert.throws(() => lrps2Plan(plan));
});

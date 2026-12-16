import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHostRunnerPool } from "../src/mcp/host-runners.js";
import { keyboardPlan } from "../src/cli/cart-replay.js";
import { record, rollback, shrink } from "../src/cli/cart-session.js";
import { stateAt, divergence, branch, jobLimit } from "../src/cli/replay.js";

const cart = fileURLToPath(new URL("./testcart/testcart.wasc", import.meta.resolve("wasmcart")));
const plan = {
  cart,
  allowUnseeded: true,
  steps: [{ frames: 2 }, { frames: 3, input: { ports: [{ south: true }] } }],
  trace: { fields: ["pad.buttons"], region: { x: 0, y: 0, w: 4, h: 4 } },
};

test("replay prefixes, frame scrubbing and resource limits", () => {
  const a = [
    { frame: 0, fields: { n: 1 } },
    { frame: 1, fields: {} },
  ];
  const b = [a[0], { frame: 1, fields: { n: 2 } }];
  assert.deepEqual(stateAt(a, 1).fields, { n: 1 });
  assert.deepEqual(divergence(a, b), { frame: 1, field: "n", expected: 1, actual: 2 });
  assert.equal(divergence(a, b, 0), null);
  assert.equal(divergence(a, b.slice(0, 1)).field, "$frame");
  assert.equal(branch(plan, 4).steps[1].frames, 2);
  assert.throws(() => branch(plan, 6));
  assert.equal(jobLimit(5, 5 * 2 ** 30, 4), 2);
  assert.throws(() => jobLimit(1, 2 ** 30));
});

function fixture(t) {
  const pool = createHostRunnerPool();
  const dir = mkdtempSync(join(tmpdir(), "cart-replay-"));
  t.after(async () => {
    await pool.shutdownAll();
    rmSync(dir, { recursive: true, force: true });
  });
  const connect = (key) => async (tool, args) => {
    const r = await pool.call(key, tool, args);
    if (r.isError) throw Error(r.content[0].text);
    if (tool === "host") return {};
    return JSON.parse(r.content[0].text);
  };
  return { dir, connect };
}

test("real wasmcart replay, branching, correction, failure bundles and minimization", async (t) => {
  const { dir, connect } = fixture(t);
  const first = await record(plan, join(dir, "first"), { connect });
  assert.ok(first.passed, JSON.stringify(first));
  assert.equal(first.trace.history.length, 6);
  const alt = await record(branch(plan, 2, [{ frames: 3 }]), join(dir, "alt"), {
    connect,
    reference: first,
    through: 2,
  });
  assert.ok(alt.passed, JSON.stringify(alt));
  assert.equal(divergence(first.trace.history, alt.trace.history).frame, 3);
  assert.ok((await rollback({ ...plan, clients: [{ frame: 2, steps: [{ frames: 3 }] }] }, dir, connect)).passed);
  const mismatch = await record(alt.plan, join(dir, "reload"), { connect, reference: first, keep: true });
  assert.equal(mismatch.passed, false);
  assert.equal(mismatch.session, undefined);
  assert.equal(mismatch.difference.frame, 3);
  assert.ok(existsSync(join(dir, "reload/reference.json")));
  const bad = {
    ...plan,
    trials: 2,
    trace: { ...plan.trace, assertions: [{ frame: 3, field: "pad.buttons", equals: 0 }] },
  };
  const r = await shrink(bad, join(dir, "shrink"), connect);
  assert.ok(r.passed);
  assert.ok(existsSync(join(dir, "shrink/original/failure.png")));
  assert.equal(JSON.parse(readFileSync(join(dir, "shrink/minimal/report.json"))).trace.failure.frame, 3);
});

test(
  "dual renderer cart: same seed, fields and frames across GL and WebGPU",
  { skip: !process.env.ROMDEV_DUAL_CART },
  async (t) => {
    const { dir, connect } = fixture(t);
    const input = {
      cart: process.env.ROMDEV_DUAL_CART,
      steps: [{ frames: 5, input: { ports: [{ right: true }] } }],
      trace: { fields: ["cw.tick"] },
      profile: true,
      allowUnseeded: true,
    };
    const gl = await record({ ...input, backend: "gl" }, join(dir, "gl"), { connect });
    assert.ok(gl.passed, JSON.stringify(gl).slice(0, 500));
    const gpu = await record({ ...input, backend: "webgpu" }, join(dir, "webgpu"), { connect, reference: gl });
    assert.ok(gpu.passed, JSON.stringify(gpu).slice(0, 750));
    assert.equal(gpu.trace.history.length, 6);
    console.log("Timing", gl.trace.timing, gpu.trace.timing);
    console.log("Seeded", gl.seeded, gpu.seeded, "final tick", stateAt(gpu.trace.history, 5).fields["cw.tick"]);
  },
);

test("keyboard plans use one-based held sets and preserve releases in saved plans", async (t) => {
  const { dir, connect } = fixture(t);
  const input = [{ frame: 2, keys: ["e"] }, { frame: 4, keys: [] }, { frame: 5, keys: ["e"] }];
  const spec = { cart, allowUnseeded: true, frames: 5, input, trace: {
    fields: ["key.held"],
    assertions: [0, 1, 1, 0, 1].map((equals, i) => ({ frame: i + 1, field: "key.held", equals })),
  } };
  writeFileSync(join(dir, "keys.json"), JSON.stringify(input));
  const expanded = keyboardPlan({ ...spec, input: "keys.json" }, join(dir, "plan.json"));
  assert.deepEqual(expanded, keyboardPlan(spec));
  assert.deepEqual(expanded.steps.map(s => s.frames), [1, 2, 1, 1]);
  assert.deepEqual(keyboardPlan({ frames: 2, input: [] }).steps, [{ frames: 2, keys: [] }]);
  assert.deepEqual(keyboardPlan({ frames: 1, input: [{frame:1,keys:["e"]}] }).steps, [{frames:1,keys:["e"]}]);
  assert.throws(() => keyboardPlan({ ...spec, steps: [] }), /Choose/);
  for (const invalid of [[input[1],input[0]], [input[0],input[0]], [{frame:0,keys:[]}], [{frame:6,keys:[]}],
    [{frame:1,buttons:["south"]}], [{frame:1,keys:["noSuchKey"]}]])
    assert.throws(() => keyboardPlan({ ...spec, input: invalid }));
  const first = await record(expanded, join(dir, "keys"), { connect });
  assert.ok(first.passed, JSON.stringify(first));
  assert.deepEqual(first.trace.history[0], {frame:0,fields:{}});
  assert.equal(first.trace.history.at(-1).frame, 5);
  const immediate = keyboardPlan({...spec, input:[{frame:1,keys:["e"]},{frame:2,keys:[]}],
    trace:{fields:["key.*"],assertions:[{frame:1,field:"key.held",equals:1},{frame:2,field:"key.held",equals:0}]}});
  const fromStart = await record(immediate, join(dir, "immediate"), {connect});
  assert.ok(fromStart.passed, JSON.stringify(fromStart));
  assert.equal(fromStart.trace.history[1].fields["key.held"], 1);
  const saved = JSON.parse(readFileSync(join(dir, "keys/plan.json")));
  assert.ok(!Object.hasOwn(saved, "input"));
  saved.trace.assertions[1].equals = 0;
  saved.trace.assertions[3].equals = 1;
  const mismatch = await record(saved, join(dir, "mismatch"), { connect });
  const { frame, field, expected, actual } = mismatch.trace.failure;
  assert.deepEqual({ frame, field, expected, actual }, { frame: 2, field: "key.held", expected: 0, actual: 1 });
  assert.equal(mismatch.trace.history.at(-1).frame, 2);
});

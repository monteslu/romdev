import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { lab } from "../src/analysis/lab.js";

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "romdev-lab-"));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const path = join(dir, "input.nes");
  const rom = Buffer.alloc(16 + 32768 + 8192);
  rom.set([78, 69, 83, 26, 2, 1]);
  // $20 = A * 2. Replacing ASL with NOP makes a press worth one.
  rom.set(
    [
      0xa9, 1, 0x8d, 0x16, 0x40, 0xa9, 0, 0x8d, 0x16, 0x40, 0xad, 0x16, 0x40,
      0x29, 1, 0x0a, 0x85, 32, 0x4c, 0, 0x80,
    ],
    16,
  );
  rom.writeUInt16LE(0x8000, 16 + 0x7ffc);
  await writeFile(path, rom);
  const args = { platform: "nes", path, outputDir: join(dir, "results") };
  const plan = {
    steps: [{ frames: 3, input: { ports: [{ a: true }] } }, { frames: 2 }],
    sweep: { offset: 31, before: 10, values: [74, 234] },
    expect: [
      { frame: 2, offset: 32, value: 1 },
      { frame: 4, offset: 32, value: 0 },
    ],
    export: true,
  };
  return { args, plan, rom };
}

test("lab discovers a RAM effect and replays an IPS winner, rejecting control regressions", async (t) => {
  const { args, plan, rom } = await fixture(t);
  plan.candidates = [
    { name: "bad", edits: [{ offset: 29, before: 41, after: 9 }] },
  ];
  plan.video = true;
  const session = "lab-ips";
  const response = await runTool(
    buildToolRegistry(session).get("cheats"),
    { op: "lab", ...args, plan },
    session,
  );
  assert.ok(response.ok, JSON.stringify(response));
  const r = response.result;
  assert.ok(r.video, r.videoError);
  assert.equal(r.video.before.frames, 5);
  assert.equal(r.video.after.frames, 5);
  assert.equal(r.video.firstFrame, 1);
  assert.equal(r.video.firstVisualFrame, null);
  assert.equal(r.verified, true, JSON.stringify(r));
  assert.equal(r.winner, "sweep-234");
  assert.ok(r.discovery.top.some((c) => c.offset === 32));
  assert.deepEqual(r.results[0].effects, [
    { offset: 32, frame: 1, before: 2, after: 1, frames: 3 },
  ]);
  assert.equal(
    r.results.find((c) => c.name === "bad").controlFailure.offset,
    32,
  );
  assert.equal(
    r.results.find((c) => c.name === "sweep-74").failures[0].actual,
    0,
  );
  assert.equal(
    (await readFile(r.patch.path)).toString("hex"),
    "504154434800001f0001ea454f46",
  );
  assert.deepEqual(await readFile(args.path), rom);
  assert.equal(JSON.parse(await readFile(r.reportPath)).winner, r.winner);
});

test("lab with passing but non-discriminating assertion does not publish a patch", async (t) => {
  const { args, plan } = await fixture(t);
  plan.watch = [32];
  plan.expect.shift();
  plan.sweep.values = [234];
  const r = await lab({ ...args, plan });
  assert.equal(r.verified, false);
  assert.equal(r.patch, undefined);
  await assert.rejects(readFile(join(args.outputDir, "winner.ips")), /ENOENT/);
});

test("lab checks originals and enforces bounds", async (t) => {
  const { args, plan } = await fixture(t);
  const check = (fields, err) =>
    assert.rejects(lab({ ...args, plan: { ...plan, ...fields } }), err);
  await check({ sweep: { ...plan.sweep, before: 11 } }, /mismatch/);
  await check({ steps: [{ frames: 601 }] }, /600/);
  await check({ expect: [] }, /requires expect/);
  await check({ control: [{ frames: 1 }] }, /equal duration/);
  await check({ watch: [7] }, /watched bytes/);
  await check({ sweep: { ...plan.sweep, values: [234, 234] } }, /Duplicate/);
});

test("lab infers an executed lookup and a changing RAM source, then exports the verified redirect", async (t) => {
  const { args, plan, rom } = await fixture(t);
  // Read pad bit into $20. LDA $9000,X loads zero into $21 with X=1.
  // A redirect to $001f,X should now make $21 track the live button.
  rom.set([0x85, 32, 0xa2, 1, 0xbd, 0, 0x90, 0x85, 33, 0x4c, 0, 0x80], 16 + 15);
  await writeFile(args.path, rom);
  const recipe = {
    steps: plan.steps,
    expect: [
      { frame: 1, offset: 33, value: 1 },
      { frame: 4, offset: 33, value: 0 },
    ],
    redirect: {},
    export: true,
  };
  const r = await lab({ ...args, plan: recipe });
  assert.equal(r.verified, true, JSON.stringify(r));
  assert.equal(r.redirect.sites[0].address, 0x8013);
  assert.ok(r.redirect.targets.includes(32));
  assert.equal(r.results[0].target, 31);
  assert.equal(
    (await readFile(r.patch.path)).toString("hex"),
    "504154434800002400021f00454f46",
  );
  await assert.rejects(
    lab({
      ...args,
      plan: { ...recipe, redirect: { address: 0x8013, targets: [2048] } },
    }),
    /outside supported/,
  );
  await assert.rejects(
    lab({ ...args, plan: { ...recipe, redirect: { address: 0x8001 } } }),
    /No supported lookup/,
  );
});

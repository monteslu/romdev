import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { widescreen } from "../src/analysis/wide/index.js";
import { timeline } from "../src/analysis/wide/replay.js";

const key = "test-wide-camera";
const tools = buildToolRegistry(key);
async function invoke(tool, args) {
  const out = await runTool(tools.get(tool), args, key);
  assert.ok(out.ok, JSON.stringify(out.error));
  return out.result;
}

test("agents can discover Hor+ and patch a camera without modifying the source", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "wide-api-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const game = join(dir, "lens.bin");
  const bytes = Buffer.alloc(32);
  bytes.writeFloatLE(4 / 3, 12);
  bytes.writeFloatLE(1, 16);
  await writeFile(game, bytes);
  const args = { platform: "dreamcast", op: "widescreen", path: game };
  const matches = await invoke("catalog", {
    op: "search",
    query: "widescreen 16:9 Dreamcast",
  });
  assert.equal(matches.matches[0].example.op, "widescreen");
  const { sourceHash, candidates } = await invoke("cheats", {
    ...args,
    plan: { action: "scan" },
  });
  assert.equal(candidates[0].offset, 12);
  const patched = await invoke("cheats", {
    ...args,
    plan: { action: "patch", sourceHash, targets: candidates },
    outputDir: join(dir, "new"),
  });
  assert.equal(patched.verified, false);
  assert.deepEqual(await readFile(game), bytes);
  const current = await readFile(patched.path);
  assert.equal(current.readFloatLE(12), Math.fround(16 / 9));
  assert.equal(current.readFloatLE(16), 1);
  await assert.rejects(
    widescreen({
      ...args,
      plan: {
        action: "patch",
        sourceHash: "0".repeat(64),
        targets: candidates,
      },
      outputDir: dir,
    }),
    /hash/i,
  );
  await assert.rejects(
    widescreen({ ...args, plan: { action: "scan", crop: true } }),
    /crop/,
  );
});

test("live N64 word-swapped RAM checks the hash, supports undo and detects stale writes", async () => {
  const bytes = Buffer.alloc(32);
  bytes.writeFloatLE(0.75, 8);
  const host = {
    status: { platform: "n64", loaded: true },
    regionSize: () => 32,
    readMemory: (_, start, n) => bytes.subarray(start, start + n),
    writeMemory: (_, at, b) => bytes.set(b, at),
  };
  const run = (plan) => widescreen({ platform: "n64", plan }, host);
  const { sourceHash, candidates } = await run({ action: "scan", live: true });
  const edit = { action: "apply", sourceHash, targets: candidates };
  await run(edit);
  assert.equal(bytes.readFloatLE(8), 0.5625);
  await run({ action: "undo" });
  assert.equal(bytes.readFloatLE(8), 0.75);
  bytes[0] = 1;
  await assert.rejects(run(edit), /hash/i);
  bytes[0] = 0;
  await run(edit);
  bytes.writeFloatLE(1.5, 8);
  await assert.rejects(run({ action: "undo" }), /Stale RAM/);
  assert.equal(bytes.readFloatLE(8), 1.5);
});

test("capture budgets reject duplicate and unreachable checks", () => {
  assert.throws(() => timeline({ frames: 20, checkpoints: [1, 1] }));
  assert.throws(() => timeline({ frames: 20, checkpoints: [21] }));
  assert.throws(() => timeline({ steps: [{ frames: 3000 }, { frames: 601 }] }));
  assert.deepEqual(
    timeline({ steps: [{ frames: 15 }, { frames: 1 }] }).frames,
    [16],
  );
});

test("public guide resolves, 16:9 presentation is explicit and the CLI and tool share plans", async () => {
  const doc = await invoke("platform", {
    op: "doc",
    platform: "romhacking",
    name: "widescreen",
  });
  assert.match(JSON.stringify(doc), /Hor\+/);
  const playtest = tools.get("playtest");
  assert.equal(playtest.shape.aspect.parse("16:9"), "16:9");
  assert.equal(playtest.shape.aspect.parse(undefined), "tv");
  const old = await runTool(
    tools.get("cheats"),
    { op: "make", platform: "ps2", address: 512, value: 1 },
    key,
  );
  assert.equal(old.ok, false);
});

test("offline comparison uses the actual capture paths and keeps the 4:3 center", async () => {
  const { comparisonPage } = await import("../src/analysis/wide/viewer.js");
  const before = [{ file: "/private/before-90.png", frame: 90 }];
  const variants = [
    {
      pairs: [
        {
          after: { file: "/private/wide-1-90.png" },
          check: { verified: true },
        },
      ],
    },
  ];
  const html = comparisonPage(before, variants, { strict: true });
  assert.match(html, /width:75%/);
  assert.match(html, /before-90.png/);
  assert.match(html, /wide-1-90.png/);
  assert.doesNotMatch(html, /private/);
  assert.equal(comparisonPage(before, [{ error: "no data" }], {}), null);
});

test("live zoom tracks non-round FOV, ranks reversals and retires restored guards", async () => {
  const bytes = Buffer.alloc(64);
  bytes.writeFloatLE(0.75, 0);
  bytes.writeFloatLE(90, 4);
  bytes.writeFloatLE(60, 8);
  const host = {
    status: { platform: "dreamcast", loaded: true },
    regionSize: () => bytes.length,
    readMemory: (_, i, n) => bytes.subarray(i, i + n),
    writeMemory: (_, i, b) => bytes.set(b, i),
  };
  const run = (plan) => widescreen({ platform: "dreamcast", plan }, host);
  const initial = await run({ action: "scan", live: true });
  bytes.writeFloatLE(83.25, 4);
  bytes.writeFloatLE(200, 8);
  const zoom = await run({
    action: "track",
    targets: initial.candidates,
    zoom: "in",
  });
  assert.equal(zoom.candidates[0].offset, 4);
  assert.equal(zoom.candidates[0].zoom, "in");
  assert.equal(zoom.rejected[0].offset, 8);
  bytes.writeFloatLE(90, 4);
  const reverse = await run({
    action: "track",
    targets: zoom.candidates,
    zoom: "out",
  });
  assert.equal(reverse.candidates[0].zoom, "out");
  await run({
    action: "apply",
    sourceHash: reverse.sourceHash,
    targets: [reverse.candidates[0]],
  });
  assert.equal((await run({ action: "status" })).state, "held");
  bytes.writeFloatLE(72, 4);
  assert.equal((await run({ action: "status" })).state, "changed");
  assert.equal(bytes.readFloatLE(4), 72);
  bytes.writeFloatLE(90, 4);
  assert.equal((await run({ action: "status" })).state, "restored");
  assert.equal((await run({ action: "status" })).state, "inactive");
});
test("failure guidance reports the earliest failed frame and deduplicates repeated problems", async () => {
  const { nextSteps } = await import("../src/analysis/wide/advice.js");
  const info = nextSteps(
    [60, 90, 120].map((frame) => ({
      after: { frame },
      check: {
        verified: frame === 60,
        reasons:
          frame === 60
            ? []
            : [
                "HUD mismatch 1",
                "Edge probe failed 0",
                "A vertically cropped view fits the landmarks better",
              ],
      },
    })),
    true,
  );
  assert.equal(info.firstFailure, 90);
  assert.equal(info.nextSteps.length, 3);
  assert.match(info.nextSteps.join(" "), /hudWidth.*culling.*vertical/);
});

test("PS1 GTE locations guide inspection without generating unsafe automatic edits", async () => {
  const b = Buffer.alloc(2064);
  b.write("PS-X EXE");
  b.writeUInt32LE(0x80010000, 24);
  b.writeUInt32LE(16, 28);
  [0x48c8d000, 0x48c9c000, 0x4a180001, 0x4a280030].forEach((v, i) =>
    b.writeUInt32LE(v, 2048 + 4 * i),
  );
  const { gteLeads } = await import("../src/analysis/wide/gte.js");
  const sites = gteLeads(b, {}).sites;
  assert.deepEqual(
    sites.map((t) => t.op),
    ["H", "OFX", "RTPS", "RTPT"],
  );
  assert.equal(sites[2].cpu, 0x80010008);
  assert.deepEqual(gteLeads(b, { start: 2052, length: 4 }, true).sites, [
    { op: "OFX", offset: 2052 },
  ]);
});

test("controller replays accept partial stick input and explicitly release both ports", async () => {
  const { replayInput } = await import("../src/analysis/wide/capture.js");
  const input = {
    ports: [{ b: true, axes: { lx: -0.4 } }, { axes: { rt: 1 } }],
  };
  const { steps } = timeline({ steps: [{ frames: 9, input }, { frames: 10 }] });
  assert.deepEqual(replayInput(steps[0].input), input);
  assert.deepEqual(replayInput(steps[1].input), {
    ports: [{ axes: {} }, { axes: {} }],
  });
  input.ports[0].axes.lx = 2;
  assert.throws(() => timeline({ steps: [{ frames: 1, input }] }));
});
test("an explicit longer input replay can cross a slow intro", () => {
  const steps = Array.from({ length: 400 }, () => ({ frames: 20 }));
  assert.throws(() => timeline({ steps }));
  assert.deepEqual(timeline({ steps, longReplay: true }).frames, [8000]);
  assert.throws(() => timeline({ longReplay: true, frames: 9001 }));
});

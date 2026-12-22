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

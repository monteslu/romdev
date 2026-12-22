import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { applyHud } from "../src/analysis/wide/n64-hud.js";
import { widescreen } from "../src/analysis/wide/index.js";
import { imageHash } from "../src/analysis/wide/capture.js";
import { writeFile, rm, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const hook = {
  startCall: 0x1000,
  endCall: 0x1010,
  codeAddress: 0x80001000,
  codeOffset: 0x1100,
  head: 0x80120004,
  scratch: 0x80120100,
  capacity: 768,
  pool: 0x80120104,
  orthoOffset: 320,
  ortho: 0x80120300,
};
const sha = (b) => createHash("sha256").update(b).digest("hex");
test("N64 HUD hook preserves both delay slots and records reversible edits", async () => {
  const original = Buffer.alloc(0x2000);
  original.writeUInt32BE(0x80371240);
  original.writeUInt32BE(0x0c001221, 0x1000);
  original.writeUInt32BE(0x0c001222, 0x1010);
  original.writeUInt32BE(0x00002025, 0x1014);
  const variant = Buffer.from(original),
    manifest = { sourceAspect: 4 / 3, platform: "n64", guards: [], edits: [] };
  await applyHud(original, variant, manifest, hook);
  assert.equal(variant.readUInt32BE(0x1000), 0x0c000400);
  assert.equal(variant.readUInt32BE(0x1010), 0x0c000405);
  assert.equal(variant.readUInt32BE(0x1014), 0x00002025);
  assert.equal(variant.readUInt32BE(0x110c), 0x08001221);
  assert.equal(sha(variant), manifest.variantHash);
  for (const e of manifest.edits) {
    assert.equal(variant[e.offset], e.after);
    variant[e.offset] = e.before;
  }
  assert.deepEqual(original, variant);
  await assert.rejects(
    applyHud(original, variant, manifest, { ...hook, endCall: 0x1020 }),
    /JAL/,
  );
  await assert.rejects(
    applyHud(original, variant, manifest, { ...hook, scratch: hook.head }),
    /layout/,
  );
});
test("wide file hashing is bounded and live RAM patches only replay on Dreamcast", async (t) => {
  const d = await mkdtemp(join(tmpdir(), "rd-hash-"));
  t.after(() => rm(d, { recursive: true, force: true }));
  const path = join(d, "test.chd");
  const b = Buffer.alloc(200000, 7);
  await writeFile(path, b);
  assert.equal(await imageHash(path, b.length), sha(b));
  await assert.rejects(imageHash(path, b.length - 1), /size/);
  const plan = {
    action: "trial",
    livePatch: {
      startFrame: 20,
      targets: [{ offset: 20, value: 320, kind: "xScale" }],
    },
    frames: 15,
  };
  await assert.rejects(
    widescreen({ platform: "ps2", outputDir: d, path, plan }),
    /Dreamcast/,
  );
  await assert.rejects(
    widescreen({ platform: "dreamcast", outputDir: d, path, plan }),
    /Capture after/,
  );
  await assert.rejects(
    widescreen({
      platform: "n64",
      outputDir: d,
      path,
      plan: { action: "trial", hudHook: hook },
    }),
    /sourceHash/,
  );
});

test("IPS exports require strict checks on a repeated control", async () => {
  const args = {
    platform: "n64",
    path: "unused.z64",
    plan: { action: "trial", exportIps: true },
  };
  await assert.rejects(widescreen(args), /repeatBaseline/);
  args.plan.repeatBaseline = true;
  await assert.rejects(widescreen(args), /strict/);
});
test("an SH-4 overlay cannot run against an unidentified disc", async () => {
  const plan = {
    action: "trial",
    livePatch: {
      startFrame: 2,
      targets: [{ offset: 256, kind: "xScale", value: 320 }],
      hud: { entry: 65536, scratch: 66560, installFrame: 1 },
    },
  };
  await assert.rejects(
    widescreen({ platform: "dreamcast", plan, path: "game.chd" }),
    /exact CHD sourceHash/,
  );
});

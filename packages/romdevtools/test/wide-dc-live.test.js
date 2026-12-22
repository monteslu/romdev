import test from "node:test";
import assert from "node:assert/strict";
import { dcLiveTrial } from "../src/analysis/wide/dc-live.js";

function fixture() {
  const bytes = Buffer.alloc(32);
  bytes.writeFloatLE(320, 4);
  bytes.writeFloatLE(4 / 3, 8);
  bytes.writeFloatLE(0.75, 12);
  const host = {
    status: { platform: "dreamcast" },
    regionSize: () => 0x1000000,
    readMemory: (_, i, n) => bytes.subarray(i, i + n),
    writeMemory: (_, i, b) => bytes.set(b, i),
  };
  const plan = {
    startFrame: 10,
    targets: [
      { kind: "xScale", offset: 4, value: 320 },
      { kind: "aspect", offset: 8, value: 4 / 3 },
      { kind: "inverseAspect", offset: 12, value: 0.75 },
    ],
  };
  return { bytes, host, plan };
}

test("Dreamcast RAM targets only change on activation or game reset", () => {
  const { bytes, host, plan } = fixture();
  const tick = dcLiveTrial(host, plan);
  assert.deepEqual(tick(9), { active: false, writes: 0 });
  assert.equal(bytes.readFloatLE(4), 320);
  assert.deepEqual(tick(10), { active: true, writes: 3 });
  assert.equal(bytes.readFloatLE(4), 240);
  assert.equal(bytes.readFloatLE(8), Math.fround(16 / 9));
  assert.equal(bytes.readFloatLE(12), 0.5625);
  assert.equal(tick(11).writes, 3);
  bytes.writeFloatLE(320, 4);
  assert.equal(tick(12).writes, 4);
  bytes.writeFloatLE(1, 8);
  assert.throws(() => tick(13), /guard failed/);
});

test("Dreamcast checks all guards before writing and rejects invalid targets", () => {
  const { bytes, host, plan } = fixture();
  bytes.writeFloatLE(0, 8);
  assert.throws(() => dcLiveTrial(host, plan)(10), /frame 10 offset 8/);
  assert.equal(bytes.readFloatLE(4), 320);
  for (const offset of [-1, 1, 0x1000000, 8]) {
    plan.targets[0].offset = offset;
    assert.throws(() => dcLiveTrial(host, plan));
  }
  host.status.platform = "ps2";
  assert.throws(() => dcLiveTrial(host, plan), /Dreamcast/);
});

test("Dreamcast HUD changes are exact, relocatable, guarded and active during camera trials", () => {
  const { host, plan } = fixture();
  const entry = 0x10000,
    scratch = 0x20000;
  const rom = Buffer.alloc(scratch + 88);
  host.readMemory = (_, i, n) => rom.subarray(i, i + n);
  host.writeMemory = (_, i, b) => rom.set(b, i);
  plan.hud = { entry, scratch, installFrame: 8 };
  const tick = dcLiveTrial(host, plan);
  assert.equal(tick(7).active, false);
  assert.throws(() => tick(8), /prologue/);
  assert.ok(rom.subarray(scratch).every((b) => !b));
  const expected = Buffer.from("862f224f847ff36378734223", "hex");
  expected.copy(rom, entry);
  rom[scratch] = 1;
  assert.throws(() => tick(8), /scratch/);
  assert.ok(rom.subarray(entry, entry + 12).equals(expected));
  rom[scratch] = 0;
  tick(8);
  assert.equal(rom.readUInt32LE(entry + 8), 0x0c000000 + scratch);
  assert.equal(rom.readUInt32LE(scratch + 76), 0x0c000000 + entry + 12);
  assert.ok(rom.subarray(scratch + 58, scratch + 70).equals(expected));
  assert.equal(rom.readFloatLE(scratch + 80), 0.75);
  assert.equal(rom.readFloatLE(scratch + 84), 80);
  rom.writeFloatLE(320, 4);
  rom.writeFloatLE(4 / 3, 8);
  rom.writeFloatLE(0.75, 12);
  assert.deepEqual(tick(10), { writes: 3, active: true, hudInstalled: true });
  rom[entry] ^= 1;
  assert.throws(() => tick(11), /HUD/);
  plan.hud.scratch = entry + 4;
  assert.throws(() => dcLiveTrial(host, plan), /Overlapping/);
  plan.hud.scratch = scratch;
  plan.targets[0].offset = scratch;
  assert.throws(() => dcLiveTrial(host, plan), /Overlapping/);
  plan.hud.installFrame = 11;
  assert.throws(() => dcLiveTrial(host, plan), /Install/);
});

test("the Dreamcast HUD replay API requires the pinned disc and rejects pre-activation shots", async () => {
  const { widescreen } = await import("../src/analysis/wide/index.js");
  const { plan: livePatch } = fixture();
  livePatch.hud = { installFrame: 5, entry: 0x10000, scratch: 0x20000 };
  const plan = { action: "trial", livePatch, frames: 12 };
  const run = () =>
    widescreen({
      platform: "dreamcast",
      path: "fixture.chd",
      outputDir: "unused",
      plan,
    });
  await assert.rejects(run(), /sourceHash/);
  plan.sourceHash = "a".repeat(64);
  plan.checkpoints = [8, 10];
  await assert.rejects(run(), /after livePatch starts/);
  plan.checkpoints = [11];
  plan.exportIps = true;
  await assert.rejects(run(), /IPS export/);
});

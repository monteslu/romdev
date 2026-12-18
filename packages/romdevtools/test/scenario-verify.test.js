import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyScenarios } from "../src/host/scenario-verify.js";
import { matchesMac } from "../src/install/mac-addons.mjs";

function host(bug) {
  return {
    status: { frameCount: 0 },
    state: { audioRing: [] },
    frame: 0,
    setInput({ ports }) {
      this.right = !!ports[0].right;
    },
    pcBitmapSupported() {
      return true;
    },
    logPCBitmap(lo, hi, n) {
      this.stepFrames(n);
      return { pcs: [lo, hi - 1], exact: true };
    },
    stepFrames(n) {
      for (let i = 0; i < n; i++) {
        this.frame++;
        this.status.frameCount++;
        this.state.audioRing.push(Int16Array.of(1, bug === "sound" && this.frame === 3 ? 2 : 3));
      }
    },
    screenshotRgba() {
      return {
        width: 1,
        height: 1,
        rgba: Uint8Array.of(this.frame, this.right, bug === "picture" && this.frame === 3 ? 2 : 1, 255),
      };
    },
    regionSize() {
      return 1;
    },
    wasmMemorySize() {
      return 1;
    },
    readMemory() {
      return Uint8Array.of(bug === "state" && this.frame === 3 ? 42 : this.frame);
    },
  };
}
const ctx = {
  layout: {
    fields: { time: { offset: 0, size: 1, ref: "system_ram+0" } },
    regions: { ram: { offset: 0, length: 1, ref: "system_ram" } },
  },
  openRef: () => host(),
  openCart: () => host(),
};
const args = {
  scenarios: [
    { name: "intro", frames: 5, end: { time: 5 } },
    { name: "race", input: "1:right:2", frames: 4, end: { time: 4 } },
  ],
};
test("fresh independent scenarios, hashes, coverage and terminal assertions", async (t) => {
  const outputDir = await mkdtemp(join(tmpdir(), "verify-"));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  const staticCoverage = { lo: 0, hi: 16, addresses: [0, 15] };
  const pass = await verifyScenarios(ctx, { ...args, outputDir, staticCoverage });
  assert.equal(pass.verdict, "PASS");
  assert.equal(pass.coverage.found, 2);
  const lines = (await readFile(pass.scenarios[1].path, "utf8")).trim().split("\n").map(JSON.parse);
  assert.equal(lines.length, 4);
  assert.equal(lines[0].expected.sound.length, 64);
  await assert.rejects(verifyScenarios(ctx, { ...args, outputDir }), /EEXIST/);
  const fail = await verifyScenarios(ctx, { ...args, staticCoverage: { ...staticCoverage, addresses: [0] } });
  assert.equal(fail.verified, false);
  assert.deepEqual(fail.coverage.firstMissing, [15]);
  const end = await verifyScenarios(ctx, { scenarios: [{ name: "finish", frames: 3, end: { time: 7 } }] });
  assert.equal(end.scenarios[0].failure.actual, 3);
});
for (const channel of ["picture", "state", "sound"])
  test("detect first wrong " + channel, async () => {
    const report = await verifyScenarios({ ...ctx, openCart: () => host(channel) }, args);
    assert.equal(report.verdict, "FAIL");
    assert.equal(report.scenarios[0].failure.channel, channel);
    assert.equal(report.scenarios[0].failure.frame, 3);
  });
test("Mac addon check rejects ELF and wrong architecture, accepts thin and universal binaries", () => {
  assert.ok(!matchesMac(Buffer.from("7f454c4602010100", "hex"), "arm64"));
  const arm = Buffer.from("cffaedfe0c000001", "hex");
  assert.ok(matchesMac(arm, "arm64"));
  assert.ok(!matchesMac(arm, "x64"));
  assert.ok(matchesMac(Buffer.from("cafebabe000000010100000c", "hex"), "arm64"));
});

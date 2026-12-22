import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { trial } from "../src/cheats/discover.js";
import { resolveCore } from "../src/cores/registry.js";
import { recordLabVideo } from "../src/analysis/lab-video.js";

// NROM. Poll vblank and set the universal backdrop to the test color.
function sample(color) {
  const bytes = Buffer.alloc(16 + 32768 + 8192);
  bytes.set([78, 69, 83, 26, 2, 1]);
  bytes.set(
    [
      0x78,
      0x2c,
      2,
      0x20,
      0x10,
      0xfb,
      0xa9,
      0x3f,
      0x8d,
      6,
      0x20,
      0xa9,
      0,
      0x8d,
      6,
      0x20,
      0xa9,
      color,
      0x8d,
      7,
      0x20,
      0xa9,
      0,
      0x8d,
      6,
      0x20,
      0x8d,
      6,
      0x20,
      0x4c,
      1,
      0x80,
    ],
    16,
  );
  bytes.writeUInt16LE(0x8000, 16 + 0x7ffc);
  return trial(
    {
      bytes,
      platform: "nes",
      core: resolveCore("nes"),
      watch: [],
      codes: [],
      warmup: [{ frames: 8, input: { ports: [{}] } }],
      steps: [{ frames: 12, input: { ports: [{}] } }],
      clipStart: 3,
    },
    15000,
  );
}

test("lab video records matching NES schedules with per-side evidence", { timeout: 60000 }, async (t) => {
  const outputDir = await mkdtemp(join(tmpdir(), "rd-lab-video-"));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  const before = await sample(0x12);
  const after = await sample(0x26);
  const args = { before, after, outputDir, startFrame: 3, firstFrame: 4 };
  await assert.rejects(recordLabVideo({ ...args, firstFrame: 2 }), /misses/);
  await assert.rejects(recordLabVideo({ ...args, after: { ...after, clip: [] } }), /synchronized/);
  // Fail the second encode after the first MP4 and sidecar already exist.
  const broken = { ...after, clip: after.clip.map((c) => ({ ...c, f: null })) };
  await assert.rejects(recordLabVideo({ ...args, after: broken }), /width/);
  assert.deepEqual(await readdir(outputDir), []);
  const result = await recordLabVideo(args);
  assert.equal(result.firstVisualFrame, 3);
  assert.equal(result.firstAudioFrame, null);
  assert.equal(result.endFrame, 12);
  assert.notEqual(result.before.sha256, result.after.sha256);
  for (const side of [result.before, result.after]) {
    const mp4 = await readFile(side.path);
    assert.equal(mp4.toString("ascii", 4, 8), "ftyp");
    assert.equal(side.sha256, createHash("sha256").update(mp4).digest("hex"));
    const meta = JSON.parse(await readFile(side.sidecar));
    assert.equal(meta.video.frames, 10);
    assert.equal(meta.frames.length, side.frames);
  }
});

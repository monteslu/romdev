import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lab } from "../src/analysis/lab.js";

test("GBA lab verifies a button multiplier against its neutral control", async t => {
  const dir = await mkdtemp(join(tmpdir(), "rd-arm-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "pad.gba");
  const rom = Buffer.alloc(65536);
  rom.writeUInt32LE(0xea00002e);
  rom[0xb2] = 0x96;
  // ARM. EWRAM[32] = (~KEYINPUT & 1) << 1. Replace LSL #1 with LSL #0.
  [
    0xe59f0018, 0xe59f1018, 0xe5d02000, 0xe1e02002,
    0xe2022001, 0xe1a02082, 0xe5c12000, 0xeafffff9,
    0x04000130, 0x02000020,
  ].forEach((word, i) => rom.writeUInt32LE(word, 0xc0 + i * 4));
  await writeFile(path, rom);
  const plan = {
    steps: [{ frames: 3, input: { ports: [{ a: true }] } }, { frames: 3 }],
    sweep: { offset: 0xd4, before: 0x82, values: [2] },
    watch: [32],
    expect: [{ frame: 2, offset: 32, value: 1 }, { frame: 5, offset: 32, value: 0 }],
    export: true,
  };
  const r = await lab({ platform: "gba", path, outputDir: join(dir, "result"), plan });
  assert.ok(r.verified, JSON.stringify(r));
});

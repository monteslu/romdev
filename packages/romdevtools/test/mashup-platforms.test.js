import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mashup } from "../src/analysis/mashup.js";

// Each cartridge sets work RAM offset $20 once, then mirrors it to $21.
// A successful relay must be visible to the destination CPU on its next tick.
function fixture(platform, initial) {
  if (platform === "snes") {
    const b = Buffer.alloc(131072);
    b.write("MASHUP TEST          ", 0x7fc0);
    b[0x7fd5] = 0x20;
    b[0x7fd7] = 7;
    b.writeUInt16LE(0xffff, 0x7fdc);
    b.writeUInt16LE(0x8000, 0x7ffc);
    b.set([0x78, 0xa9, initial, 0x85, 32, 0xa5, 32, 0x85, 33, 0x80, 0xfa]);
    return b;
  }
  if (platform === "gba") {
    const b = Buffer.alloc(65536);
    b.writeUInt32LE(0xea00002e);
    b[0xb2] = 0x96;
    [
      0xe59f0010, 0xe3a01000 + initial, 0xe5c01000, 0xe5d01000,
      0xe5c01001, 0xeafffffc, 0x02000020,
    ].forEach((word, i) => b.writeUInt32LE(word, 0xc0 + i * 4));
    return b;
  }
  if (platform === "genesis") {
    const b = Buffer.alloc(131072);
    b.write("SEGA MEGA DRIVE ", 0x100);
    b.writeUInt32BE(0xffff00);
    b.writeUInt32BE(0x200, 4);
    b.set([
      0x13, 0xfc, 0, initial, 0, 0xff, 0, 32,
      0x13, 0xf9, 0, 0xff, 0, 32, 0, 0xff, 0, 33, 0x60, 0xf4,
    ], 0x200);
    return b;
  }
  const b = Buffer.alloc(32768);
  if (platform === "gbc") {
    b[0x143] = 0x80;
    b.set([0xc3, 0x50, 1], 0x100);
    b.set([0xf3, 0x3e, initial, 0xea, 32, 0xc0, 0xfa, 32, 0xc0, 0xea, 33, 0xc0, 0x18, 0xf8], 0x150);
  } else {
    b.write("TMR SEGA", 0x7ff0);
    b[0x7fff] = platform === "gg" ? 0x6c : 0x4c;
    b.set([0xf3, 0x3e, initial, 0x32, 32, 0xc0, 0x3a, 32, 0xc0, 0x32, 33, 0xc0, 0x18, 0xf8]);
  }
  return b;
}

for (const [a, b] of [["snes", "gbc"], ["genesis", "sms"], ["gg", "genesis"], ["gbc", "gba"]]) {
  test(`mashup: ${a} transfers RAM to ${b} and restores both CPUs`, async t => {
    const dir = await mkdtemp(join(tmpdir(), "rd-relay-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const games = [a, b].map(platform => ({ id: platform, platform, path: join(dir, platform) }));
    await writeFile(games[0].path, fixture(a, 37));
    await writeFile(games[1].path, fixture(b, 11));
    const from = { game: a, offset: 33 };
    const to = { game: b, offset: 32 };
    const mirror = { game: b, offset: 33 };
    const plan = {
      games, steps: [{ frames: 1 }],
      branches: ["one", "two"].map(id => ({ id, steps: [{ frames: 2 }] })),
      watch: [from, to, mirror],
      rules: [
        { from, to, on: "always" },
        { from: mirror, on: "equals", value: 37, switchTo: b },
      ],
    };
    const result = await mashup({ plan });
    assert.deepEqual(result.samples[0].values, [37, 37, 11]);
    assert.equal(result.active, a);
    for (const branch of result.branches) {
      assert.deepEqual(branch.samples[0].values, [37, 37, 37]);
      assert.equal(branch.active, b);
      assert.deepEqual(branch.events.map(e => e.rule), [0, 1, 0]);
    }
  });
}

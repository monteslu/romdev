import { test } from "node:test";
import assert from "node:assert/strict";
import { mappedAddress, mappedOffset } from "../src/analysis/wide/mapping.js";
import {
  scanProjection,
  patchProjection,
} from "../src/analysis/wide/projection.js";

function elf(machine = 8) {
  const b = Buffer.alloc(512);
  b.write("7f454c46010101", 0, "hex");
  b.writeUInt16LE(2, 16);
  b.writeUInt16LE(machine, 18);
  b.writeUInt32LE(1, 20);
  b.writeUInt32LE(52, 28);
  b.writeUInt16LE(52, 40);
  b.writeUInt16LE(32, 42);
  b.writeUInt16LE(2, 44);
  for (let i = 0; i < 2; i++) {
    const p = 52 + 32 * i;
    b.writeUInt32LE(1, p);
    b.writeUInt32LE(128 + i * 128, p + 4);
    b.writeUInt32LE(0x100000 + i * 1024, p + 8);
    b.writeUInt32LE(64, p + 16);
    b.writeUInt32LE(128, p + 20);
  }
  b.writeInt32LE(3072, 260);
  return b;
}
test("ELF32 and PS-X EXE translations use CPU addresses and stay in file-backed spans", () => {
  for (const platform of ["psp", "ps2", "dreamcast"]) {
    const b = elf(platform === "dreamcast" ? 42 : 8);
    assert.equal(mappedAddress(b, platform, 260), 0x100404);
    assert.equal(mappedOffset(b, platform, 0x100404), 260);
    assert.equal(mappedAddress(b, platform, 316), 0x10043c);
    assert.equal(mappedAddress(b, platform, 317), null);
    assert.equal(mappedOffset(b, platform, 0x100440), null);
    assert.equal(mappedOffset(b, platform, 0x100000, 0), null);
    assert.equal(mappedAddress(b, platform, 0x100000), null);
    assert.equal(mappedAddress(b, platform, 12), null);
  }
  const psx = Buffer.alloc(4096);
  psx.write("PS-X EXE");
  psx.writeUInt32LE(0x80010000, 24);
  psx.writeUInt32LE(128, 28);
  assert.equal(mappedAddress(psx, "ps1", 2052), 0x80010004);
  assert.equal(mappedOffset(psx, "ps1", 0x80010004), 2052);
  assert.equal(mappedAddress(psx, "ps1", 2176), null);
  assert.equal(mappedAddress(psx, "ps2", 2052), null);
});

test("PNACH binds loaded PS2 ELF addresses, rejects mixed origins, invalid mappings and BSS", () => {
  const b = elf();
  const found = scanProjection(b, { platform: "ps2" });
  const options = { ...found, targets: found.candidates, eeElf: true };
  const { pnach, manifest } = patchProjection(b, options);
  assert.match(pnach, /patch=1,EE,00100404,word,00000900/);
  assert.equal(manifest.targets[0].eeAddress, 0x100404);
  assert.throws(() => patchProjection(b, { ...options, eeBase: 0 }), /PNACH/);
  assert.throws(
    () => patchProjection(b, { ...options, eeElf: false, eeBase: 0 }),
    /PNACH/,
  );
  for (const mutate of [
    (a) => a.writeUInt16LE(42, 18),
    (a) => a.writeUInt16LE(3, 16),
    (a) => a.writeUInt16LE(0xffff, 44),
    (a) => a.writeUInt32LE(0x100400, 60),
    (a) => a.writeUInt32LE(0x100390, 60),
    (a) => a.writeUInt32LE(256, 56),
    (a) => a.writeUInt32LE(0xfffffff0, 92),
    (a) => a.writeUInt32LE(4, 100),
  ]) {
    const raw = Buffer.from(b);
    mutate(raw);
    assert.equal(mappedAddress(raw, "ps2", 260), null);
    assert.throws(
      () =>
        patchProjection(raw, {
          ...options,
          sourceHash: scanProjection(raw, { platform: "ps2" }).sourceHash,
        }),
      /EE RAM/,
    );
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { decompileFunction } from "../src/analysis/decompile.js";

// Store or return 42 with one tiny routine for each shipped SLEIGH table.
// An old uncompressed table mixed with a new decoder must fail here.
const fixtures = {
  nes: "a92a8d002060",
  lynx: "a92a8d002060",
  pce: "a92a8d002060",
  snes: "a92a008d002060", // native 16-bit A, data bank unknown
  gb: "3e2aea00c0c9",
  sms: "3e2a3200c0c9",
  gba: "2a00a0e31eff2fe1",
  genesis: "702a4e75",
  ps1: "2a0002240800e00300000000",
  n64: "2402002a03e0000800000000",
  dreamcast: "2ae00b000900",
};

for (const [platform, hex] of Object.entries(fixtures)) {
  test("Ghidra reads the packaged SLEIGH table for " + platform, async () => {
    const romBytes = Buffer.alloc(256);
    romBytes.write(hex, 16, "hex");
    const result = await decompileFunction({ platform, romBytes, fileOffset: 16, baseAddress: 0x1000 });
    assert.match(result.code, /fn_target\(/);
    assert.deepEqual(result.warnings, []);
    if (platform === "snes") {
      // Ghidra prints the two immediate bytes as bus references on this CPU.
      assert.match(result.code, /0x2000/);
      assert.match(result.code, /0x2001/);
    } else {
      assert.match(result.code, /0x2a\b/i);
    }
  });
}

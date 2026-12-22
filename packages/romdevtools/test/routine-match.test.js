import { test } from "node:test";
import assert from "node:assert/strict";
import { matchRoutine } from "../src/analysis/routine-match.js";
import { installed } from "../src/plugins/install.js";
import { sharedPackage } from "../src/plugins/catalog.js";

const source = "int f(int x){return x+42;}";
const fixtures = [
  ["gba", "arm", "2a0080e21eff2fe1"],
  ["gba", "thumb", "2a307047"],
  ["genesis", "m68k", "702ad0af00044e75"],
  // SH objects include a final alignment NOP, outside the function symbol.
  ["dreamcast", "sh4", "43600b002a700900"],
  ["saturn", "sh2", "6043000b702a0009"],
];

for (const [platform, mode, hex] of fixtures) {
  test("compare an exact file slice and reject unlinked addresses for " + mode, async t => {
    if (mode.startsWith("sh") && !installed(sharedPackage("romdev-toolchain-sh-gcc")) &&
        !sharedPackage("romdev-toolchain-sh-gcc").archive) return t.skip("optional SuperH compiler unavailable");
    const args = { platform, mode, source, offset: 2, length: hex.length / 2, bytes: Buffer.from("abcd" + hex + "12", "hex") };
    const result = await matchRoutine(args);
    assert.equal(result.exact, true, JSON.stringify(result));
    assert.equal(result.matchingBytes, args.length);
    assert.equal(result.firstDifference, null);
    const pending = { ...args, source: "extern int g; int f(void){return g;}" };
    const draft = await matchRoutine(pending);
    assert.ok(draft.relocations > 0, JSON.stringify(draft));
    const bytes = Buffer.from(draft.previewHex, "hex");
    const same = await matchRoutine({ ...pending, bytes, offset: 0, length: bytes.length });
    assert.equal(same.firstDifference, null);
    assert.equal(same.exact, false);
    assert.match(same.reason, /relocation/);
  });
}

const args = { platform: "gba", source, offset: 1, length: 8, bytes: Buffer.from("002a0080e21eff2fe100", "hex") };
test("first differing byte includes absolute file offset and detects unequal lengths", async () => {
  const changed = await matchRoutine({ ...args, source: source.replace("42", "43") });
  assert.equal(changed.exact, false);
  assert.deepEqual(changed.firstDifference, { index: 0, offset: 1, expected: 42, actual: 43 });
  const longer = await matchRoutine({ ...args, length: 9 });
  assert.equal(longer.exact, false);
  assert.deepEqual(longer.firstDifference, { index: 8, offset: 9, expected: 0, actual: null });
  const shorter = await matchRoutine({ ...args, length: 7 });
  assert.deepEqual(shorter.firstDifference, { index: 7, offset: 8, expected: null, actual: 225 });
});

test("compilation failures and multiple definitions cannot count as matches", async () => {
  const bad = await matchRoutine({ ...args, source: "int f(void) { return ;" });
  assert.equal(bad.stage, "compile");
  assert.equal(bad.exact, false);
  const multiple = await matchRoutine({ ...args, source: source + "int g(int y){return y;}" });
  assert.equal(multiple.exact, false);
  assert.equal(multiple.stage, "object");
});

test("reject invalid ranges, sources, modes and compiler options before compilation", async () => {
  for (const invalid of [{ offset: -1 }, { offset: 0.5 }, { length: 0 }, { length: 10 },
    { bytes: Buffer.alloc(70000), length: 65537 }, { optimization: "-I/tmp" },
    { mode: "thumb2" }, { platform: "nes" }, { source: " " }, { source: "é".repeat(32769) }]) {
    await assert.rejects(matchRoutine({ ...args, ...invalid }));
  }
});

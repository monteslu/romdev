import test from "node:test";
import assert from "node:assert/strict";
import { checkPspInput, pspScanNote } from "../src/analysis/wide/psp.js";
import { scanProjection } from "../src/analysis/wide/projection.js";

test("PSP wrappers and container bytes cannot be mistaken for projection data", () => {
  for (const magic of ["~PSP", "~SCE", "\0PBP", "CISO", "ZISO"]) {
    const bytes = Buffer.from(magic);
    assert.throws(() => checkPspInput(bytes), /plain ELF/);
    assert.equal(bytes.toString(), magic);
  }
  assert.doesNotThrow(() => checkPspInput(Buffer.from("\x7fELF")));
  assert.doesNotThrow(() => checkPspInput(Buffer.from("raw ~PSP")));
});

test("PSP scan distinguishes a deliberate native skip from a narrow-camera search", () => {
  const bytes = Buffer.alloc(8);
  bytes.writeFloatLE(4 / 3);
  const native = scanProjection(bytes, { platform: "psp" });
  assert.deepEqual(native.candidates, []);
  assert.match(pspScanNote(native), /skipped.*272.*sourceAspect/);
  const narrow = scanProjection(bytes, { platform: "psp", sourceAspect: 4 / 3 });
  assert.equal(narrow.candidates[0].kind, "aspect");
  assert.match(pspScanNote(narrow), /narrow.*272.*both sides/);
});

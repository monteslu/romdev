import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";
import { n64ChecksumUpdate } from "../src/decomp/host-ports.js";
import { repairChecksum } from "../src/analysis/wide/checksum.js";

function fixture() {
  const b = Buffer.alloc(0x101000);
  b.writeUInt32BE(0x80371240);
  // Synthetic, non-executable IPL3 fixture with the CIC-6102 selector.
  b.writeUInt32LE(0xfb792689, 0xffc);
  assert.equal(crc32(b.subarray(64, 4096)), 0x90bb6cb5);
  return n64ChecksumUpdate(b);
}

for (const [format, reorder] of [
  ["z64", (b) => b],
  ["v64", (b) => b.swap16()],
  ["n64", (b) => b.swap32()],
]) {
  test("N64 projection CRC and manifest in " + format + " order", () => {
    const original = reorder(fixture());
    const changed = Buffer.from(original);
    const manifest = { platform: "n64", edits: [], guards: [] };
    assert.equal(repairChecksum(original, changed, manifest), "unchanged");
    changed[0x1810] = 3;
    assert.equal(repairChecksum(original, changed, manifest), "repaired");
    assert.equal(
      manifest.variantHash,
      createHash("sha256").update(changed).digest("hex"),
    );
    const copy = Buffer.from(original);
    copy[0x1810] = 3;
    for (const { offset, before, after } of manifest.edits) {
      assert.equal(copy[offset], before);
      copy[offset] = after;
    }
    assert.ok(copy.equals(changed));
    const normalized = reorder(copy);
    assert.ok(n64ChecksumUpdate(normalized).equals(normalized));
    assert.ok(original.equals(reorder(fixture())));
  });
}

test("no speculative N64 CRC writes for previews, unknown boots or stale checksums", () => {
  for (const [offset, reason] of [
    [0, "header"],
    [80, "unknown-ipl3"],
    [18, "invalid-source"],
    [16, "placeholder"],
  ]) {
    const original = fixture();
    if (offset === 16) original.fill(0, 16, 24);
    else original[offset] ^= 1;
    const changed = Buffer.from(original);
    changed[5000] = 1;
    const saved = Buffer.from(changed);
    const m = { platform: "n64", edits: [] };
    assert.equal(repairChecksum(original, changed, m), "skipped-" + reason);
    assert.deepEqual(m, { platform: "n64", edits: [] });
    assert.ok(saved.equals(changed));
  }
});

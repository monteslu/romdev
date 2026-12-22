import assert from "node:assert/strict";
import test from "node:test";
import {
  scanProjection,
  patchProjection,
  trackProjection,
} from "../src/analysis/wide/projection.js";

for (const [platform, endian] of [
  ["ps2", "le"],
  ["ps1", "le"],
  ["psp", "le"],
  ["n64", "be"],
  ["n64", "v64"],
  ["n64", "le"],
]) {
  for (const signed of [false, true]) {
    test(
      platform +
        " " +
        endian +
        " split aspect via " +
        (signed ? "ADDIU" : "ORI"),
      () => {
        const opts = { platform, endian, sourceAspect: 4 / 3 };
        const encode = (upper, lower) => {
          const b = Buffer.alloc(12);
          b.writeUInt32BE(0x3f400000);
          b.writeUInt32BE(0x3c050000 + upper, 4);
          b.writeUInt32BE((signed ? 0x24a50000 : 0x34a50000) + lower, 8);
          return endian === "le"
            ? b.swap32()
            : endian === "v64"
              ? b.swap16()
              : b;
        };
        const input = encode(signed ? 0x3fab : 0x3faa, 0xaaab);
        const { candidates, sourceHash } = scanProjection(input, {
          ...opts,
          limit: 1,
        });
        const [candidate] = candidates;
        assert.equal(candidate.format, "mipsPair");
        assert.equal(candidate.offset, 4);
        assert.equal(candidate.kind, "aspect");
        const targets = [candidate];
        assert.equal(
          trackProjection(input, { ...opts, targets, zoom: "in" }).candidates[0]
            .changed,
          false,
        );
        const { bytes, manifest, pnach } = patchProjection(input, {
          ...opts,
          targets,
          sourceHash,
          ...(platform === "ps2" ? { eeBase: 0x100000 } : {}),
        });
        assert.deepEqual(bytes, encode(signed ? 0x3fe4 : 0x3fe3, 0x8e39));
        assert.equal(manifest.guards.length, 8);
        if (platform === "ps2") {
          const lines = pnach.trim().split("\n").slice(2);
          assert.deepEqual(lines, [
            "patch=1,EE,00100004,word,3C05" + (signed ? "3FE4" : "3FE3"),
            "patch=1,EE,00100008,word," + (signed ? "24A5" : "34A5") + "8E39",
          ]);
        }
      },
    );
  }
}
test("split constants require a full same-register MIPS pair", () => {
  const good = Buffer.from("3c053faa34a5aaab", "hex");
  const opts = { platform: "n64", endian: "be" };
  assert.deepEqual(scanProjection(good, { ...opts, length: 7 }).candidates, []);
  assert.deepEqual(
    scanProjection(good, { ...opts, platform: "dreamcast" }).candidates,
    [],
  );
  const targets = scanProjection(good, opts).candidates;
  for (const words of [
    "3c053faa34a6aaab",
    "3c003faa3400aaab",
    "3c053faa30a5aaab",
  ]) {
    const bad = Buffer.from(words, "hex");
    const { sourceHash, candidates } = scanProjection(bad, opts);
    assert.deepEqual(candidates, []);
    assert.throws(
      () => patchProjection(bad, { ...opts, sourceHash, targets }),
      /MIPS/,
    );
  }
});

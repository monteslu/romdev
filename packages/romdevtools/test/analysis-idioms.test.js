import { test } from "node:test";
import assert from "node:assert/strict";
import { recognize6502 } from "../src/analysis/idioms.js";

const add = "18a52069018520a52169018521";
const sub = "ad341238ed78568d3412ad3512ed79568d3512";
const scan = hex => recognize6502(Buffer.from(hex, "hex"), 0x8000);

test("paired 6502 ADC and SBC hints preserve instruction evidence and byte order", () => {
  const [a, b] = scan("d8" + add + sub + "60");
  assert.deepEqual(a, {
    kind: "add16", pc: 0x8001, endExclusive: 0x800e, left: { address: 32 },
    right: { constant: 257 }, result: { address: 32 },
    evidence: [1, 2, 4, 6, 8, 10, 12].map(n => n + 0x8000),
  });
  assert.equal(b.kind, "sub16");
  assert.deepEqual(b.left, { address: 0x1234 });
  assert.deepEqual(b.right, { address: 0x5678 });
  assert.deepEqual(b.result, b.left);
  assert.match(scan(add)[0].assumption, /decimal/);
});

test("reject partial words, aliasing writes, BCD, indexed reads and instruction misalignment", () => {
  for (const prefix of ["60", "20ffff", "4c3412", "f000", "00", "02", "a9", "f8"]) {
    assert.deepEqual(scan(prefix + add), [], prefix);
  }
  for (const code of [add.slice(0, -2), add.replace("a521", "a522"),
    add.replaceAll("a5", "b5"), add.replace("18", "38"),
    add.replace("8520", "8521").replace(/8521$/, "8522")]) assert.deepEqual(scan(code), []);
  assert.deepEqual(recognize6502(Buffer.from(add, "hex"), 0xfffa), []);
  assert.deepEqual(scan("ea".repeat(250) + add), []);
});

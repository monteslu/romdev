import { test } from "node:test";
import assert from "node:assert/strict";
import { checkLocals } from "./check-locals.mjs";

test("reject the Asyncify CPU regression without instantiating the core", () => {
  // WASM header, empty custom name, then one function body.
  const header = [0,97,115,109,1,0,0,0,0,1,0,10];
  const small = Buffer.from([...header,6,1,4,1,11,127,11]);
  const large = Buffer.from([...header,8,1,6,1,139,224,1,127,11]);
  assert.equal(checkLocals(small), 11);
  assert.throws(() => checkLocals(large), /28683 locals/);
  assert.throws(() => checkLocals(small.subarray(0,-1)), /Truncated/);
});

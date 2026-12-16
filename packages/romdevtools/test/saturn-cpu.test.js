import { test } from "node:test";
import assert from "node:assert/strict";
import { getCPUState } from "../src/cores/cpu-state.js";

test("Saturn CPU reads snapshot both SH-2s without retaining a live WASM view", () => {
  let frees = 0;
  const mod = {
    _malloc(size) { assert.equal(size, 96); return 8; },
    _free(ptr) { assert.equal(ptr, 8); frees++; this.HEAPU32.fill(0); },
    _romdev_sh2_regs_get(slave, ptr) {
      this.HEAPU32 = new Uint32Array(26);
      this.HEAPU32[ptr / 4] = 0xffffffff;
      this.HEAPU32.set([0x060ff000, 0x06004000, 0x3a1, 0, 1, 2, 3, 4, 1 - slave], ptr / 4 + 15);
      return 1;
    },
  };
  const state = getCPUState({ mod }, "saturn");
  assert.equal(state.running, true);
  assert.equal(state.pc, 0x06004000);
  assert.equal(state.sp, 0x060ff000);
  assert.equal(state.registers.r0, "$FFFFFFFF");
  assert.equal(state.registers.pr, "$00000004");
  assert.deepEqual(state.flags, { T: true, S: false, I: 10, Q: true, M: true, raw: "$000003A1" });
  assert.equal(getCPUState({ mod }, "saturn", "slave").running, false);
  assert.equal(frees, 2);
  mod._romdev_sh2_regs_get = () => 0;
  assert.equal(getCPUState({ mod }, "saturn"), null);
  assert.equal(frees, 3);
});

test("Saturn CPU selection is opt-in and tolerates earlier cores", () => {
  assert.equal(getCPUState({}, "saturn"), null);
  assert.equal(getCPUState({}, "saturn", "spc700"), null);
  assert.equal(getCPUState({}, "dreamcast", "slave"), null);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { makeGccToolchain } from "../src/toolchains/common/gcc-toolchain.js";
import { build as buildPSP } from "../scripts/psp/build.mjs";
import { build as buildPS2 } from "../../../plugins/ps2/build.mjs";
import * as mips from "../src/toolchains/mips-elf-gcc/gcc.js";
import { build as buildDS } from "../../../plugins/nds/build.mjs";
import { makeArmGccTools } from "../src/toolchains/arm-none-eabi-gcc/gcc.js";

const project = {
  includes: { "game.h": "#define START_SCORE 42\nint score(void);" },
  sources: {
    "game.c": '#include "game.h"\nint score(void) { return START_SCORE; }',
    "main.c": '#include "game.h"\nint main(void) { return score(); }',
  },
};

async function checkBuilder(build) {
  const good = await build(project);
  assert.equal(good.ok, true, good.log);
  const broken = await build({ ...project, sources: { ...project.sources, "broken.c": "int invalid = ;" } });
  assert.equal(broken.ok, false);
  assert.match(broken.log, /broken\.c/);
  const duplicate = await build({ ...project, sources: { ...project.sources, "duplicate.c": "int score(void){return 1;}" } });
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.log, /multiple definition/);
  return Buffer.from(good.binary);
}

test("DS links ARM9 C units and allows a project-specific ARM7 program", async () => {
  const build = args => buildDS(args, { makeArmGccTools });
  const rom = await checkBuilder(build);
  const custom = await build({ ...project, sources: { ...project.sources,
    "arm7.c": '#include "game.h"\nint main(void) { return START_SCORE; }' } });
  assert.equal(custom.ok, true, custom.log);
  const image = (cart, header) => {
    const start = cart.readUInt32LE(header);
    return cart.subarray(start, start + cart.readUInt32LE(header + 12));
  };
  assert.deepEqual(image(rom, 0x20), image(custom.binary, 0x20));
  assert.notDeepEqual(image(rom, 0x30), image(custom.binary, 0x30));
  assert.equal(rom.readUInt32LE(0x24), 0x02000000);
  assert.equal(rom.readUInt32LE(0x34), 0x03800000);
  const starter = await build({ source: await readFile(new URL("../../../plugins/nds/main.c", import.meta.url), "utf8") });
  assert.equal(starter.ok, true, starter.log);
});

test("PS2 links multiple EE objects into one executable and preserves the single-source starter", async () => {
  const build = args => buildPS2(args, { mips });
  const elf = await checkBuilder(build);
  assert.equal(elf.toString("ascii", 0, 4), "\x7fELF");
  assert.equal(elf.readUInt32LE(24), 0x100000);
  const starter = await build({ source: await readFile(new URL("../../../plugins/ps2/prism.c", import.meta.url), "utf8") });
  assert.equal(starter.ok, true, starter.log);
});

test("PSP compiles variable division with an Allegrex-compatible divide guard", async () => {
  const result = await buildPSP({
    source: "volatile int d = 3; int main(void) { return 81 / d; }",
  }, { mips });
  assert.equal(result.ok, true, result.log);
  assert.ok(result.binary.length > 0);
});

test("SuperH cc1 has enough stack for the Saturn starter without a retry", async () => {
  // Exercise the local release artifact before the optional package is on npm.
  const sh = makeGccToolchain({
    pkg: "romdev-toolchain-sh-gcc", label: "sh-elf-gcc", localDir: import.meta.dirname,
    glue: { cc1: "cc1.mjs" }, cc1Flags: ["-mb", "-m2"],
  });
  const source = await readFile(new URL("../../../plugins/saturn/main.c", import.meta.url), "utf8");
  const r = await sh.runCc1({
    source: '#line 1 "main.c"\n' + source,
    options: ["-quiet", "-Og", "-fno-inline", "-ffreestanding", "-fno-pic", "-fno-builtin"],
  });
  assert.equal(r.exitCode, 0, r.log);
  assert.match(r.asmSource, /_main:/);
});

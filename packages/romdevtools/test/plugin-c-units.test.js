import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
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

test("PS2 links multiple EE objects into one executable and preserves the single-source starter", async t => {
  // Mirror the archive's module layout with the stock romdev toolchain.
  const root = await mkdtemp(path.join(tmpdir(), "romdev-ee-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const entry = path.join(root, "build.mjs");
  await copyFile(new URL("../../../plugins/ps2/build.mjs", import.meta.url), entry);
  await symlink(fileURLToPath(new URL("../src/toolchains", import.meta.url)), path.join(root, "toolchains"), "junction");
  const { build } = await import(pathToFileURL(entry));
  const elf = await checkBuilder(build);
  assert.equal(elf.toString("ascii", 0, 4), "\x7fELF");
  assert.equal(elf.readUInt32LE(24), 0x100000);
  const starter = await build({ source: await readFile(new URL("../../../plugins/ps2/prism.c", import.meta.url), "utf8") });
  assert.equal(starter.ok, true, starter.log);
});

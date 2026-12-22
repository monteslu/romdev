// Verify the packaged architecture plugins with return instructions. MIPS
// uses the same instruction in opposite byte orders on N64 and PS1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runRizinJson, RIZIN_ARCH, RIZIN_ENDIAN } from "../src/analysis/rizin.js";

for (const [platform, bytes, mnemonic, bits] of [
  ["nes", "60", "rts"],
  ["sms", "c9", "ret"],
  ["gb", "c9", "ret"],
  ["gba", "1eff2fe1", "bx lr", 32],
  ["genesis", "4e75", "rts", 32],
  ["snes", "60", "rts", 16],
  ["n64", "03e00008", "jr ra", 32],
  ["ps1", "0800e003", "jr ra", 32],
  ["dreamcast", "0b00", "rts", 32],
]) {
  test(`Rizin decodes the ${platform} return instruction`, async () => {
    const [instruction] = await runRizinJson({
      romBytes: Buffer.from(bytes + "00".repeat(128), "hex"),
      arch: RIZIN_ARCH[platform], bits, endian: RIZIN_ENDIAN[platform], commands: "pdj 1",
    });
    assert.equal(instruction.opcode, mnemonic);
    assert.equal(instruction.size, bytes.length / 2);
  });
}

test("Rizin maps a synthetic N64 payload at its unsigned entry VA after IPL3", async (t) => {
  const { mkdtemp, rm, writeFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { analyzeFunctions, analyzeCfg } = await import("../src/analysis/analyze.js");
  const dir = await mkdtemp(join(tmpdir(), "romdev-rizin-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "entry.z64");
  const rom = Buffer.alloc(0x2000);
  rom.writeUInt32BE(0x80371240);
  rom.writeUInt32BE(0x80000400, 8);
  rom.writeUInt32BE(0x03e00008, 0x1000); // jr ra + nop
  await writeFile(path, rom);
  const { functions } = await analyzeFunctions(path, "n64");
  assert.equal(functions[0].address, 0x80000400);
  const { nodes } = await analyzeCfg(path, functions[0].address, "n64");
  assert.equal(nodes[0].address, 0x80000400);
  assert.equal(nodes[0].size, 8);
});

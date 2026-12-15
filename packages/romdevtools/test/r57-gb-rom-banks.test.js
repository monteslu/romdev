// R57: Game Boy ROMs past 32 KB. Code and data in switchable MBC5 banks:
//   - sdasgb links with 32-bit addresses (scripts/patches/sdcc-sdasgb-32bit-addresses.patch), so bank n >= 256 no
//     longer wraps onto n - 256;
//   - buildZ80C links area _CODE_<n> at n << 16 | $4000 and lays bank n out at n x 16 KB; the header declares MBC5;
//   - gb_crt0.s carries SDCC's banked-call trampoline (___sdcc_bcall_ehl) and current_rom_bank.
import { ihxToBankedGbRom, runSdasgb } from "../src/toolchains/sdcc/sdcc.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readSrc = (rel) => readFile(path.join(ROOT, rel), "utf8");

test("MBC5 layout keeps banks 255 and 511 distinct at both ends of the window", () => {
  const { binary, banks } = ihxToBankedGbRom([
    ":0200000400FFFB", ":0140000011AE", ":017FFF00225F",
    ":0200000401FFFA", ":01400000338C", ":017FFF00443D",
    ":00000001FF",
  ].join("\n"));
  assert.equal(binary.length, 0x800000);
  assert.deepEqual(banks, {255: 0x4000, 511: 0x4000});
  assert.deepEqual([binary[0x3fc000], binary[0x3fffff], binary[0x7fc000], binary[0x7fffff]],
    [0x11, 0x22, 0x33, 0x44]);
});

for (const platform of ["gb", "gbc"]) {
  test(`R57: ${platform} code in bank 3 (__banked) and data in banks 3 and 300 on MBC5`, { timeout: 180000 }, async (t) => {
    const { buildForPlatform } = await import("../src/toolchains/index.js");
    const { LibretroHost } = await import("romdev-core-host/LibretroHost.js");
    const { resolveCore } = await import("../src/cores/registry.js");
    const lib = `src/platforms/${platform}/lib/c`;
    const far = `#include "gb_runtime.h"
#pragma codeseg CODE_3
#pragma constseg CODE_3
static const uint8_t magic[] = { 40, 2 };
uint8_t far_sum(uint8_t a, uint8_t b) __banked { return (uint8_t)(a + b + magic[0] + magic[1]); }
`;
    const high = bank => `#pragma constseg CODE_${bank}
const unsigned char far_data[] = { 0x5A, 0xA5, 0x3C };
`;
    const main = bank => `#include "gb_hardware.h"
#include "gb_runtime.h"
uint8_t far_sum(uint8_t a, uint8_t b) __banked;
extern const unsigned char far_data[];
__at (0xD000) uint8_t result;
__at (0xD001) uint8_t read_hi;
__at (0xD002) uint8_t bank_after;
void main(void) {
  uint16_t back;
  result = far_sum(3, 4);
  back = current_rom_bank;
  SWITCH_ROM(${bank});
  result = (uint8_t)(result + far_sum(0, 0));
  read_hi = (uint8_t)(far_data[0] + far_data[2]);
  SWITCH_ROM(back);
  bank_after = (uint8_t)current_rom_bank;
  for (;;) wait_vblank();
}
`;
    const build = async (bank) => buildForPlatform({
      platform, language: "c",
      sources: { "main.c": main(bank), "gb_runtime.c": await readSrc(`${lib}/gb_runtime.c`), "far.c": far, "high.c": high(bank) },
      includes: { "gb_runtime.h": await readSrc(`${lib}/gb_runtime.h`), "gb_hardware.h": await readSrc(`${lib}/gb_hardware.h`) },
      crt0: await readSrc(`${lib}/gb_crt0.s`), codeLoc: 0x150,
    });
    // Clean checkouts fetch the published assembler. Exercise its safe
    // rejection path and still boot a banked game with that toolchain.
    const probe = await runSdasgb({source: ".area _CODE\n nop\n"});
    assert.equal(probe.exitCode, 0, probe.log);
    assert.match(probe.rel, /^XL[34]\b/);
    let bank = 300;
    let r = await build(bank);
    if (probe.rel.startsWith("XL3")) {
      assert.equal(r.ok, false);
      assert.match(r.log, /banks 256-511 require XL4/);
      t.diagnostic("XL3 assembler rejected bank 300. Running the cartridge with bank 44.");
      bank = 44;
      r = await build(bank);
    }
    assert.equal(r.ok, true, `build failed: ${(r.log || "").slice(-800)}`);
    const rom = new Uint8Array(r.binary);
    assert.equal(rom.length, bank === 300 ? 0x800000 : 0x100000, "power-of-two ROM size");
    assert.deepEqual(Object.keys(r.banks).map(Number), [3, bank]);
    assert.equal(rom[0x147], 0x1B, "MBC5 + RAM + BATTERY (the crt0 declares a battery cart)");
    assert.equal(rom[0x148], bank === 300 ? 8 : 5, "ROM size header");
    assert.deepEqual([...rom.subarray(bank * 0x4000, bank * 0x4000 + 3)], [0x5A, 0xA5, 0x3C], "data at the requested bank offset");

    const host = new LibretroHost();
    t.after(() => host.dispose?.());
    const core = resolveCore(platform);
    await host.loadCore(core.jsPath, core.wasmPath);
    await host.loadMedia({ platform, bytes: rom, virtualName: `/rom.${platform}` });
    host.stepFrames(20);
    const wram = host.readMemory("system_ram", 0x1000, 3);
    assert.equal(wram[0], 49 + 42, "both calls ran in bank 3 and read its constants");
    assert.equal(wram[1], (0x5A + 0x3C) & 0xFF, "the second call restored the data bank, including its high bit");
    assert.equal(wram[2], 1, "current_rom_bank came back to 1");
  });
}

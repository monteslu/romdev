import { readFile } from "node:fs/promises";

function crc16(bytes) {
  let crc = 65535;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xa001 : 0);
  }
  return crc;
}

// Direct boot, with no vendor logo, secure area or firmware dump.
export function cartridge(arm9, arm7) {
  const offset = (0x8000 + arm9.length + 511) & ~511;
  const used = offset + arm7.length;
  const size = Math.max(131072, 2 ** Math.ceil(Math.log2(used)));
  const rom = Buffer.alloc(size);
  rom.write("ROMDEV      ####01");
  rom[0x14] = Math.log2(size) - 17;
  function place(pos, file, addr, bytes) {
    [file, addr, addr, bytes.length].forEach((n,i) => rom.writeUInt32LE(n,pos + i*4));
    rom.set(bytes, file);
  }
  place(0x20, 0x8000, 0x02000000, arm9);
  place(0x30, offset, 0x03800000, arm7);
  rom.writeUInt32LE(used, 0x80);
  rom.writeUInt32LE(0x4000, 0x84);
  rom.writeUInt16LE(crc16(rom.subarray(0xc0,0x15c)),0x15c);
  rom.writeUInt16LE(crc16(rom.subarray(0,0x15e)),0x15e);
  return rom;
}

export async function build({ source, sources, includes }, { makeArmGccTools }) {
  let log = "";
  async function stage(promise, key, label) {
    const result = await promise;
    if (result.log) log += label + ": " + result.log + "\n";
    if (result.exitCode || !result[key]) throw Error(label + ": ARM build failed at " + key);
    return result[key];
  }
  async function cpu(id, address, limit) {
    const tools = makeArmGccTools(undefined, id === 9 ? "arm946e-s" : "arm7tdmi");
    const startup = `.arm
.text
.global _start
_start:
  ldr r0, =__bss
  ldr r1, =__end
  mov r2, #0
1: cmp r0,r1
  strlo r2,[r0],#4
  blo 1b
  bl main
2: b 2b
.ltorg
`;
    const label = "ARM" + id;
    const objects = {};
    const units = id === 9
      ? Object.entries(source == null ? sources ?? {} : { "main.c": source }).filter(([name]) => name !== "arm7.c")
      : [["arm7.c", sources?.["arm7.c"] ?? await readFile(new URL("./arm7.c", import.meta.url), "utf8")]];
    if (!units.length) throw Error("ARM9: expected a C source defining main");
    // The direct-boot header uses the load address as the entry point.
    // Emit startup first, once per CPU, before linking the other units.
    for (const [i, [name, code]] of units.entries()) {
      const unit = label + " " + name;
      if (!/\.c$/i.test(name)) throw Error(unit + ": expected a C translation unit");
      const asm = await stage(tools.runCc1arm({ source:code, headers:includes,
        options:["-quiet","-O2","-ffreestanding","-fno-pic"] }), "asmSource", unit);
      objects["unit" + i + ".o"] = await stage(tools.runArmAs({
        source:(i === 0 ? startup : "") + asm
      }), "object", unit);
    }
    const linkScript = `ENTRY(_start)
SECTIONS {
  . = ${address};
  .text : { *(.text .text.*) }
  .rodata : { *(.rodata .rodata.*) }
  .data : { *(.data .data.*) }
  .bss : { . = ALIGN(4); __bss = .; *(.bss .bss.* COMMON) . = ALIGN(4); __end = .; }
  ASSERT(__end <= ${limit}, "ARM image too large")
}`;
    const elf = await stage(tools.runArmLd({ objects, linkScript }),"elf", label);
    return stage(tools.runArmObjcopy({ elf }),"binary", label);
  }
  try {
    const arm9 = await cpu(9,0x02000000,0x023b0000);
    const arm7 = await cpu(7,0x03800000,0x0380e000);
    return { ok:true, binary:cartridge(arm9,arm7), log };
  } catch (error) { return { ok:false, log:log + error.message }; }
}

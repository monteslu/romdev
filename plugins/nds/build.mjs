import { readFile } from "node:fs/promises";
import path from "node:path";

export async function readProject(dir) {
  return { sources:{ "main.c":await readFile(path.join(dir, "main.c"), "utf8") } };
}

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
  async function stage(promise, key) {
    const result = await promise;
    log += result.log || "";
    if (result.exitCode || !result[key]) throw Error("ARM build failed at " + key);
    return result[key];
  }
  async function cpu(id, address, limit) {
    const tools = makeArmGccTools(undefined, id === 9 ? "arm946e-s" : "arm7tdmi");
    const code = id === 9 ? source ?? sources?.["main.c"] : await readFile(new URL("./arm7.c",import.meta.url),"utf8");
    if (!code) throw Error("Expected main.c");
    const asm = await stage(tools.runCc1arm({ source:code, headers:id === 9 ? includes : {},
      options:["-quiet","-O2","-ffreestanding","-fno-pic"] }), "asmSource");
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
    const obj = await stage(tools.runArmAs({ source:startup + asm }),"object");
    const linkScript = `ENTRY(_start)
SECTIONS {
  . = ${address};
  .text : { *(.text .text.*) }
  .rodata : { *(.rodata .rodata.*) }
  .data : { *(.data .data.*) }
  .bss : { . = ALIGN(4); __bss = .; *(.bss .bss.* COMMON) . = ALIGN(4); __end = .; }
  ASSERT(__end <= ${limit}, "ARM image too large")
}`;
    const elf = await stage(tools.runArmLd({ objects:{"main.o":obj}, linkScript }),"elf");
    return stage(tools.runArmObjcopy({ elf }),"binary");
  }
  try {
    const arm9 = await cpu(9,0x02000000,0x023b0000);
    const arm7 = await cpu(7,0x03800000,0x0380e000);
    return { ok:true, binary:cartridge(arm9,arm7), log };
  } catch (error) { return { ok:false, log:log + error.message }; }
}

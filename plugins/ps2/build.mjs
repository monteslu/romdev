// Freestanding EE probe. No PS2SDK imports or ELF relocations.
import { makeGccToolchain } from "./toolchains/common/gcc-toolchain.js";
import { fileURLToPath } from "node:url";

const tools = makeGccToolchain({
  pkg: "romdev-toolchain-mips-gcc", label: "PS2 EE", ldScriptName: "link.ld",
  localDir: fileURLToPath(new URL("./", import.meta.url)),
  glue: { cc1: "cc1.mjs", as: "mips-elf-as.mjs", ld: "mips-elf-ld.mjs" },
});
const abi = ["-march=r5900", "-mabi=eabi", "-mgp64", "-msingle-float", "-G0"];
const linkScript = `
ENTRY(_start)
PHDRS { image PT_LOAD FLAGS(7); }
SECTIONS {
  . = 0x100000;
  .text : { *(.text.boot) *(.text*) } :image
  .rodata : { *(.rodata*) } :image
  .data : { *(.data*) *(.sdata*) } :image
  .bss : { *(.bss*) *(.sbss*) *(COMMON) } :image
  ASSERT(. < 0x200000, "EE image exceeds reserved region")
  /DISCARD/ : { *(.MIPS.abiflags) *(.reginfo) *(.pdr) *(.comment) }
}`;
const startup = `
.section .text.boot,"ax"
.set noreorder
.globl _start
_start:
  lui $sp,0x1ff
  jal main
  nop
1: b 1b
  nop
.set reorder
.text
`;
export async function build({ source, includes }) {
  if (typeof source !== "string") return { ok: false, log: "Provide a single main.c file for the EE probe." };
  const logs = [];
  function result(stage, r, field) {
    if (r.log) logs.push(r.log);
    if (r.exitCode || !r[field]) throw Error(stage + " failed");
    return r[field];
  }
  try {
    const asm = result("cc1", await tools.runCc1({ source, headers: includes,
      options: ["-mel", ...abi, "-mlong32", "-O2", "-quiet", "-ffreestanding"] }), "asmSource");
    const obj = result("as", await tools.runAs({ source: startup + asm, options: ["-EL", ...abi] }), "object");
    const binary = result("ld", await tools.runLd({ objects: { "main.o": obj }, linkScript, options: ["-EL"] }), "elf");
    return { ok: true, binary, log: logs.join("\n") };
  } catch (e) {
    return { ok: false, log: [...logs, e.message].join("\n") };
  }
}

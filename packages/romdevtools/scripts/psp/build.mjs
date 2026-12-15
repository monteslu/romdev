// This file and the matching romdev MIPS wrappers are staged together by pack.mjs.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { runMipsAs, runMipsLd } from "./toolchains/mips-elf-gcc/gcc.js";

const linkScript = `ENTRY(_start)
SECTIONS {
  . = 0x08804000;
  .text : { *(.text) }
  .rodata.sceModuleInfo : { *(.rodata.sceModuleInfo) }
  .rodata : { *(.rodata .rodata.*) }
  .data : { *(.data .data.*) }
  .bss : { *(.bss .bss.*) }
  /DISCARD/ : { *(.MIPS.abiflags) *(.reginfo) *(.pdr) *(.gnu.attributes) }
}`;

export async function readProject(dir) {
  const source = await readFile(path.join(dir, "main.s"), "utf8");
  return { sources: { "main.s": source }, includes: {}, binaryIncludes: {} };
}

export async function build({ source, sources, includes, binaryIncludes }) {
  const files = source == null ? sources : { "main.s": source };
  const objects = {};
  let log = "";
  if (!files || !Object.keys(files).length) return { ok:false, log:"Expected PSP assembly" };
  for (const text of Object.values(files)) {
    const result = await runMipsAs({ source:text, includes, binaryIncludes, endian:"little", options:["-march=allegrex"] });
    log += result.log;
    if (!result.object || result.exitCode) return { ok:false, log };
    objects["unit" + Object.keys(objects).length + ".o"] = result.object;
  }
  const linked = await runMipsLd({ objects, endian:"little", linkScript });
  log += linked.log;
  if (linked.exitCode || !linked.elf) return { ok:false, log };
  return { ok:true, binary:linked.elf, log };
}

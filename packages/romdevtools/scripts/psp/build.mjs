// This file and the matching romdev MIPS wrappers are staged together by pack.mjs.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { runCc1mips, runMipsAs, runMipsLd } from "./toolchains/mips-elf-gcc/gcc.js";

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
  // Fall back to the first preview's assembly projects.
  let name = "main.c";
  const source = await readFile(path.join(dir, name), "utf8").catch(error => {
    if (error.code !== "ENOENT") throw error;
    name = "main.s";
    return readFile(path.join(dir, name), "utf8");
  });
  return { sources: { [name]: source }, includes: {}, binaryIncludes: {} };
}

export async function build({ source, sourceName, sources, includes, binaryIncludes }) {
  const files = source == null ? sources : { [sourceName ?? (/^\s*\.set\s+noreorder/m.test(source) ? "main.s" : "main.c")]: source };
  const objects = {};
  let log = "";
  if (!files || !Object.keys(files).length) return { ok:false, log:"Expected PSP source" };
  const inputs = Object.entries(files);
  if (inputs.some(([name]) => name.endsWith(".c"))) {
    inputs.push(["imports.s", await readFile(new URL("./imports.s", import.meta.url), "utf8")]);
  }
  for (const [name, text] of inputs) {
    let assembly = text;
    if (name.endsWith(".c")) {
      const compiled = await runCc1mips({ source:text, headers:includes, endian:"little",
        options:["-march=mips2", "-msoft-float", "-G0", "-mno-abicalls", "-ffreestanding", "-fno-pic", "-O2", "-quiet"] });
      log += compiled.log;
      if (!compiled.asmSource || compiled.exitCode) return { ok:false, log };
      assembly = compiled.asmSource;
    }
    const result = await runMipsAs({ source:assembly, includes, binaryIncludes, endian:"little", options:["-march=allegrex", "-msoft-float"] });
    log += result.log;
    if (!result.object || result.exitCode) return { ok:false, log };
    objects["unit" + Object.keys(objects).length + ".o"] = result.object;
  }
  const linked = await runMipsLd({ objects, endian:"little", linkScript });
  log += linked.log;
  if (linked.exitCode || !linked.elf) return { ok:false, log };
  return { ok:true, binary:linked.elf, log };
}

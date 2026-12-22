// romdev injects the same MIPS tools it uses for PS1 and N64.
import { lstat, opendir, readFile } from "node:fs/promises";
import path from "node:path";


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

// Only the entry and units in src/ are linked. Other standalone projects
// in the same folder can each have their own _start.
export async function readProject(dir, { entry, exclude = [] } = {}) {
  const units = new Map();
  const includes = Object.create(null);
  const binaryIncludes = Object.create(null);
  let visited = 0, files = 0, bytes = 0;
  async function visit(prefix) {
    for await (const item of await opendir(path.join(dir, prefix))) {
      if (++visited > 4096) throw Error("PSP project exceeds 4096 directory entries");
      const name = prefix + item.name;
      if (item.name.startsWith(".") || item.isSymbolicLink() ||
          exclude.some(pattern => path.matchesGlob(name, pattern))) continue;
      if (item.name.includes("\\") || name.length > 240) throw Error("Invalid PSP project path: " + name);
      if (item.isDirectory()) {
        if (!["node_modules", "build", "dist"].includes(item.name)) await visit(name + "/");
        continue;
      }
      if (!item.isFile()) continue;
      const unit = /\.(c|s)$/.test(name) &&
        (name === entry || name === "main.c" || name === "main.s" || name.startsWith("src/"));
      const header = /\.(h|inc)$/.test(name);
      if (!unit && !header && !/\.(bin|pal|raw|dat)$/.test(name)) continue;
      const file = path.join(dir, name);
      const stat = await lstat(file);
      if (!stat.isFile()) continue;
      bytes += stat.size;
      if (++files > 256 || bytes > 8 * 1024 * 1024) throw Error("PSP inputs exceed 256 files or 8 MiB");
      if (unit) units.set(name, await readFile(file, "utf8"));
      else if (header) includes[name] = await readFile(file, "utf8");
      else binaryIncludes[name] = await readFile(file, "base64");
    }
  }
  await visit("");
  entry ??= units.has("main.c") ? "main.c" : "main.s";
  if (!units.has(entry)) throw Error("PSP entry missing. Use main.c, main.s or set entry to a project-relative .c or .s file.");
  const helpers = [...units.keys()].filter(name => name !== entry && name.startsWith("src/")).sort();
  const sources = Object.fromEntries([entry, ...helpers].map(name => [name, units.get(name)]));
  return { sources, includes, binaryIncludes };
}

export async function build({ source, sourceName, sources, includes, binaryIncludes }, { mips } = {}) {
  if (!mips) throw Error("PSP requires a romdev host with MIPS plugin helpers");
  const { runCc1mips, runMipsAs, runMipsLd } = mips;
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
      // Allegrex lacks MIPS II TEQ. Use a branch and BREAK for division guards.
      const compiled = await runCc1mips({ source:text, headers:includes, endian:"little",
        options:["-march=mips2", "-mdivide-breaks", "-msoft-float", "-G0", "-mno-abicalls", "-ffreestanding", "-fno-pic", "-O2", "-quiet"] });
      log += compiled.log;
      if (!compiled.asmSource || compiled.exitCode) return { ok:false, log:name + ": " + log };
      assembly = compiled.asmSource;
    }
    const result = await runMipsAs({ source:assembly, includes, binaryIncludes, endian:"little", options:["-march=allegrex", "-msoft-float"] });
    log += result.log;
    if (!result.object || result.exitCode) return { ok:false, log:name + ": " + log };
    objects["unit" + Object.keys(objects).length + ".o"] = result.object;
  }
  const linked = await runMipsLd({ objects, endian:"little", linkScript });
  log += linked.log;
  if (linked.exitCode || !linked.elf) return { ok:false, log };
  return { ok:true, binary:linked.elf, log };
}

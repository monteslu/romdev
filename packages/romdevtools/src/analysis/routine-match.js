// Compare the entire .text section, including assembler padding and in-section
// literal pools. This answers a byte question only. No linking or execution.
import { runCc1arm, runArmAs } from "../toolchains/arm-none-eabi-gcc/gcc.js";
import { runCc1m68k, runM68kAs } from "../toolchains/m68k-elf-gcc/gcc.js";
import { makeShGccTools } from "../toolchains/sh-elf-gcc/gcc.js";

const LIMIT = 65536;
const modes = new Map([
  ["gba", ["arm", "thumb"]], ["genesis", ["m68k"]],
  ["dreamcast", ["sh4"]], ["saturn", ["sh2"]],
]);

function compiler(mode) {
  if (mode === "arm" || mode === "thumb") return { runCc1: runCc1arm, runAs: runArmAs };
  if (mode === "m68k") return { runCc1: runCc1m68k, runAs: runM68kAs };
  return makeShGccTools(mode === "sh2"
    ? { cc1Flags: ["-mb", "-m2"], asFlags: ["-big", "--isa=sh2"] }
    : { cc1Flags: ["-ml", "-m4-single-only"], asFlags: ["-little", "--isa=sh4"] });
}

// Only read objects produced here by the bundled assembler. ELF32 uses
// SHT_REL on ARM and SHT_RELA on SuperH and 68000. Do not let an unfilled
// address that happens to match the target count as a verified match.
function routine(object) {
  const data = new DataView(object.buffer, object.byteOffset, object.byteLength);
  const le = object[5] === 1;
  const u16 = i => data.getUint16(i, le);
  const u32 = i => data.getUint32(i, le);
  if (data.getUint32(0) !== 0x7f454c46 || object[4] !== 1 || u16(16) !== 1 || u16(46) !== 40)
    throw Error("Expected an ELF32 relocatable object");
  const sections = Array.from({ length: u16(48) }, (_, index) => {
    const p = u32(32) + 40 * index;
    const start = u32(p + 16), size = u32(p + 20), type = u32(p + 4);
    if (type !== 8 && start + size > object.length) throw Error("Truncated ELF section");
    return { index, name: u32(p), type, flags: u32(p + 8), start, size, stride: u32(p + 36) };
  });
  const names = sections[u16(50)];
  const code = sections.filter(s => s.size && (s.flags & 4));
  const text = code[0];
  if (code.length !== 1 || text.type !== 1 ||
      Buffer.from(object.subarray(names.start + text.name, names.start + text.name + 6)).toString() !== ".text\0")
    throw Error("Expected one nonempty executable section named .text");
  if (text.size > LIMIT) throw Error("Compiled .text exceeds 64 KiB");
  let functions = 0, relocations = 0;
  for (const s of sections) {
    if (s.type === 4 || s.type === 9) {
      const width = s.type === 4 ? 12 : 8;
      if (s.stride !== width || s.size % width) throw Error("Malformed relocation table");
      relocations += s.size / width;
    }
    if (s.type !== 2) continue;
    if (s.stride !== 16 || s.size % 16) throw Error("Malformed symbol table");
    for (let p = s.start; p < s.start + s.size; p += 16) {
      if ((object[p + 12] & 15) === 2 && u16(p + 14) === text.index) functions++;
    }
  }
  if (functions !== 1) throw Error("Expected exactly one function in .text");
  return { bytes: object.subarray(text.start, text.start + text.size), relocations };
}

export async function matchRoutine({ platform, bytes, offset, length, source, optimization = "O2", mode }) {
  const options = modes.get(platform);
  if (!options) throw Error("Routine matching supports gba, genesis, dreamcast and saturn");
  if (mode === undefined) mode = options[0];
  if (!options.includes(mode)) throw Error("Expected mode " + options.join(" or "));
  if (!(bytes instanceof Uint8Array) || !Number.isSafeInteger(offset) || offset < 0 ||
      !Number.isSafeInteger(length) || length < 1 || length > LIMIT || offset > bytes.length - length)
    throw Error("Expected an in-bounds raw file range of 1 to 65536 bytes");
  if (typeof source !== "string" || !source.trim() || source.includes("\0") || Buffer.byteLength(source) > LIMIT)
    throw Error("Expected one C routine, at most 65536 UTF-8 bytes");
  if (typeof optimization !== "string" || !/^-?O[0123sg]$/.test(optimization))
    throw Error("Expected O0, O1, O2, O3, Os or Og");
  optimization = optimization.replace(/^-/, "");
  const expected = Uint8Array.from(bytes.subarray(offset, offset + length));
  const meta = { platform, mode, optimization, offset, length };
  const failure = (stage, reason) => ({ ...meta, exact: false, firstDifference: null, stage, reason: reason.slice(0, 600) });
  const { runCc1, runAs } = compiler(mode);
  const flags = ["-quiet", "-" + optimization, "-ffreestanding", "-fno-pic", "-fno-builtin"];
  if (mode === "thumb") flags.push("-mthumb");
  const c = await runCc1({ source, options: flags });
  if (c.exitCode || !c.asmSource) return failure("compile", c.log || "No assembly produced");
  // ARM7TDMI has BX. Avoid the EABI R_ARM_V4BX linker marker for pre-v4T
  // CPUs at assembly time so every actual relocation can still block a match.
  const a = await runAs({ source: c.asmSource, options: mode === "arm" ? ["-meabi=gnu"] : [] });
  if (a.exitCode || !a.object) return failure("assemble", a.log || "No object produced");
  let output;
  try { output = routine(a.object); } catch (e) { return failure("object", e.message); }
  const { bytes: actual, relocations } = output;
  let matchingBytes = 0, firstDifference = null;
  for (let i = 0; i < Math.max(length, actual.length); i++) {
    if (expected[i] === actual[i]) matchingBytes++;
    else firstDifference ??= { index: i, offset: offset + i, expected: expected[i] ?? null, actual: actual[i] ?? null };
  }
  return {
    ...meta, exact: !firstDifference && relocations === 0,
    compiledLength: actual.length, matchingBytes, firstDifference, relocations,
    previewHex: Buffer.from(actual.subarray(0, 32)).toString("hex"),
    ...(relocations && { reason: "Unresolved relocations require linking before byte verification" }),
  };
}

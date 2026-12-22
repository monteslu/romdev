import { pluginFor } from "../../plugins/catalog.js";

// Mirror plugins/ps2/Bridge.cpp::probeImage only for the known probe.
// Passing this check says nothing about disc dependencies or GS support.
export function ps2ReplaySupport(bytes, plugin = pluginFor("ps2")) {
  if (
    plugin?.coreName !== "playprobe" ||
    plugin.version !== "0.4.1" ||
    plugin.pkg !== "romdev-plugin-ps2"
  )
    return {
      eligible: null,
      reason: "No known loader constraints for this PS2 backend.",
    };
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const reject = (reason) => ({
    eligible: false,
    reason: "Play! EE homebrew probe 0.4.1 cannot replay this image. " + reason,
    nextStep:
      "For a PS2 disc, scan with disc:true and export selected edits with action:'patch', eeElf:true. Compare matched gameplay PNGs using action:'compare'.",
  });
  if (b.length < 84 || b.length > 2 * 1024 * 1024)
    return reject("The loader accepts ELF files from 84 bytes to 2 MiB.");
  const word = (p) => b.readUInt32LE(p);
  if (b.toString("hex", 0, 7) !== "7f454c46010101" || word(16) !== 0x80002)
    return reject("Expected a little-endian MIPS ELF32 executable.");
  if (word(24) !== 0x100000 || word(42) !== 0x10020)
    return reject(
      "Expected one 32-byte program header and entry 0x100000. Found " +
        b.readUInt16LE(44) +
        " headers and entry 0x" +
        word(24).toString(16) +
        ".",
    );
  const ph = word(28);
  if (ph > b.length - 32 || word(ph) !== 1 || word(ph + 8) !== 0x100000)
    return reject("Expected a load segment at EE address 0x100000.");
  const offset = word(ph + 4),
    size = word(ph + 16),
    memory = word(ph + 20);
  if (
    offset + size > b.length ||
    size < 4 ||
    size > memory ||
    memory > 0x100000
  )
    return reject(
      "Expected an in-file load segment occupying at most 1 MiB of EE RAM.",
    );
  return {
    eligible: true,
    reason: "Matches the homebrew ELF layout. Disc access is unavailable.",
  };
}

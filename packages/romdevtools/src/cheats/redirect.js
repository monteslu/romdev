// CPU addresses throughout. A Game Genie compare byte is not a bank selector.
import { encodeForDevice, decodeCode } from "romdev-core-host/gamegenie.js";

export function layout(platform, bytes, mapping) {
  if (platform === "nes") {
    if (
      bytes.toString("hex", 0, 4) !== "4e45531a" ||
      ![1, 2].includes(bytes[4]) ||
      bytes[6] & 240 ||
      bytes[7] & 240
    )
      throw Error("discover: NES requires mapper 0 iNES");
    const start = 16 + (bytes[6] & 4 ? 512 : 0),
      size = bytes[4] * 16384;
    if (bytes.length < start + size) throw Error("Truncated NES PRG");
    return { start, size, ramBase: 0, ramSize: 2048 };
  }
  if (platform === "snes") {
    const start = bytes.length % 32768 === 512 ? 512 : 0;
    const size = bytes.length - start;
    if (!size || size % 32768 || size > 4194304) throw Error("Expected standard SNES LoROM/HiROM image");
    const modes = ["lorom", "hirom"].filter(
      (_, i) => ((bytes[start + 0x7fd5 + i * 32768] ?? 0) & 0xef) === 0x20 + i,
    );
    mapping ??= modes.length === 1 ? modes[0] : null;
    if (!mapping) throw Error("Specify mapping: lorom or hirom");
    return { start, size, mapping, ramBase: 0, ramSize: 8192 };
  }
  if (!["gb", "gbc"].includes(platform) || bytes.length < 32768 || bytes.length % 16384)
    throw Error("discover supports GB/GBC, SNES and mapper 0 NES cartridges");
  return { start: 0, size: bytes.length, ramBase: 0xc000, ramSize: 8192 };
}

export function lookupSite(platform, bytes, map, address, bank) {
  let offset,
    gb = platform === "gb" || platform === "gbc";
  if (gb) {
    if (address < 2 || address > 0x7ffd || (address & 16383) > 16381) return;
    if (address < 16384) bank = 0;
    else if (!bank) return;
    offset = bank * 16384 + (address & 16383);
  } else if (platform === "nes") {
    if (address < 32768 || address > 65533) return;
    offset = address % map.size;
    if (offset + 2 >= map.size) return;
  } else {
    // The 16-bit indexed operand uses DBR, not PBR. Only mirrored low RAM
    // is eligible. Execution with another DBR cannot be inferred statically.
    const lo = address & 65535;
    if (lo < 32768 || lo > 65533 || address > 0xffffff || address >>> 16 === 126 || address >>> 16 === 127)
      return;
    offset = map.mapping === "lorom" ? ((address >>> 16) & 127) * 32768 + (lo & 32767) : address & 0x3fffff;
  }
  if (offset + 3 > map.size) return;
  offset += map.start;
  const before = [...bytes.subarray(offset, offset + 3)];
  const [op, l, h] = before,
    base = l + 256 * h;
  let kind;
  if (gb) {
    if (op === 0x2a && l === 0x66 && h === 0x6f) kind = "load-hl-indirect";
    else if (base < 32768 && [0x21, 0xfa].includes(op)) kind = op === 0x21 ? "load-hl" : "read-a";
  } else if (base >= 32768 && [0xb9, 0xbd].includes(op)) kind = op === 0xb9 ? "read-y" : "read-x";
  if (!kind) return;
  return {
    address,
    offset,
    ...(gb ? { bank } : {}),
    kind,
    before,
    ...(kind === "load-hl-indirect" ? {} : { base }),
  };
}

export function redirect(platform, map, site, target, maxCodes) {
  const { address, before, kind } = site;
  if (target < map.ramBase || target >= map.ramBase + map.ramSize)
    throw Error("Target outside supported CPU work RAM");
  const after = [kind === "load-hl-indirect" ? 0x21 : before[0], target & 255, target >> 8];
  const patches = [];
  for (let i = 0; i < 3; i++) {
    if (before[i] === after[i]) continue;
    const patch = { address: address + i, value: after[i] };
    if (platform !== "snes") patch.compare = before[i];
    let { code } = encodeForDevice(patch, platform, "game-genie");
    // Gambatte ignores the middle check digit. Use the complementary
    // high bit convention on printed nine-digit Game Boy codes.
    if (platform === "gb" || platform === "gbc") {
      const check = (parseInt(code[8], 16) ^ 8).toString(16).toUpperCase();
      code = code.slice(0, 9) + check + code.slice(10);
    }
    const decoded = decodeCode(code, platform);
    if (!decoded || Object.keys(patch).some((k) => decoded[k] !== patch[k]))
      throw Error("Game Genie round trip failed");
    patches.push({ ...patch, original: before[i], code });
  }
  if (!patches.length || patches.length > maxCodes) return;
  return { site, target, patches, codes: patches.map((p) => p.code) };
}

import { getCPUState as readHostCPU } from "romdev-core-host/cpu-state.js";

const hex = n => "$" + n.toString(16).toUpperCase().padStart(8, "0");

// Saturn's optional core exposes a snapshot independent of Yabause's
// internal register layout. See plugins/saturn/core.sh for the ABI.
export function getCPUState(host, platform, cpu = "main") {
  if (platform !== "saturn") return cpu === "slave" ? null : readHostCPU(host, platform, cpu);
  const mod = host.mod;
  if (!mod?._romdev_sh2_regs_get || (cpu !== "main" && cpu !== "slave")) return null;
  const ptr = mod._malloc(24 * 4);
  if (!ptr) throw new Error("Unable to allocate Saturn register snapshot");
  try {
    if (!mod._romdev_sh2_regs_get(cpu === "slave" ? 1 : 0, ptr)) return null;
    const words = mod.HEAPU32.subarray(ptr >>> 2, (ptr >>> 2) + 24);
    const registers = {};
    for (let i = 0; i < 16; i++) registers["r" + i] = hex(words[i]);
    const [pc, sr, gbr, vbr, mach, macl, pr, running] = words.subarray(16);
    Object.assign(registers, {
      sr: hex(sr), gbr: hex(gbr), vbr: hex(vbr), mach: hex(mach), macl: hex(macl), pr: hex(pr),
    });
    return {
      pc, pcHex: hex(pc), sp: words[15], running: !!running, registers,
      flags: {
        T: !!(sr & 1), S: !!(sr & 2), I: (sr >>> 4) & 15,
        Q: !!(sr & 0x100), M: !!(sr & 0x200), raw: hex(sr),
      },
    };
  } finally {
    mod._free(ptr);
  }
}

import { getCPUState as readHostCPU } from "romdev-core-host/cpu-state.js";

const hex = n => "$" + n.toString(16).toUpperCase().padStart(8, "0");

// Saturn's optional core exposes a snapshot independent of Yabause's
// internal register layout. See plugins/saturn/core.sh for the ABI.
export function getCPUState(host, platform, cpu = "main") {
  if (platform === "atari5200" || platform === "atari800") {
    const mod=host.mod;
    if (cpu!=="main" || !mod?.[`_romdev_${platform}_regs_get`]) return null;
    const ptr=mod[`_romdev_${platform}_regs_get`]();
    if (!ptr) return null;
    const [pc,a,x,y,sp,p]=mod.HEAPU32.subarray(ptr>>>2,(ptr>>>2)+6);
    const byte=n=>"$"+n.toString(16).toUpperCase().padStart(2,"0");
    return {pc,pcHex:"$"+pc.toString(16).toUpperCase().padStart(4,"0"),sp,
      registers:{a:byte(a),x:byte(x),y:byte(y),p:byte(p)},
      flags:{N:!!(p&128),V:!!(p&64),B:!!(p&16),D:!!(p&8),I:!!(p&4),Z:!!(p&2),C:!!(p&1),raw:byte(p)}};
  }
  if (platform === "amiga" || platform === "mac") {
    const mod = host.mod;
    const snapshot = platform === "mac" ? mod?._romdev_mac_regs_get : mod?._romdev_amiga_regs_get;
    if (cpu !== "main" || !snapshot) return null;
    const ptr = mod._malloc(18 * 4);
    if (!ptr) throw new Error("Unable to allocate 68k register snapshot");
    try {
      snapshot(ptr);
      const words = mod.HEAPU32.subarray(ptr >>> 2, (ptr >>> 2) + 18);
      const pc = words[16], sr = words[17], registers = { sr:hex(sr) };
      for (let i=0; i<8; ++i) {
        registers["d"+i] = hex(words[i]);
        registers["a"+i] = hex(words[i+8]);
      }
      return { pc, pcHex:hex(pc), sp:words[15], registers,
        flags:{ S:!!(sr&0x2000), I:(sr>>>8)&7, X:!!(sr&16), N:!!(sr&8),
          Z:!!(sr&4), V:!!(sr&2), C:!!(sr&1), raw:hex(sr) } };
    } finally {
      mod._free(ptr);
    }
  }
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

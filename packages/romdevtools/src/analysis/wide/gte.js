import { mappedAddress } from "./mapping.js";

// Read-only leads. The GTE's H controls both axes, so changing it alone
// cannot implement Hor+. Keep these out of the automatic patch queue.
export function gteLeads(bytes, opts, live = false) {
  const start = opts.start ?? 0,
    end = start + (opts.length ?? bytes.length - start);
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const groups = { H: [], OFX: [], RTPS: [], RTPT: [] };
  for (let p = Math.ceil(start / 4) * 4; p + 4 <= end; p += 4) {
    const word = b.readUInt32LE(p);
    const ctl = word & 0xffe0ffff;
    const op =
      ctl === 0x48c0d000
        ? "H"
        : ctl === 0x48c0c000
          ? "OFX"
          : word === 0x4a180001 || word === 0x4a080001
            ? "RTPS"
            : word === 0x4a280030 || word === 0x4a080030
              ? "RTPT"
              : null;
    if (!op || groups[op].length >= 8) continue;
    const cpu = live ? null : mappedAddress(b, "ps1", p, 4);
    groups[op].push({ op, offset: p, ...(cpu === null ? {} : { cpu }) });
  }
  const sites = Object.values(groups).flat();
  return {
    sites,
    note: sites.length
      ? "Inspect GTE calls and trace the horizontal transform. H affects both axes. OFX moves the center. Neither alone widens the view."
      : "No common GTE sites here. Scan live RAM in gameplay to include loaded overlays.",
  };
}

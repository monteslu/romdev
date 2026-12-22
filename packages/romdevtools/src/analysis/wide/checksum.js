import { createHash } from "node:crypto";
import { n64Checksum, n64ChecksumUpdate } from "../../decomp/host-ports.js";

const bytesCovered = 0x101000;

// Only the first MiB after IPL3 contributes to CRC1/CRC2. Never recompute on a
// guessed boot chip or on an image with placeholder or incorrect CRC words.
export function repairChecksum(original, variant, manifest) {
  if (manifest.platform !== "n64") return "not-applicable";
  if (original.length < bytesCovered || original.length !== variant.length)
    return "skipped-size";
  const from = Buffer.from(
    original.buffer,
    original.byteOffset,
    original.length,
  );
  const to = Buffer.from(variant.buffer, variant.byteOffset, variant.length);
  const magic = from.readUInt32BE(0);
  if (![0x80371240, 0x37804012, 0x40123780].includes(magic))
    return "skipped-header";
  if (!from.subarray(0, 4096).equals(to.subarray(0, 4096)))
    return "skipped-boot-edit";
  const order = (b) =>
    magic === 0x37804012 ? b.swap16() : magic === 0x40123780 ? b.swap32() : b;
  const before = order(Buffer.from(from.subarray(0, bytesCovered)));
  if (before.readBigUInt64BE(16) === 0n) return "skipped-placeholder";
  // n64ChecksumUpdate enforces the known-IPL3 list, whereas n64Checksum
  // alone has a fallback. Check the source against both stored words.
  let checked;
  try {
    checked = n64ChecksumUpdate(before);
  } catch (e) {
    if (/IPL3/.test(e.message)) return "skipped-unknown-ipl3";
    throw e;
  }
  if (!checked.equals(before)) return "skipped-invalid-source";
  const after = order(Buffer.from(to.subarray(0, bytesCovered)));
  const [crc1, crc2] = n64Checksum(after);
  const words = Buffer.alloc(8);
  words.writeUInt32BE(crc1);
  words.writeUInt32BE(crc2, 4);
  order(words);
  if (words.equals(from.subarray(16, 24))) return "unchanged";
  for (const [i, value] of words.entries()) {
    const offset = 16 + i;
    if (to[offset] === value) continue;
    manifest.guards?.push({ offset, before: from[offset] });
    manifest.edits.push({ offset, before: from[offset], after: value });
    to[offset] = value;
  }
  manifest.variantHash = createHash("sha256").update(to).digest("hex");
  return "repaired";
}

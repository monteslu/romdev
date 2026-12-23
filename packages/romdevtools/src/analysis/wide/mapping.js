// Resolve file spans only where the loader has one unambiguous mapping.
// Exclude zero-fill, relocation-dependent images and unbacked addresses.
export function ranges(bytes, platform) {
  if (!(bytes instanceof Uint8Array)) return [];
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (p) => b.readUInt16LE(p),
    u32 = (p) => b.readUInt32LE(p);
  if (
    platform === "ps1" &&
    b.length >= 2048 &&
    b.toString("latin1", 0, 8) === "PS-X EXE"
  ) {
    const addr = u32(0x18),
      size = u32(0x1c);
    return size && addr + size <= 2 ** 32 && size + 2048 <= b.length
      ? [{ offset: 2048, addr, size, executable: true, mem: size }]
      : [];
  }
  const machine = { ps1: 8, ps2: 8, psp: 8, dreamcast: 42 }[platform];
  if (
    !machine ||
    b.length < 52 ||
    b.toString("hex", 0, 7) !== "7f454c46010101" ||
    u16(16) !== 2 ||
    u16(18) !== machine ||
    u32(20) !== 1 ||
    u16(40) !== 52
  )
    return [];
  const table = u32(28),
    stride = u16(42),
    count = u16(44);
  if (
    table < 52 ||
    stride < 32 ||
    count > 1024 ||
    table + stride * count > b.length
  )
    return [];
  const spans = [];
  for (let i = 0; i < count; i++) {
    const p = table + stride * i;
    if (u32(p) !== 1) continue;
    const offset = u32(p + 4),
      addr = u32(p + 8),
      size = u32(p + 16),
      mem = u32(p + 20);
    if (
      size > mem ||
      (size && offset + size > b.length) ||
      addr + mem > 2 ** 32
    )
      return [];
    if (mem)
      spans.push({
        offset,
        addr,
        size,
        mem,
        executable: Boolean(u32(p + 24) & 1),
      });
  }
  return spans;
}

function lookup(bytes, platform, pos, length, key) {
  if (
    !Number.isInteger(pos) ||
    pos < 0 ||
    !Number.isInteger(length) ||
    length < 1 ||
    pos + length > 2 ** 32
  )
    return null;
  const spans = ranges(bytes, platform);
  const match = spans.find(
    (row) => pos >= row[key] && pos + length <= row[key] + row.size,
  );
  if (!match) return null;
  const delta = pos - match[key],
    offset = match.offset + delta,
    addr = match.addr + delta;
  // Also reject a different segment overlapping any byte of the proposed
  // word on either side, including a BSS that would overwrite a mapped word.
  for (const row of spans) {
    if (row === match) continue;
    if (
      row.size &&
      row.offset < offset + length &&
      row.offset + row.size > offset
    )
      return null;
    if (row.addr < addr + length && row.addr + row.mem > addr) return null;
  }
  return key === "addr" ? offset : addr;
}

export const mappedAddress = (bytes, platform, offset, length = 4) =>
  lookup(bytes, platform, offset, length, "offset");
export const mappedOffset = (bytes, platform, address, length = 4) =>
  lookup(bytes, platform, address, length, "addr");

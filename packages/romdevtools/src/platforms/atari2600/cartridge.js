// 3F has no header. Require the Stella STA $3F signature and a reset
// address in the fixed upper 2 KiB (including 6507 address mirrors).
const BANK = 2048;
export function inspect3F(bytes) {
  if (bytes.length < 4 * BANK || bytes.length % BANK) return null;
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const store = Buffer.from([0x85, 0x3f]);
  const first = data.indexOf(store);
  if (first < 0 || data.indexOf(store, first + 2) < 0) return null;
  let end = data.length;
  // Also diagnose a previously padded image without altering its bytes.
  while (end > BANK) {
    const fill = data[end - 1];
    if ((fill !== 0 && fill !== 255) || !data.subarray(end - BANK, end).every((v) => v === fill)) break;
    end -= BANK;
  }
  const reset = data.readUInt16LE(end - 4);
  if ((reset & 0x1fff) < 0x1800 || reset === 0xffff) return null;
  if (!data.subarray(end - BANK, end).includes(store)) return null;
  const size = 2 ** Math.ceil(Math.log2(data.length));
  let warning;
  if (size > 256 * 1024) {
    warning = "Atari 2600 cartridge exceeds the bundled Stella core's 256 KiB limit.";
  } else if (size !== end) {
    const org = (n) => "$" + n.toString(16);
    warning = `Atari 2600 3F: the fixed bank ends at ${end / 1024} KiB. Stella can pad this image to ${size / 1024} KiB and miss the reset vector. Put padding BEFORE the fixed bank. For a file starting at org 0 use org ${org(size - BANK)}, rorg $1800 and place the RESET/IRQ words at file offset ${org(size - 4)}.`;
  }
  if (!warning && size >= 32 * 1024) {
    // Modern Stella checks for CDF before trying 3F. Three incidental
    // markers in a table of projected positions were enough to break boot.
    let pos = -3;
    for (let count = 0; count < 3; count++) {
      pos = data.indexOf("CDF", pos + 3, "ascii");
      if (pos < 0) break;
    }
    if (pos >= 0) {
      warning = "Atari 2600 3F: three CDF markers can cause Stella to select the CDF mapper instead. Re-encode the affected data to break the accidental CDF signature.";
    }
  }
  return { mapper: "3F", bankBytes: BANK, bankCount: data.length / BANK, reset, warning };
}

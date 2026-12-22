// A split immediate never contains the contiguous float sought by a data scan.
// Require an adjacent same-register pair. Don't infer across branches or calls.
export function mipsLoad(word, p) {
  const hi = word(p);
  const reg = (hi >>> 16) & 31;
  if (hi >>> 21 !== 0x1e0 || reg === 0) return;
  const lo = word(p + 4);
  if (((lo >>> 21) & 31) !== reg || ((lo >>> 16) & 31) !== reg) return;
  const op = lo >>> 26;
  if (op !== 13 && op !== 9) return;
  const lower = op === 9 ? (lo << 16) >> 16 : lo & 65535;
  return { hi, lo, op, bits: ((hi << 16) + lower) >>> 0 };
}

export function mipsValue(word, p) {
  const pair = mipsLoad(word, p);
  if (!pair)
    throw Error(
      "Expected adjacent MIPS LUI and ORI/ADDIU with matching registers",
    );
  const tmp = Buffer.alloc(4);
  tmp.writeUInt32BE(pair.bits);
  return tmp.readFloatBE();
}

export function mipsEncoding(word, p, bits) {
  const { hi, lo, op } = mipsLoad(word, p);
  const upper = (bits + (op === 9 ? 0x8000 : 0)) >>> 16;
  const out = Buffer.alloc(8);
  out.writeUInt32BE(((hi & 0xffff0000) | upper) >>> 0);
  out.writeUInt32BE(((lo & 0xffff0000) | (bits & 65535)) >>> 0, 4);
  return out;
}

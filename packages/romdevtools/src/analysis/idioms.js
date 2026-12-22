// Recognize an uninterrupted low/high carry chain in one straight-line block.
// These observations supplement pseudocode. They do not rewrite it or infer
// types from absolute addresses, which can also point at I/O registers.
import { decodeOne } from "./recompile/decode-6502.js";

const stop = new Set(["jsr", "jmp", "brk", "rti", "rts", "bcc", "bcs", "beq", "bne", "bmi", "bpl", "bvc", "bvs"]);
const direct = new Set([0xa5, 0xad, 0x65, 0x6d, 0xe5, 0xed, 0x85, 0x8d]);
const immediate = new Set([0xa9, 0x69, 0xe9]);

function word(low, high) {
  if (immediate.has(low[0]) && immediate.has(high[0])) {
    return { constant: low[1] | (high[1] << 8) };
  }
  if (!direct.has(low[0]) || !direct.has(high[0])) return null;
  const address = low[1] | (low[2] << 8);
  return (high[1] | (high[2] << 8)) === address + 1 ? { address } : null;
}

function carryChain(block, decimal) {
  const [a, b, op, store, loadHi, opHi, storeHi] = block;
  const [flag, load] = a.mnemonic === "lda" ? [b, a] : [a, b];
  const alu = flag.mnemonic === "clc" ? "adc" : flag.mnemonic === "sec" ? "sbc" : null;
  if (!alu || op.mnemonic !== alu || opHi.mnemonic !== alu ||
      load.mnemonic !== "lda" || loadHi.mnemonic !== "lda" ||
      store.mnemonic !== "sta" || storeHi.mnemonic !== "sta") return null;
  const left = word(load.bytes, loadHi.bytes);
  const right = word(op.bytes, opHi.bytes);
  const result = word(store.bytes, storeHi.bytes);
  if (!left || !right || !result) return null;
  // The low store must not overwrite a high operand still to be read.
  if ([left, right].some(x => x.address !== undefined && x.address + 1 === result.address)) return null;
  return {
    kind: alu === "adc" ? "add16" : "sub16",
    pc: a.pc, endExclusive: storeHi.pc + storeHi.len,
    left, right, result,
    evidence: block.map(i => i.pc),
    ...(decimal === "unknown" && { assumption: "Binary arithmetic (decimal mode clear or unsupported)" }),
  };
}

/** Decode at a known CPU entry point, stopping at control flow or invalid bytes. */
export function recognize6502(bytes, cpuAddress) {
  if (!(bytes instanceof Uint8Array) || !Number.isInteger(cpuAddress) ||
      cpuAddress < 0 || cpuAddress > 0xffff) return [];
  const window = bytes.subarray(0, Math.min(256, 0x10000 - cpuAddress));
  const block = [], hints = [];
  let decimal = "unknown";
  for (let i = 0; i < window.length;) {
    const ins = decodeOne(window, i, cpuAddress + i);
    if (ins.decodeStatus !== "decoded" || stop.has(ins.mnemonic)) break;
    if (ins.mnemonic === "cld") decimal = "clear";
    if (ins.mnemonic === "sed") decimal = "set";
    if (ins.mnemonic === "plp") decimal = "unknown";
    block.push({ ...ins, pc: cpuAddress + i });
    if (block.length > 7) block.shift();
    if (block.length === 7 && decimal !== "set") {
      const hint = carryChain(block, decimal);
      if (hint) hints.push(hint);
    }
    i += ins.len;
  }
  return hints;
}

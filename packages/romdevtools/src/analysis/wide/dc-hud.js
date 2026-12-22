import { z } from "zod";
const addr = z.number().int().min(0x10000).max(0xffffa8).multipleOf(4);
export const dcHudSchema = z
  .object({
    entry: addr,
    scratch: addr,
    installFrame: z.number().int().min(1).max(3600),
  })
  .strict();

// SH-4 sprite-draw ABI. r4 points to a writable descriptor with f32 X at
// +4 and X scale at +16. This hook only supports this exact prologue.
// These little-endian SH-4 words are assembled from the fixed instructions
// below. The only relocations are the entry and return literal addresses.
export function dcHudTrial(host, spec) {
  const { entry, scratch, installFrame } = spec.hud;
  if (installFrame > spec.startFrame)
    throw Error("Install the HUD hook before the camera change");
  const ram = "system_ram";
  const code = Buffer.alloc(88);
  const words = [
    // Save PR, r4, X, width.
    0x4f22, 0x2f46, 0x5041, 0x2f06, 0x5044, 0x2f06,
    // Load 0.75 and 80, then X = 0.75 X + 80 and width *= 0.75.
    0xc710, 0xf208, 0xc710, 0xf108, 0xe004, 0xf346, 0xf322, 0xf310, 0xf437,
    0xe010, 0xf346, 0xf322, 0xf437,
    // Call the original draw, restore descriptor and PR, return.
    0xb008, 0x0009, 0x61f6, 0x62f6, 0x64f6, 0x1414, 0x1421, 0x4f26, 0x000b,
    0x0009,
    // Original function prologue, then jump back after it.
    0x2f86, 0x4f22, 0x7f84, 0x63f3, 0x7378, 0x2342, 0xd101, 0x412b, 0x0009,
  ];
  words.forEach((w, i) => code.writeUInt16LE(w, i * 2));
  code.writeUInt32LE(0x0c000000 + entry + 12, 76);
  code.writeFloatLE(0.75, 80);
  code.writeFloatLE(80, 84);
  const jump = Buffer.from("01d02b400900090000000000", "hex");
  jump.writeUInt32LE(0x0c000000 + scratch, 8);
  const spans = [
    { offset: scratch, after: code, expected: Buffer.alloc(code.length) },
    { offset: entry, after: jump, expected: code.subarray(58, 70) },
  ];
  const overlaps = (p, n, q, m) => p < q + m && q < p + n;
  if (
    overlaps(entry, 12, scratch, code.length) ||
    spans.some((s) =>
      spec.targets.some((t) => overlaps(s.offset, s.after.length, t.offset, 4)),
    )
  )
    throw Error("Overlapping Dreamcast HUD or camera locations");
  let installed = false;
  return (frame) => {
    if (frame < installFrame) return false;
    const matches = (offset, value) =>
      Buffer.from(host.readMemory(ram, offset, value.length)).equals(value);
    if (
      !spans.every((s) => matches(s.offset, installed ? s.after : s.expected))
    )
      throw Error(
        "Dreamcast HUD prologue or scratch guard failed at frame " + frame,
      );
    if (!installed) {
      for (const s of spans) {
        host.writeMemory(ram, s.offset, s.after);
        if (!matches(s.offset, s.after))
          throw Error("Dreamcast HUD write did not stick");
      }
      installed = true;
    }
    return installed;
  };
}

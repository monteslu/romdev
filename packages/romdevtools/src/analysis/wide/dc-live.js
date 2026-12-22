import { dcHudSchema, dcHudTrial } from "./dc-hud.js";
import { z } from "zod";

const ram = "system_ram";
const target = z
  .object({
    offset: z.number().int().min(0).max(0xfffffc).multipleOf(4),
    value: z.number().positive().finite(),
    kind: z.enum(["xScale", "aspect", "inverseAspect"]),
  })
  .strict();

export const dcLiveSchema = z
  .object({
    startFrame: z.number().int().min(1).max(3600),
    targets: z.array(target).min(1).max(16),
    hud: dcHudSchema.optional(),
  })
  .strict();

function encode(value) {
  const b = Buffer.alloc(4);
  b.writeFloatLE(value);
  if (!Number.isFinite(b.readFloatLE()) || b.readFloatLE() <= 0)
    throw Error("Invalid Dreamcast float32 projection");
  return b;
}

// Only for a disposable replay worker. Guard every original before any
// write, then tolerate only the selected patch or an exact game reset.
export function dcLiveTrial(host, spec) {
  const parsed = dcLiveSchema.parse(spec);
  const { startFrame, targets } = parsed;
  if (
    host.status?.platform !== "dreamcast" ||
    host.regionSize(ram) !== 0x1000000
  )
    throw Error("Expected Dreamcast with 16 MiB of readable system_ram");
  const offsets = new Set();
  const edits = targets.map(({ offset, value, kind }) => {
    if (offsets.has(offset)) throw Error("Duplicate Dreamcast target");
    offsets.add(offset);
    if (
      kind !== "xScale" &&
      Math.abs(value - (kind === "aspect" ? 4 / 3 : 3 / 4)) > 0.001
    )
      throw Error("Expected a 4:3 projection ratio");
    const before = encode(value);
    const after = encode(
      before.readFloatLE() * (kind === "aspect" ? 4 / 3 : 3 / 4),
    );
    if (before.equals(after))
      throw Error("Dreamcast projection change loses precision");
    return {
      offset,
      before,
      after,
      read: () => Buffer.from(host.readMemory(ram, offset, 4)),
    };
  });
  let writes = 0;
  const hud = parsed.hud ? dcHudTrial(host, parsed) : null;
  return (frame) => {
    const installed = hud?.(frame);
    if (frame < startFrame) return { writes, active: false };
    const pending = edits.filter((e) => {
      const current = e.read();
      if (current.equals(e.before)) return true;
      if (writes > 0 && current.equals(e.after)) return false;
      throw Error(
        "Dreamcast guard failed at frame " +
          frame +
          " offset " +
          e.offset +
          " expected " +
          e.before.readFloatLE() +
          " actual " +
          current.readFloatLE(),
      );
    });
    for (const e of pending) {
      host.writeMemory(ram, e.offset, e.after);
      if (!e.read().equals(e.after))
        throw Error("Dreamcast RAM write did not stick at " + e.offset);
      writes++;
    }
    return {
      writes,
      active: true,
      ...(hud ? { hudInstalled: installed } : {}),
    };
  };
}

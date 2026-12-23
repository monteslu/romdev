import { z } from "zod";
const name = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/);
export const traceSpec = z
  .strictObject({
    hz: z.number().min(1).max(240),
    fields: z
      .array(
        z.strictObject({
          name,
          address: z.number().int().min(0).max(0x1fffffc).multipleOf(4),
          type: z.enum(["u32", "i32", "f32"]),
        }),
      )
      .min(1)
      .max(16),
  })
  .refine(
    (s) => new Set(s.fields.map((f) => f.name)).size === s.fields.length,
    "Duplicate field",
  );
const trace = z.strictObject({
  hz: z.number().min(1).max(240),
  inputHash: z.string().regex(/^[0-9a-f]{64}$/),
  samples: z
    .array(
      z.strictObject({
        image: z.string().min(1).max(128),
        values: z.record(name, z.number()),
      }),
    )
    .min(2)
    .max(9000),
});
const spec = z.strictObject({
  action: z.literal("compare"),
  before: trace,
  after: trace,
  targets: z.tuple([z.number().positive(), z.number().positive()]),
  fpsTolerance: z.number().min(0).default(1),
  tolerance: z.record(name, z.number().min(0)),
});
export function compare(plan) {
  const { before, after, targets, fpsTolerance, tolerance } = spec.parse(plan);
  const n = before.samples.length;
  if (
    n !== after.samples.length ||
    before.hz !== after.hz ||
    before.inputHash !== after.inputHash
  )
    throw Error("Match input timeline, sample count and refresh rate");
  if (!Object.keys(tolerance).length)
    throw Error("Supply physics field tolerances");
  if (targets.some((t) => t > before.hz))
    throw Error("Target exceeds trace sample rate");
  const reasons = [];
  const cadence = [before, after].map(({ samples, hz }, index) => {
    let changes = 0,
      held = 1,
      longestHold = 1;
    for (let i = 1; i < n; i++) {
      if (samples[i].image !== samples[i - 1].image) {
        changes++;
        held = 1;
      } else longestHold = Math.max(longestHold, ++held);
    }
    const fps = (changes * hz) / (n - 1);
    if (!changes || Math.abs(fps - targets[index]) > fpsTolerance)
      reasons.push((index ? "after" : "before") + " cadence");
    return { fps, changes, longestHold };
  });
  const fields = Object.entries(tolerance).map(([field, limit]) => {
    let maxDelta = 0,
      firstFailure = null,
      active = false;
    for (let i = 0; i < n; i++) {
      const a = before.samples[i].values[field],
        b = after.samples[i].values[field];
      if (!Number.isFinite(a) || !Number.isFinite(b))
        throw Error("Missing physics sample " + field + " at " + (i + 1));
      if (a !== before.samples[0].values[field]) active = true;
      const d = Math.abs(a - b);
      maxDelta = Math.max(maxDelta, d);
      if (d > limit && !firstFailure)
        firstFailure = { frame: i + 1, before: a, after: b };
    }
    if (firstFailure) reasons.push(field + " drift");
    const travel = [before, after].map(
      (t) => t.samples[n - 1].values[field] - t.samples[0].values[field],
    );
    const endDelta = Math.abs(
      before.samples[n - 1].values[field] - after.samples[n - 1].values[field],
    );
    return { field, maxDelta, endDelta, travel, firstFailure, active };
  });
  if (!fields.some((f) => f.active)) reasons.push("No baseline motion");
  return { passed: !reasons.length, reasons, frames: n, cadence, fields };
}

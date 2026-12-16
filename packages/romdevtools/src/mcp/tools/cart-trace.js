import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { fieldValue, parseStopWhen, stopWhenHit } from "./step-fields.js";

// A trailing star expands descriptors, never the values of unrelated fields.
export function selectFields(host, selectors) {
  const names = new Set();
  let table;
  for (const pattern of selectors) {
    if (!pattern.endsWith("*")) {
      names.add(pattern);
      continue;
    }
    table ??= host.readDebugState?.() ?? [];
    const matches = table.filter((f) => f.name.startsWith(pattern.slice(0, -1)));
    if (!matches.length) throw Error("No debug fields match " + pattern);
    for (const f of matches) names.add(f.name);
  }
  return [...names];
}

function snapshot(host, names) {
  return Object.fromEntries(names.map((name) => [name, fieldValue(host, name)]));
}

export function changes(previous, current) {
  return Object.fromEntries(
    Object.entries(current).filter(([k, v]) => !Object.hasOwn(previous, k) || !isDeepStrictEqual(previous[k], v)),
  );
}

const baselines = new WeakMap();
export function debugSnapshot(host, selectors, changedOnly) {
  const names = selectFields(host, selectors);
  const values = snapshot(host, names);
  const key = host.cart ?? host;
  const prev = baselines.get(key);
  const baseline = !prev || !isDeepStrictEqual(prev.names, names);
  if (Buffer.byteLength(JSON.stringify(values)) > 4194304)
    throw Error("Snapshot exceeds 4 MiB. Select fewer fields.");
  baselines.set(key, { names, values });
  return {
    hasDebugState: true,
    frame: host.status.frameCount,
    baseline,
    count: names.length,
    values: changedOnly && !baseline ? changes(prev.values, values) : values,
  };
}

export function traceSchema(z) {
  const frame = z.number().int().nonnegative();
  const condition = z.object({
    field: z.string(),
    index: frame.optional(),
    equals: z.union([z.number(), z.string(), z.boolean()]).optional(),
    atLeast: z.number().optional(),
    atMost: z.number().optional(),
  });
  return z
    .object({
      fields: z.array(z.string().min(1)).max(256).optional(),
      assertions: z
        .array(condition.extend({ frame: frame.optional() }).strict())
        .max(256)
        .optional(),
      until: z
        .union([
          condition.strict(),
          z.object({ mark: frame }).strict(),
          z.object({ log: z.string().min(1) }).strict(),
        ])
        .optional(),
      events: z.boolean().optional(),
      syncGpu: z.boolean().optional(),
      timingFields: z
        .object({ simulationMs: z.string().optional(), renderMs: z.string().optional() })
        .strict()
        .optional(),
      region: z.object({ x: frame, y: frame, w: frame.positive(), h: frame.positive() }).strict().optional(),
    })
    .strict()
    .optional()
    .describe(
      "sequence: per-frame field deltas (prefix*), assertions [{frame?,field,equals|atLeast|atMost}], until {mark|log} or field condition, events, region pixel hashes, timingFields. Frame 0 is initial. See WASMCART replay guide.",
    );
}

function regionHash(host, { x, y, w, h }) {
  const { width, height, rgba } = host.screenshotRgba();
  if (x + w > width || y + h > height) throw Error("trace region outside framebuffer");
  const hash = createHash("sha256");
  for (let j = y; j < y + h; j++) hash.update(rgba.subarray(4 * (j * width + x), 4 * (j * width + x + w)));
  return hash.digest("hex");
}

// Called after every actual frame, including frames consumed by debug replies.
export function cartTrace(host, options, total) {
  if (!options) return null;
  if (!Number.isInteger(total) || total > 36000) throw Error("trace supports at most 36000 frames");
  // Some cart debug fields are registered during the first update. Keep
  // history indexed by tick without inventing a pre-initialization sample.
  const deferred = host.awaitingFirstFrame;
  let names = deferred ? null : selectFields(host, options.fields ?? []);
  const assertions = (options.assertions ?? []).map((a) => {
    if (deferred && a.frame === 0) throw Error("Deferred replay assertions start at frame 1");
    if (a.frame > total) throw Error("assertion beyond sequence");
    return { frame: a.frame, condition: parseStopWhen(a, "trace") };
  });
  const until = options.until;
  const field = until?.field != null && parseStopWhen(until, "trace");
  const drain = options.events || (until && !field);
  if (drain && !host.getCapabilities?.().hasDebugEvents) throw Error("trace needs cart debug events");
  let previous = {},
    bytes = 0,
    pos = 0;
  const timing = { stepMs: 0, captureMs: 0 };
  const result = { history: [], timing };
  function sample() {
    names ??= selectFields(host, options.fields ?? []);
    const values = snapshot(host, names);
    const row = { frame: pos, fields: changes(previous, values) };
    previous = values;
    if (options.region) {
      const start = performance.now();
      row.regionHash = regionHash(host, options.region);
      timing.captureMs += performance.now() - start;
    }
    if (drain) {
      const { log, marks } = host.drainDebugEvents();
      if (log.length || marks.length) row.events = { log, marks };
      if (
        (until?.mark != null && marks.some((m) => m.id === until.mark)) ||
        (until?.log && log.some((l) => l.text.includes(until.log)))
      )
        result.hit = { frame: pos, ...until };
    }
    if (field && stopWhenHit(host, field).hit) result.hit = { frame: pos, ...until };
    for (const a of assertions) {
      if (a.frame != null && a.frame !== pos) continue;
      const { hit, value } = stopWhenHit(host, a.condition);
      if (!hit) {
        result.failure = { frame: pos, ...a.condition, expected: a.condition.target, actual: value };
        break;
      }
    }
    bytes += Buffer.byteLength(JSON.stringify(row));
    if (bytes > 4194304) throw Error("Trace exceeds 4 MiB. Select fewer fields or shorten the range.");
    result.history.push(row);
  }
  if (deferred) result.history.push({ frame: 0, fields: {} });
  else sample();
  return {
    timing,
    get stopped() {
      return result.failure ?? result.hit;
    },
    async step() {
      const start = performance.now();
      const ran = options.syncGpu && host.profileStep ? await host.profileStep(timing) : await host.stepFrames(1);
      timing.stepMs += performance.now() - start;
      if (!ran) throw Error("Trace could not advance. Is the cart paused?");
      pos++;
      for (const [part, name] of Object.entries(options.timingFields ?? {})) {
        const ms = fieldValue(host, name);
        if (!Number.isFinite(ms) || ms < 0) throw Error("Invalid millisecond field " + name);
        timing[part] = (timing[part] ?? 0) + ms;
      }
      sample();
      return ran;
    },
    finish() {
      if (until && !result.hit && !result.failure)
        result.failure = { frame: pos, until, reason: "condition not reached" };
      const missed = assertions.find((a) => a.frame > pos);
      if (missed && !result.failure)
        result.failure = { frame: pos, reason: "assertion not reached", scheduled: missed.frame };
      result.passed = !result.failure;
      return result;
    },
  };
}

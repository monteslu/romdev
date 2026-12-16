// Checkpoints are reproducible input prefixes plus observed field deltas.
// Never copy a live wasm heap over another build's pointers or GPU objects.
import { isDeepStrictEqual } from "node:util";
import { availableParallelism, freemem } from "node:os";

export function stateAt(history, frame) {
  if (!Number.isInteger(frame) || !history[frame] || history[frame].frame !== frame)
    throw Error("Frame outside recorded history");
  const state = Object.create(null);
  for (let i = 0; i <= frame; i++) Object.assign(state, history[i].fields);
  return { ...history[frame], fields: { ...state } };
}

export function divergence(a, b, through = Math.max(a.length, b.length) - 1) {
  const left = Object.create(null),
    right = Object.create(null);
  for (let frame = 0; frame <= through; frame++) {
    const x = a[frame],
      y = b[frame];
    if (!x || !y || x.frame !== frame || y.frame !== frame)
      return { frame, field: "$frame", expected: x?.frame, actual: y?.frame };
    Object.assign(left, x.fields);
    Object.assign(right, y.fields);
    for (const field of new Set([...Object.keys(x.fields), ...Object.keys(y.fields)])) {
      if (!isDeepStrictEqual(left[field], right[field]))
        return { frame, field, expected: left[field], actual: right[field] };
    }
    if (x.regionHash !== y.regionHash)
      return { frame, field: "$region", expected: x.regionHash, actual: y.regionHash };
  }
  return null;
}

export function branch(plan, frame, tail = []) {
  let remaining = frame;
  if (!Number.isSafeInteger(frame) || frame < 0) throw Error("Invalid checkpoint");
  const steps = [];
  for (const step of plan.steps) {
    if (!remaining) break;
    const frames = Math.min(step.frames, remaining);
    steps.push({ ...step, frames });
    remaining -= frames;
  }
  if (remaining) throw Error("Checkpoint beyond replay");
  steps.push(...tail);
  const trace = {
    ...plan.trace,
    assertions: plan.trace.assertions?.filter((a) => a.frame == null || a.frame <= frame),
  };
  delete trace.until;
  return {
    ...plan,
    steps: steps.length ? steps : [{ frames: 0 }],
    trace,
    looks: plan.looks?.filter((l) => l.frame < frame),
    review: undefined,
  };
}

// Keep time and commands fixed. Delta-debug the non-neutral input windows,
// then shorten the retained windows. Test only the original failed predicate.
export async function minimize(plan, fails, limit = 32) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 128) throw Error("Trial limit must be 1..128");
  let steps = plan.steps,
    trials = 0;
  const neutral = (s) => ({ frames: s.frames });
  for (let size = 2 ** Math.floor(Math.log2(steps.length)); size >= 1 && trials < limit; size /= 2) {
    for (let i = 0; i < steps.length && trials < limit; i += size) {
      if (!steps.slice(i, i + size).some((s) => s.input || s.keys)) continue;
      const candidate = steps.map((s, j) => (j >= i && j < i + size ? neutral(s) : s));
      trials++;
      if (await fails({ ...plan, steps: candidate })) steps = candidate;
    }
  }
  for (let i = steps.length - 1; i >= 0 && trials < limit; i--) {
    if (!(steps[i].input || steps[i].keys)) continue;
    let lo = 1,
      hi = steps[i].frames;
    while (lo < hi && trials < limit) {
      const mid = Math.floor((lo + hi) / 2);
      const candidate = steps.slice();
      candidate.splice(i, 1, { ...steps[i], frames: mid }, { frames: steps[i].frames - mid });
      trials++;
      if (await fails({ ...plan, steps: candidate })) {
        hi = mid;
        steps = candidate;
      } else lo = mid + 1;
    }
  }
  return { plan: { ...plan, steps }, trials };
}

export function jobLimit(requested = 1, available = freemem(), cpus = availableParallelism()) {
  if (!Number.isInteger(requested) || requested < 1) throw Error("jobs must be a positive integer");
  const slots = Math.floor((available - 2 ** 30) / 2 ** 31);
  if (slots < 1) throw Error("Insufficient memory for replay (need 3 GiB available)");
  return Math.min(slots, cpus, requested, 4);
}

export async function parallel(items, jobs, run) {
  const out = [];
  let next = 0,
    failure;
  async function worker() {
    while (!failure && next < items.length) {
      const i = next++;
      try {
        out[i] = await run(items[i], i);
      } catch (error) {
        failure = error;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(items.length, jobLimit(jobs)) }, worker));
  if (failure) throw failure;
  return out;
}

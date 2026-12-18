// Strict comparison of complete input scripts. Stream evidence to disk and
// retain just one frame plus the optional executed-PC set in memory.
import { createHash } from "node:crypto";
import { open, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { AudioCapture } from "./audio-verify.js";
import {
  BY_NAME_CART_MAP,
  ScheduleDriver,
  compareFields,
  disposeHost,
  parseInputSchedule,
  readRegionPair,
  resolveAlignment,
  resolveOrigin,
  shiftSchedule,
  wantsSearch,
} from "./verify-recompile.js";

function hash(...chunks) {
  const h = createHash("sha256");
  for (const chunk of chunks) h.update(chunk);
  return h.digest("hex");
}
function picture(pic, w, h, x = 0, y = 0) {
  const pixels = Buffer.allocUnsafe(w * h * 3);
  let dst = 0;
  for (let row = 0; row < h; row++) {
    let src = ((y + row) * pic.width + x) * 4;
    for (let i = 0; i < w; i++, src += 4) {
      pixels[dst++] = pic.rgba[src];
      pixels[dst++] = pic.rgba[src + 1];
      pixels[dst++] = pic.rgba[src + 2];
    }
  }
  return hash(w + "x" + h + ":", pixels);
}
function statePair(ctx, cart, ref) {
  const data = { ref: [], cart: [] };
  for (const [name, spec] of Object.entries(ctx.layout.regions ?? {})) {
    if (spec.compare === false) continue;
    const pair = readRegionPair(cart, ref, spec);
    for (const side of ["ref", "cart"]) data[side].push(JSON.stringify([name, spec.length]), pair[side]);
  }
  const fields = compareFields(cart, ref, ctx.platform, ctx.layout.fields ?? {});
  for (const [name, f] of Object.entries(fields)) {
    if (f.error) throw Error(name + ": " + f.error);
    const mask = ctx.layout.fields[name].mask ?? 0xffffffff;
    for (const side of ["ref", "cart"]) data[side].push(JSON.stringify([name, (f[side] & mask) >>> 0]));
  }
  if (!data.ref.length) throw Error("Scenarios require comparable layout regions or fields");
  return { cart: hash(...data.cart), ref: hash(...data.ref), fields };
}
async function run(ctx, args, scenario, ref, cart, output, pcs) {
  const { layout } = ctx;
  const { offset } = resolveAlignment(cart, ref, layout, args.cartFrameOffset);
  if (wantsSearch(layout, args.cartFrameOffset))
    throw Error("Use findDiverge to choose a numeric cartFrameOffset for scenarios");
  const first = Math.max(1, 1 - offset);
  if (first > scenario.frames) throw Error("No aligned frames in " + scenario.name);
  const script = parseInputSchedule(scenario.input);
  const reference = new ScheduleDriver(ref, script);
  const candidate = new ScheduleDriver(
    cart,
    shiftSchedule(script, offset),
    args.cartButtonMap ?? (layout.buttons === "byName" ? BY_NAME_CART_MAP : null),
  );
  if (args.staticCoverage) {
    const { lo, hi } = args.staticCoverage;
    if (!ref.pcBitmapSupported?.()) throw Error("Reference core has no PC bitmap");
    reference.step = (frames) => {
      const bits = ref.logPCBitmap(lo, hi, frames);
      if (!bits.exact) throw Error("Reference PC bitmap lacks instruction precision");
      for (const pc of bits.pcs) pcs.add(pc >>> 0);
    };
  }
  const source = args.audioStream ?? layout.audio?.reference ?? "output";
  await reference.to(first - 1);
  await candidate.to(first - 1 + offset);
  const captures = [
    new AudioCapture(ref, { source: source === "output" ? source : { region: source }, keep: false }),
    new AudioCapture(cart, { source: "output", keep: false }),
  ];
  let initial,
    changed = false,
    audible = false,
    fields;
  const summary = { name: scenario.name, firstFrame: first, offset, framesCompared: 0 };
  for (let frame = first; frame <= scenario.frames; frame++) {
    await reference.to(frame);
    await candidate.to(frame + offset);
    const samples = captures.map((capture, i) => {
      const s = capture.onFrame(frame + (i ? offset : 0));
      if (!s || capture.errors.length || capture.dropped)
        throw Error(capture.errors[0] ?? "Audio samples unavailable or dropped");
      return s;
    });
    if (!audible) audible = samples[0].some((v) => v !== 0);
    const state = statePair(ctx, cart, ref);
    fields = state.fields;
    initial ??= state.ref;
    if (state.ref !== initial) changed = true;
    const r = ref.screenshotRgba(),
      c = cart.screenshotRgba();
    const { x, y } = resolveOrigin(c, r, layout.screen?.origin);
    const audio = (i) => hash(captures[i].channels + ":" + captures[i].format + ":", samples[i]);
    const expected = { state: state.ref, picture: picture(r, r.width, r.height), sound: audio(0) };
    const actual = { state: state.cart, picture: picture(c, r.width, r.height, x, y), sound: audio(1) };
    summary.framesCompared++;
    const channel = Object.keys(expected).find((k) => expected[k] !== actual[k]);
    if (output)
      await output.write(JSON.stringify({ frame, expected, ...(channel ? { actual } : {}) }) + "\n");
    if (channel)
      return {
        ...summary,
        failure: { frame, channel, expected: expected[channel], actual: actual[channel] },
      };
  }
  for (const [field, expected] of Object.entries(scenario.end ?? {})) {
    const actual = fields[field]?.ref;
    if (actual !== expected)
      return {
        ...summary,
        failure: { frame: scenario.frames, channel: "end", field, expected, actual: actual ?? null },
      };
  }
  return { ...summary, changed, audible };
}
export async function verifyScenarios(ctx, args) {
  if (args.auto || args.atFrames || args.input != null || args.audio === false)
    throw Error("Use scenarios with their own input and frame counts, including audio");
  if (args.staticCoverage) {
    const { lo, hi, addresses } = args.staticCoverage;
    if (hi <= lo || hi - lo > 0x1000000 || addresses.some((pc) => pc < lo || pc >= hi))
      throw Error("Invalid staticCoverage window or addresses");
  }
  if (args.outputDir) await mkdir(args.outputDir, { recursive: true });
  const scenarios = [],
    pcs = new Set();
  for (const scenario of args.scenarios) {
    let ref, cart, file;
    try {
      const path = args.outputDir && join(args.outputDir, "scenario-" + scenarios.length + ".jsonl");
      if (path) file = await open(path, "wx");
      ref = await ctx.openRef();
      cart = await ctx.openCart();
      const report = await run(ctx, args, scenario, ref, cart, file, pcs);
      scenarios.push({ ...report, path });
      if (report.failure) break;
    } finally {
      disposeHost(cart);
      disposeHost(ref);
      await file?.close();
    }
  }
  let coverage;
  if (args.staticCoverage) {
    const known = new Set(args.staticCoverage.addresses);
    const missing = [...pcs].filter((pc) => !known.has(pc));
    coverage = {
      executed: pcs.size,
      found: pcs.size - missing.length,
      missing: missing.length,
      firstMissing: missing.slice(0, 32),
    };
  }
  const failed = scenarios.some((s) => s.failure) || coverage?.missing;
  const idle = scenarios.some((s) => !s.changed || !s.audible) || (coverage && !coverage.executed);
  const verdict = failed ? "FAIL" : idle ? "INCONCLUSIVE" : "PASS";
  return {
    op: "verifyRecompile",
    verdict,
    verified: verdict === "PASS",
    scenarios,
    coverage,
    scope:
      "Only aligned frames, selected state, RGB and audio in these scenarios. Silent or unchanged runs are inconclusive.",
  };
}

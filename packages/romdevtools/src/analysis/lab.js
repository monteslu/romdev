// Bounded counterfactual trials. Every image boots in a new disposable process.
// In particular, never restore an original cart's mapper state into a variant.
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { layout, lookupSite, redirect } from "../cheats/redirect.js";
import { resolveCore } from "../cores/registry.js";
import { readBounded, trial } from "../cheats/discover.js";

const hash = (b) => createHash("sha256").update(b).digest("hex");
const offset = z.number().int().min(0).max(8388607);
const byte = offset.max(255);
const buttons = z
  .object(
    Object.fromEntries(
      "a b x y start select up down left right l r"
        .split(" ")
        .map((k) => [k, z.boolean().optional()]),
    ),
  )
  .strict();
const sequence = z
  .array(
    z
      .object({
        frames: offset.min(1).max(1800),
        input: z
          .object({ ports: z.array(buttons).min(1).max(2) })
          .strict()
          .default({ ports: [{}] }),
      })
      .strict(),
  )
  .max(64);
const edit = z.object({ offset, before: byte, after: byte }).strict();
export const labPlan = z
  .object({
    warmup: sequence.default([{ frames: 90, input: { ports: [{}] } }]),
    steps: sequence.min(1),
    control: sequence.min(1).optional(),
    watch: z.array(offset).min(1).max(32).optional(),
    start: offset.default(0),
    size: offset.min(1).max(65536).default(8192),
    candidates: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(64),
            edits: z.array(edit).min(1).max(32),
          })
          .strict(),
      )
      .max(12)
      .default([]),
    redirect: z
      .object({
        address: z.number().int().min(0).max(0xffffff).optional(),
        targets: z.array(offset).min(1).max(32).optional(),
        bank: offset.min(1).optional(),
        mapping: z.enum(["lorom", "hirom"]).optional(),
        limit: offset.min(1).max(12).default(12),
      })
      .strict()
      .optional(),
    sweep: z
      .object({ offset, before: byte, values: z.array(byte).min(1).max(12) })
      .strict()
      .optional(),
    expect: z
      .array(z.object({ frame: offset.min(1), offset, value: byte }).strict())
      .max(32)
      .default([]),
    export: z.boolean().default(false),
    saveVariant: z.boolean().default(false),
    video: z.boolean().default(false),
  })
  .strict();
const duration = (seq) => seq.reduce((n, s) => n + s.frames, 0);

// Sample only executed read sites and use the same operand and bank rules as
// discover. Patch physical bytes rather than relying on a mapper-wide cheat.
async function generateRedirects(plan, platform, bytes, run, report) {
  const { address, bank, mapping, targets, limit } = plan.redirect;
  if (plan.candidates.length || plan.sweep)
    throw Error("Use redirect separately from candidates and sweep");
  const gb = platform === "gb" || platform === "gbc";
  if (mapping && platform !== "snes") throw Error("mapping is SNES-only");
  if (bank !== undefined && (!gb || bank * 16384 >= bytes.length))
    throw Error("Invalid GB ROM bank");
  if (
    gb &&
    bytes.length > 32768 &&
    !bank &&
    (address === undefined || address >= 16384)
  )
    throw Error("Supply the active switchable ROM bank");
  const map = layout(platform, bytes, mapping);
  if (
    address !== undefined &&
    !lookupSite(platform, bytes, map, address, bank ?? 1)
  )
    throw Error(
      "No supported lookup at that CPU address. Check bank and mapping.",
    );
  const end = map.ramBase + map.ramSize;
  if (targets?.some((t) => t < map.ramBase || t >= end))
    throw Error("Target outside supported CPU work RAM");
  const { sites, changed, lost } = await run({
    bytes,
    map,
    bank,
    pinned: address,
    scan: true,
    warmup: plan.warmup,
    steps: plan.steps,
    watch: [],
    codes: [],
  });
  const pool = [...new Set(targets ?? changed)];
  if (!sites.length)
    throw Error("No executed lookup found. Adjust steps, address or bank.");
  if (!pool.length)
    throw Error("No changing work RAM. Provide explicit redirect.targets.");
  report.redirect = {
    sites: sites.slice(0, 12),
    siteCount: sites.length,
    targets: pool.slice(0, 12),
    targetCount: pool.length,
    inferred: !targets,
    traceLost: lost,
    mapping: map.mapping,
  };
  const candidates = [];
  for (const value of pool)
    for (const site of sites) {
      const index = site.index ?? 0;
      const target = targets ? value : value - index;
      if (target < map.ramBase || target + index >= end) continue;
      const result = redirect(platform, map, site, target, 3);
      if (!result) continue;
      const edits = result.patches.map((p) => ({
        offset: site.offset + p.address - site.address,
        before: p.original,
        after: p.value,
      }));
      candidates.push({
        name: "redirect-" + (candidates.length + 1),
        site,
        target,
        edits,
      });
      if (candidates.length === limit) return candidates;
    }
  if (!candidates.length)
    throw Error(
      "No eligible RAM redirect. Check the observed index and target range.",
    );
  return candidates;
}

function expand(plan, original) {
  const candidates = [...plan.candidates];
  if (plan.sweep) {
    const { offset, before, values } = plan.sweep;
    for (const after of values)
      candidates.push({
        name: "sweep-" + after,
        edits: [{ offset, before, after }],
      });
  }
  if (!candidates.length || candidates.length > 12)
    throw Error("Supply 1–12 candidates including sweep values");
  const seen = new Set();
  for (const { name, edits } of candidates) {
    if (seen.has(name)) throw Error("Duplicate candidate name " + name);
    seen.add(name);
    const offsets = new Set();
    for (const { offset, before, after } of edits) {
      if (offsets.has(offset) || before === after)
        throw Error("Duplicate offset or unchanged edit at " + offset);
      if (original[offset] !== before)
        throw Error("Original byte mismatch at file offset " + offset);
      offsets.add(offset);
    }
  }
  return candidates;
}
function apply(original, edits) {
  const variant = Buffer.from(original);
  for (const { offset, after } of edits) variant[offset] = after;
  return variant;
}

// Literal IPS records only. Merge adjacent edits and include one preceding
// byte when a record would otherwise begin with the reserved EOF marker.
export function ips(original, variant, edits) {
  const records = [];
  for (const { offset } of [...edits].sort((a, b) => a.offset - b.offset)) {
    if (records.at(-1)?.end === offset) records.at(-1).end++;
    else
      records.push({
        start: offset === 0x454f46 ? offset - 1 : offset,
        end: offset + 1,
      });
  }
  const chunks = [Buffer.from("PATCH")];
  for (const { start, end } of records) {
    const header = Buffer.alloc(5);
    header.writeUIntBE(start, 0, 3);
    header.writeUInt16BE(end - start, 3);
    chunks.push(header, variant.subarray(start, end));
  }
  chunks.push(Buffer.from("EOF"));
  const patch = Buffer.concat(chunks);
  const restored = Buffer.from(original);
  let pos = 5;
  while (patch.toString("latin1", pos, pos + 3) !== "EOF") {
    const at = patch.readUIntBE(pos, 3),
      length = patch.readUInt16BE(pos + 3);
    pos += 5;
    restored.set(patch.subarray(pos, pos + length), at);
    pos += length;
  }
  if (pos + 3 !== patch.length || !restored.equals(variant))
    throw Error("IPS reproduction mismatch");
  return patch;
}

function compare(a, b, watch) {
  const changes = [];
  for (const [i, offset] of watch.entries()) {
    let first;
    for (const [j, row] of a.entries()) {
      if (row.values[i] === b[j].values[i]) continue;
      first ??= {
        offset,
        frame: j + 1,
        before: row.values[i],
        after: b[j].values[i],
        frames: 0,
      };
      first.frames++;
    }
    if (first) changes.push(first);
  }
  return changes.sort((a, b) => a.frame - b.frame);
}
let busy = false;
export async function lab({ path, platform, plan, outputDir }) {
  if (busy) throw Error("Another lab is running");
  if (
    !path ||
    !outputDir ||
    !["nes", "gb", "gbc", "snes", "sms", "gg", "gba", "genesis"].includes(
      platform,
    )
  )
    throw Error(
      "Lab needs path, new outputDir and platform nes, gb, gbc, snes, sms, gg, gba or genesis",
    );
  busy = true;
  try {
    return await experiment(
      path,
      platform,
      labPlan.parse(plan),
      resolve(outputDir),
    );
  } finally {
    busy = false;
  }
}

async function experiment(path, platform, plan, outputDir) {
  const count = duration(plan.steps);
  const control = plan.control ?? [{ frames: count, input: { ports: [{}] } }];
  if (
    duration(control) !== count ||
    count > 600 ||
    duration(plan.warmup) > 1800
  )
    throw Error(
      "steps and control must have equal duration up to 600 frames. Warmup limit 1800.",
    );
  if (!plan.watch && plan.size * count > 8388608)
    throw Error("Discovery size × frames exceeds 8 MiB");
  if (plan.saveVariant && !plan.expect.length)
    throw Error("Saving a variant requires expect assertions");
  if (plan.export && !plan.expect.length)
    throw Error("IPS export requires expect assertions");
  const original = await readBounded(path, 8388608);

  const core = resolveCore(platform);
  if (!core) throw Error("No bundled emulator for " + platform);
  const deadline = Date.now() + 120000;
  const run = (job) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw Error("Lab time limit reached");
    return trial({ core, platform, ...job }, Math.min(remaining, 15000));
  };
  const report = {
    platform,
    sourceHash: hash(original),
    coreHash: hash(await readBounded(core.wasmPath, 67108864)),
    verified: false,
    reportPath: resolve(outputDir, "report.json"),
    results: [],
  };
  const candidates = expand(
    plan.redirect
      ? {
          candidates: await generateRedirects(
            plan,
            platform,
            original,
            run,
            report,
          ),
        }
      : plan,
    original,
  );
  let watch = plan.watch;
  if (!watch) {
    const { changedOffsets, changes } = await run({
      bytes: original,
      study: {
        warmup: plan.warmup,
        control,
        variant: plan.steps,
        registers: [],
        watch: [],
        start: plan.start,
        size: plan.size,
        cpuBase: null,
      },
    });
    const top = changes
      .sort((a, b) => b.differingFrames - a.differingFrames)
      .slice(0, 16);
    report.discovery = { changedOffsets, considered: changes.length, top };
    watch = [
      ...new Set([
        ...plan.expect.map((e) => e.offset),
        ...top.map((c) => c.offset),
      ]),
    ].slice(0, 32);
    if (!watch.length)
      throw Error(
        "No input-sensitive RAM in scan. Specify watch or change control inputs.",
      );
  }
  if (
    new Set(watch).size !== watch.length ||
    plan.expect.some((e) => e.frame > count || !watch.includes(e.offset))
  )
    throw Error(
      "Use unique watch offsets and in-range assertions on watched bytes",
    );
  report.watch = watch;
  const play = (bytes, steps, clipStart) =>
    run({ bytes, steps, watch, clipStart, warmup: plan.warmup, codes: [] });
  const active = await play(original, plan.steps),
    passive = await play(original, control);
  report.baseline = plan.expect.map(({ frame, offset, value }) => ({
    frame,
    offset,
    expected: value,
    actual: active.frames[frame - 1].values[watch.indexOf(offset)],
  }));
  await mkdir(dirname(outputDir), { recursive: true });
  await mkdir(outputDir);
  let best;
  for (const candidate of candidates) {
    const { edits } = candidate;
    const variant = apply(original, edits);
    const row = { ...candidate, variantHash: hash(variant), eligible: false };
    report.results.push(row);
    try {
      const test = await play(variant, plan.steps),
        guard = await play(variant, control);
      row.effects = compare(active.frames, test.frames, watch);
      row.controlFailure = compare(passive.frames, guard.frames, watch)[0];
      row.firstFrame = row.effects[0]?.frame;
      row.failures = [];
      let demonstrated = false;
      for (const { frame, offset, value } of plan.expect) {
        const i = watch.indexOf(offset);
        const actual = test.frames[frame - 1].values[i];
        if (actual !== value)
          row.failures.push({ frame, offset, expected: value, actual });
        else if (active.frames[frame - 1].values[i] !== value)
          demonstrated = true;
      }
      if (plan.expect.length && !row.failures.length && !demonstrated)
        row.reason = "Every expectation was already satisfied by the original.";
      row.changedFrames = row.effects.reduce((sum, e) => sum + e.frames, 0);
      row.eligible =
        !!row.firstFrame &&
        !row.controlFailure &&
        !row.failures.length &&
        (!plan.expect.length || demonstrated);
      if (row.eligible && (!best || row.changedFrames > best.row.changedFrames))
        best = { row, test, guard };
    } catch (e) {
      row.error = e.message;
    }
  }
  report.results.sort(
    (a, b) =>
      Number(b.eligible) - Number(a.eligible) ||
      (b.changedFrames ?? 0) - (a.changedFrames ?? 0),
  );
  if (best) {
    const { row, test, guard } = best;
    const variant = apply(original, row.edits);
    const startFrame = plan.video
      ? Math.max(1, row.firstFrame - 12)
      : undefined;
    try {
      const before = await play(original, plan.steps, startFrame),
        after = await play(variant, plan.steps, startFrame);
      for (const [side, a, b] of [
        ["original", active, before],
        ["candidate", test, after],
        ["original control", passive, await play(original, control)],
        ["candidate control", guard, await play(variant, control)],
      ]) {
        const mismatch = a.frames.findIndex(
          (row, i) => !isDeepStrictEqual(row, b.frames[i]),
        );
        if (mismatch >= 0)
          throw Error(
            "Replay diverged on " + side + " at frame " + (mismatch + 1),
          );
      }
      report.verified = true;
      report.winner = row.name;
      if (plan.export) {
        const patch = ips(original, variant, row.edits),
          patchPath = resolve(outputDir, "winner.ips");
        await writeFile(patchPath, patch, { flag: "wx" });
        report.patch = {
          path: patchPath,
          sha256: hash(patch),
          variantHash: row.variantHash,
        };
      }
      if (plan.saveVariant) {
        const extension = { genesis: "md", snes: "sfc" }[platform] ?? platform;
        const file = resolve(outputDir, "winner." + extension);
        await writeFile(file, variant, { flag: "wx" });
        report.variant = { path: file, sha256: hash(variant) };
      }
      if (plan.video) {
        try {
          const { recordLabVideo } = await import("./lab-video.js");
          report.video = await recordLabVideo({
            before,
            after,
            firstFrame: row.firstFrame,
            outputDir,
            startFrame,
          });
        } catch (e) {
          report.videoError = e.message;
        }
      }
    } catch (e) {
      report.error = e.message;
    }
  }
  await writeFile(
    report.reportPath,
    JSON.stringify({ ...report, plan }, null, 2),
    { flag: "wx" },
  );
  return report;
}

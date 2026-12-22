import { gteLeads } from "./gte.js";
import { checkPspInput, pspScanNote } from "./psp.js";
import { mkdir, writeFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { z } from "zod";
import { readBounded } from "../../cheats/discover.js";
import { nextSteps } from "./advice.js";
import {
  patchProjection,
  scanProjection,
  trackProjection,
} from "./projection.js";
import { mappedAddress } from "./mapping.js";
import { dcLiveSchema } from "./dc-live.js";
import { ps2ReplaySupport } from "./ps2.js";
import { digest, imageHash } from "./capture.js";
import {
  compareFrames,
  replay,
  timeline,
  probeSchema,
  checkpointProbes,
} from "./replay.js";
import { comparisonPage } from "./viewer.js";
import { demoProbes } from "./probes.js";

const system = z.enum(["ps1", "n64", "dreamcast", "ps2", "psp"]);
const file = z.string().trim().min(1).max(4096);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const platformOptions = {
  endian: z.enum(["be", "le", "v64"]).optional(),
  sourceAspect: z
    .number()
    .min(1)
    .max(16 / 9)
    .optional(),
};
const data = z.record(z.string(), z.unknown());
const selection = {
  sourceHash: hash,
  targets: z.array(data).min(1).max(32),
};
const search = {
  start: z.number().int().nonnegative().optional(),
  length: z.number().int().positive().optional(),
  limit: z.number().int().min(1).max(64).optional(),
};
const schedule = {
  longReplay: z.boolean().optional(),
  repeatBaseline: z.boolean().optional(),
  probes: probeSchema,
  steps: z.array(data).max(512).optional(),
  frames: z.number().int().positive().optional(),
  checkpoints: z.array(z.number()).max(6).optional(),
};
const patchOptions = {
  hudHook: data.optional(),
  eeBase: z.number().int().nonnegative().optional(),
  eeElf: z.boolean().optional(),
};
const actions = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("demo"),
      motion: z.boolean().default(false),
      replay: z.boolean().default(false),
    })
    .strict(),
  z
    .object({
      action: z.literal("scan"),
      ...platformOptions,
      ...search,
      disc: z.boolean().optional(),
      chd: z.boolean().optional(),
      live: z.boolean().default(false),
    })
    .strict(),
  z
    .object({ action: z.literal("apply"), ...platformOptions, ...selection })
    .strict(),
  z
    .object({
      action: z.literal("track"),
      ...platformOptions,
      targets: z.array(data).min(1).max(64),
      zoom: z.enum(["in", "out"]),
    })
    .strict(),
  z.object({ action: z.literal("status") }).strict(),
  z.object({ action: z.literal("undo") }).strict(),
  z
    .object({
      action: z.literal("patch"),
      ...platformOptions,
      ...selection,
      ...patchOptions,
      disc: z.boolean().optional(),
      chd: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("trial"),
      exportIps: z.boolean().optional(),
      livePatch: dcLiveSchema.optional(),
      ...platformOptions,
      ...patchOptions,
      ...schedule,
      ...search,
      sourceHash: hash.optional(),
      targets: selection.targets.optional(),
      groups: z.array(selection.targets).min(1).max(4).optional(),
      options: data.optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("run"),
      afterPath: file,
      ...schedule,
      options: data.optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("compare"),
      afterPath: file,
      options: data.optional(),
    })
    .strict(),
]);
const read = (path) => readBounded(file.parse(path), 128 * 1024 * 1024);
const save = (path, obj) =>
  writeFile(path, JSON.stringify(obj, null, 2) + "\n", { flag: "wx" });
const writable = new WeakMap();
let busy = false;

async function source(path, opts) {
  if (!opts.disc) {
    if (
      opts.platform === "ps2" &&
      extname(file.parse(path)).toLowerCase() === ".iso"
    )
      throw Error(
        "Use disc:true for PS2 ISO scan or patch. For gameplay use the trusted widescreen lrps2 CLI with a configured backend.",
      );
    const bytes = await read(path);
    if (opts.platform === "psp") checkPspInput(bytes);
    return { bytes, path };
  }
  if (opts.platform === "dreamcast") {
    const { readDreamcastExecutable } = await import("./dreamcast.js");
    const { bytes, name, offset, lba, sectorSize } =
      await readDreamcastExecutable(file.parse(path), { chd: opts.chd });
    return {
      bytes,
      path: "1ST_READ.BIN",
      disc: { name, offset, lba, sectorSize, length: bytes.length },
    };
  }
  if (opts.eeBase !== undefined)
    throw Error("Use eeElf for a PS2 disc executable.");
  const { readDiscExecutable } = await import("./iso.js");
  const { bytes, name, offset } = await readDiscExecutable(
    file.parse(path),
    opts.platform,
    { chd: opts.chd },
  );
  return {
    bytes,
    path: opts.platform === "ps1" ? "boot.exe" : "boot.elf",
    disc: { name, offset, length: bytes.length },
  };
}

function inspect(bytes, opts, live = false) {
  const r = scanProjection(bytes, opts);
  if (opts.platform === "ps2" && !live)
    r.replaySupport = ps2ReplaySupport(bytes);
  if (opts.platform === "ps1") r.gte = gteLeads(bytes, opts, live);
  if (opts.platform === "psp") r.note = pspScanNote(r);
  r.candidates = r.candidates.map(({ guards, edits, ...t }) => {
    const cpu = live
      ? null
      : mappedAddress(
          bytes,
          opts.platform,
          t.offset,
          t.format === "mipsPair"
            ? 8
            : t.kind === "matrix"
              ? 64
              : t.format === "i16"
                ? 2
                : 4,
        );
    return cpu === null ? t : { ...t, cpu };
  });
  return r;
}

function liveAction(host, opts) {
  if (!host?.status?.loaded || host.status.platform !== opts.platform)
    throw Error(
      "Load the matching game in this session before using live RAM.",
    );
  const region = "system_ram";
  const readAt = (offset) => host.readMemory(region, offset, 1)[0];
  const undo = opts.action === "undo";
  const last = writable.get(host);
  if (undo && !last) throw Error("No active widescreen edit on this host.");
  const size = host.regionSize(region);
  if (size < 4 || size > 128 * 1024 * 1024)
    throw Error("Expected accessible system_ram up to 128 MiB.");
  const bytes = host.readMemory(region, 0, size);
  if (opts.platform === "n64") opts.endian ??= "le";
  if (opts.action === "track") return trackProjection(bytes, opts);
  if (opts.action === "status") {
    if (!last) return { state: "inactive", verified: false };
    const edits = new Map(last.edits.map((e) => [e.offset, e.after]));
    const different = last.guards.filter(
      (g) => bytes[g.offset] !== (edits.get(g.offset) ?? g.before),
    );
    const restored = last.guards.every((g) => bytes[g.offset] === g.before);
    if (restored) writable.delete(host);
    return {
      state: restored ? "restored" : different.length ? "changed" : "held",
      verified: false,
      differences: different.length,
      firstOffsets: different.slice(0, 8).map((g) => g.offset),
      note: restored
        ? "Original bytes returned. Undo cleared. Look for the upstream camera input or a per-frame writer."
        : different.length
          ? "Guards changed. Reload before further edits."
          : "Bytes still match. Check framing, HUD and side geometry before undo.",
    };
  }
  if (opts.action === "scan") return inspect(bytes, opts, true);
  if (!undo && last) throw Error("Undo the previous widescreen edit first.");
  const manifest = undo ? last : patchProjection(bytes, opts).manifest;
  const changed = new Map(manifest.edits.map((e) => [e.offset, e.after]));
  for (const guard of manifest.guards) {
    const expected = undo
      ? (changed.get(guard.offset) ?? guard.before)
      : guard.before;
    if (readAt(guard.offset) !== expected)
      throw Error(
        "Stale RAM guard at " +
          guard.offset +
          ". Reload the game if necessary.",
      );
  }
  const done = [];
  try {
    for (const e of manifest.edits) {
      const value = undo ? e.before : e.after;
      host.writeMemory(region, e.offset, Uint8Array.of(value));
      done.push(e);
      if (readAt(e.offset) !== value)
        throw Error("RAM write did not stick at " + e.offset);
    }
  } catch (error) {
    for (const e of done.reverse())
      host.writeMemory(
        region,
        e.offset,
        Uint8Array.of(undo ? e.after : e.before),
      );
    throw error;
  }
  if (undo) writable.delete(host);
  else writable.set(host, manifest);
  return {
    action: opts.action,
    verified: false,
    edits: done.length,
    targets: manifest.targets,
    note: "One-time system_ram edit. The game may recompute its camera next frame.",
  };
}

async function buildVariant(bytes, opts, dir, label, originalPath) {
  const { bytes: variant, manifest, pnach } = patchProjection(bytes, opts);
  if (opts.hudHook) {
    const { applyHud } = await import("./n64-hud.js");
    await applyHud(bytes, variant, manifest, opts.hudHook);
  }
  if (opts.platform === "n64") {
    const { repairChecksum } = await import("./checksum.js");
    manifest.checksum = repairChecksum(bytes, variant, manifest);
  }
  const ext = extname(originalPath).toLowerCase();
  const out = resolve(
    dir,
    label + (/^[.](z64|n64|v64|elf|exe|bin|prx|pbp)$/.test(ext) ? ext : ".bin"),
  );
  await writeFile(out, variant, { flag: "wx" });
  const manifestPath = resolve(dir, label + ".json");
  await save(manifestPath, manifest);
  const result = {
    path: out,
    manifestPath,
    targets: manifest.targets,
    variantHash: digest(variant),
    ...(manifest.cartridge ? { cartridge: manifest.cartridge } : {}),
    verified: false,
    checksum: manifest.checksum,
  };
  if (pnach) {
    result.pnachPath = resolve(dir, label + ".pnach");
    await writeFile(result.pnachPath, pnach, { flag: "wx" });
  }
  return result;
}

function checks(platform, options = {}, aspect) {
  const native =
    platform === "psp" && (aspect === undefined || aspect >= 480 / 272);
  if (options.native !== undefined && options.native !== native)
    throw Error("Use native mode only for an already-wide PSP image.");
  if (
    options.sourceAspect !== undefined &&
    aspect !== undefined &&
    options.sourceAspect !== aspect
  )
    throw Error("Check and patch source aspects disagree.");
  return {
    ...(native ? { native: true } : aspect ? { sourceAspect: aspect } : {}),
    ...options,
  };
}

async function measure(
  platform,
  dir,
  path,
  plan,
  variants,
  options,
  sourceHash,
) {
  if (plan.steps && plan.frames)
    throw Error("Supply steps or frames, not both.");
  const job = { platform, dir, ...timeline(plan) };
  if (!options || typeof options !== "object")
    throw Error("Expected verification options");
  const probes = checkpointProbes(plan, job.frames);
  const before = await replay({
    ...job,
    path,
    label: "before",
    expected: sourceHash,
  });
  const unstable = [];
  if (plan.repeatBaseline) {
    const repeat = await replay({
      ...job,
      path,
      label: "control",
      expected: sourceHash,
    });
    for (const [i, shot] of repeat.entries())
      if (shot.hash !== before[i].hash) unstable.push(shot.frame);
  }
  const rows = [];
  for (const [i, v] of variants.entries()) {
    const label = "wide-" + (i + 1);
    try {
      const after = await replay({
        ...job,
        path: v.path,
        label,
        expected: v.variantHash,
        livePatch: v.livePatch,
      });
      const pairs = [];
      for (const [j, shot] of after.entries()) {
        const check = await compareFrames(
          before[j].file,
          shot.file,
          { ...options, ...probes.get(shot.frame) },
          dir,
          label + "-" + shot.frame,
        );
        if (unstable.includes(shot.frame)) {
          check.verified = false;
          check.reasons.push(
            "Baseline replay differs. Check input timing or nondeterminism before attributing changes to the patch.",
          );
        }
        pairs.push({ after: shot, check });
      }
      const matched = pairs.every((p) => p.check.verified);
      rows.push({
        ...v,
        pairs,
        ...nextSteps(pairs, options.strict),
        changedFrames: pairs
          .filter((p, j) => p.after.hash !== before[j].hash)
          .map((p) => p.after.frame),
        passingFrames: pairs
          .filter((p) => p.check.verified)
          .map((p) => p.after.frame),
        matched,
        verified: !!options.strict && matched,
      });
    } catch (e) {
      rows.push({ ...v, verified: false, error: e.message });
    }
  }
  const html = comparisonPage(before, rows, options);
  const viewerPath = html ? resolve(dir, "compare.html") : undefined;
  if (html) await writeFile(viewerPath, html, { flag: "wx" });
  return {
    before,
    variants: rows,
    ...(plan.repeatBaseline ? { unstableFrames: unstable } : {}),
    viewerPath,
    verified: rows.some((r) => r.verified),
    mode: options.native ? "native" : "hor+",
    scope: "Selected checkpoints and supplied probes only.",
    ...(!options.strict
      ? {
          note: "Set options.strict and supply HUD and edge probes for a verified result.",
        }
      : {}),
  };
}

export async function widescreen({ platform, path, plan, outputDir }, host) {
  system.parse(platform);
  const opts = { ...actions.parse(plan), platform };
  const { action } = opts;
  if (opts.livePatch?.hud && !opts.sourceHash)
    throw Error("Dreamcast HUD trials require the exact CHD sourceHash.");
  if (
    opts.exportIps &&
    (opts.livePatch || !opts.options?.strict || !opts.repeatBaseline)
  )
    throw Error(
      "IPS export needs a file trial, strict probes and repeatBaseline.",
    );
  if (
    opts.hudHook &&
    (platform !== "n64" || !opts.sourceHash || !(opts.targets || opts.groups))
  )
    throw Error(
      "A HUD hook requires a selected N64 patch and exact sourceHash.",
    );
  if (opts.chd && (!opts.disc || !["dreamcast", "ps1"].includes(platform)))
    throw Error("Use chd:true with a Dreamcast or PS1 disc:true request.");
  if (opts.live || ["track", "status", "apply", "undo"].includes(action)) {
    if (path || outputDir || opts.disc)
      throw Error(
        "Live operations use the current session. Omit path and outputDir.",
      );
    return liveAction(host, opts);
  }
  if (action === "scan") {
    const { bytes, disc } = await source(path, opts);
    return { ...inspect(bytes, opts), disc };
  }
  if (action === "compare") {
    const options = checks(platform, opts.options, opts.options?.sourceAspect);
    const check = await compareFrames(
      file.parse(path),
      opts.afterPath,
      options,
    );
    return {
      ...check,
      matched: check.verified,
      verified: !!options.strict && check.verified,
      ...(!options.strict
        ? { note: "Supply strict HUD and edge probes to verify a conversion." }
        : {}),
    };
  }
  if (busy) throw Error("Another widescreen job is running.");
  busy = true;
  try {
    const dir = resolve(file.parse(outputDir));
    let result;
    if (action === "demo") {
      const { wideDemo } = await import("./demo.js");
      const demo = await wideDemo({
        platform,
        outputDir: dir,
        motion: opts.motion,
      });
      const { beforePath, afterPath, projection } = demo;
      const options = demoProbes(platform);
      const original = await read(beforePath);
      const sourceHash = digest(original);
      let variant = {
        path: afterPath,
        variantHash: digest(await read(afterPath)),
      };
      if (projection) {
        const selected = inspect(original, { platform }).candidates.find(
          (t) =>
            t.offset === projection.offset &&
            t.kind === projection.kind &&
            t.format === projection.format,
        );
        if (!selected) throw Error("Projection scan missed the demo lens");
        variant = await buildVariant(
          original,
          {
            platform,
            sourceHash,
            targets: [selected],
            eeElf: platform === "ps2",
          },
          dir,
          "patched",
          beforePath,
        );
        if (variant.variantHash !== digest(await read(afterPath)))
          throw Error("Patch disagrees with independently built wide image.");
      }
      result = {
        ...demo,
        sourceHash,
        variant,
        verifyOptions: options,
        verified: false,
        ...(opts.replay
          ? await measure(
              platform,
              dir,
              beforePath,
              {
                frames: demo.frames,
                checkpoints: opts.motion ? [60, 90, 120] : [demo.frames],
              },
              [variant],
              options,
              sourceHash,
            )
          : {}),
      };
    } else if (opts.livePatch) {
      if (
        platform !== "dreamcast" ||
        extname(file.parse(path)).toLowerCase() !== ".chd" ||
        opts.groups ||
        opts.targets ||
        opts.hudHook ||
        opts.limit ||
        opts.start !== undefined ||
        opts.length ||
        opts.endian ||
        opts.eeElf ||
        opts.eeBase !== undefined ||
        [opts.sourceAspect, opts.options?.sourceAspect].some(
          (v) => v !== undefined && v !== 4 / 3,
        )
      )
        throw Error("Use livePatch alone with a 4:3 Dreamcast CHD trial.");
      if (timeline(opts).frames[0] < opts.livePatch.startFrame)
        throw Error("Capture after livePatch starts.");
      const sourceHash = await imageHash(path, 2 ** 31);
      if (opts.sourceHash && opts.sourceHash !== sourceHash)
        throw Error("Source hash mismatch.");
      await mkdir(dir);
      result = {
        sourceHash,
        ...(await measure(
          platform,
          dir,
          path,
          opts,
          [{ path, livePatch: opts.livePatch, variantHash: sourceHash }],
          checks(platform, opts.options, 4 / 3),
          sourceHash,
        )),
      };
    } else {
      const input = await source(path, opts);
      const { bytes } = input;
      const sourceHash = digest(bytes);
      if (opts.sourceHash && opts.sourceHash !== sourceHash)
        throw Error("Source hash mismatch.");
      if (
        action === "trial" &&
        opts.options?.sourceAspect !== undefined &&
        opts.options.sourceAspect !== opts.sourceAspect
      )
        throw Error("Set the trial sourceAspect at the plan level.");
      if (opts.groups && (opts.targets || opts.limit))
        throw Error("Use groups without targets or limit.");
      if ((opts.groups || opts.targets) && !opts.sourceHash)
        throw Error("Use sourceHash from the scan before selecting targets.");
      const afterBytes = action === "run" ? await read(opts.afterPath) : null;
      if (platform === "ps2" && action !== "patch") {
        for (const image of [bytes, afterBytes].filter(Boolean)) {
          const support = ps2ReplaySupport(image);
          if (support.eligible === false)
            throw Error(support.reason + " " + support.nextStep);
        }
      }
      const afterHash = afterBytes ? digest(afterBytes) : undefined;
      await mkdir(dir);
      if (action === "patch") {
        result = {
          sourceHash,
          disc: input.disc,
          ...(await buildVariant(bytes, opts, dir, "patched", input.path)),
        };
      } else {
        let variants;
        if (action === "run")
          variants = [{ path: opts.afterPath, variantHash: afterHash }];
        else {
          if (opts.limit > 4) throw Error("Trial limit is four candidates.");
          const groups =
            opts.groups ??
            (opts.targets
              ? [opts.targets]
              : inspect(bytes, {
                  ...opts,
                  limit: opts.limit ?? 3,
                }).candidates.map((t) => [t]));
          if (!groups.length)
            throw Error(
              "No narrow projection candidates. Use scan and review the camera manually.",
            );
          variants = [];
          for (const [i, targets] of groups.entries()) {
            variants.push(
              await buildVariant(
                bytes,
                { ...opts, targets, sourceHash },
                dir,
                "candidate-" + (i + 1),
                path,
              ),
            );
          }
        }
        const options = checks(
          platform,
          opts.options,
          opts.sourceAspect ?? opts.options?.sourceAspect,
        );
        result = {
          sourceHash,
          ...(await measure(
            platform,
            dir,
            path,
            opts,
            variants,
            options,
            sourceHash,
          )),
        };
      }
    }
    if (opts.exportIps) {
      const { ips } = await import("../lab.js");
      const original = await read(path);
      if (digest(original) !== result.sourceHash)
        throw Error("Source changed before IPS export.");
      for (const [i, v] of result.variants.entries()) {
        if (!v.verified) continue;
        const output = await read(v.path);
        if (digest(output) !== v.variantHash)
          throw Error("Verified variant changed before IPS export.");
        const { edits } = JSON.parse(
          await readBounded(v.manifestPath, 8 * 1024 * 1024),
        );
        if (edits.some((e) => e.offset > 0xffffff)) {
          v.ipsNote =
            "An edit exceeds the 24-bit IPS address space. Use the manifest.";
          continue;
        }
        const patch = ips(original, output, edits);
        v.ipsPath = resolve(dir, "candidate-" + (i + 1) + ".ips");
        await writeFile(v.ipsPath, patch, { flag: "wx" });
        v.ipsHash = digest(patch);
      }
    }
    const report = {
      platform,
      action,
      reportPath: resolve(dir, "report.json"),
      ...result,
    };
    await save(report.reportPath, { ...report, plan });
    return report;
  } finally {
    busy = false;
  }
}

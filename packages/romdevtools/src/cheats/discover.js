import { fork } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { open, mkdir, writeFile, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { layout, lookupSite, redirect } from "./redirect.js";
import { lookupCheats } from "./lookup.js";
import { resolveCore } from "../cores/registry.js";

const childPath = fileURLToPath(new URL("./discover-child.js", import.meta.url));
const hostPath = fileURLToPath(import.meta.resolve("romdev-core-host"));
const pngPath = createRequire(hostPath).resolve("pngjs/package.json");
const hash = (b) => createHash("sha256").update(b).digest("hex");
const neutral = (frames) => [{ frames, input: { ports: [{}] } }];
let busy = false;

export async function readBounded(path, max) {
  const file = await open(path, "r");
  try {
    const stat = await file.stat(),
      size = stat.size;
    if (!size || size > max || !stat.isFile())
      throw Error("Expected a nonempty regular file up to " + max + " bytes");
    const b = Buffer.alloc(size);
    if ((await file.read(b, 0, size, 0)).bytesRead !== size) throw Error("Short file read");
    return b;
  } finally {
    await file.close();
  }
}

// No caller paths, writable files, Node options or credentials go to the emulator.
// Keep the deadline outside the module so even an infinite loop is interruptible.
export function trial(job, timeout) {
  return runIsolated(childPath, [job.core], job, timeout);
}

// Internal callers resolve the worker and all cores from the package registry.
// None of these paths may be supplied by a tool caller.
export function runIsolated(worker, cores, job, timeout) {
  return new Promise((resolve, reject) => {
    const child = fork(worker, [], {
      execArgv: [
        "--permission",
        ...[
          ...createRequire(import.meta.url)
            .resolve.paths("romdev-core-host")
            .map((p) => join(p, "romdev-core-host")),
          dirname(worker),
          dirname(hostPath),
          dirname(pngPath),
          ...cores.flatMap((core) => [dirname(core.jsPath), core.wasmPath]),
        ].map((p) => "--allow-fs-read=" + p),
        "--max-old-space-size=128",
        "--wasm-max-mem-pages=4096",
      ],
      env: {},
      serialization: "advanced",
      stdio: ["ignore", "ignore", "pipe", "ipc"],
    });
    let response,
      reason,
      stderr = "";
    const kill = (why) => {
      reason ??= why;
      child.kill("SIGKILL");
    };
    const timer = setTimeout(() => kill("timeout"), timeout);
    // V8's heap ceiling does not cover native buffers. On Linux also stop a
    // child whose resident memory passes the per-emulator budget.
    const rss =
      process.platform === "linux" && child.pid
        ? setInterval(async () => {
            const stat = await readFile("/proc/" + child.pid + "/status", "utf8").catch(() => "");
            if (
              Number(stat.match(/VmRSS:\s+(\d+)/)?.[1]) > 512 * 1024 &&
              child.exitCode === null &&
              child.signalCode === null
            )
              kill("RSS limit");
          }, 100)
        : null;
    child.stderr.on("data", (data) => {
      stderr = (stderr + data).slice(-400);
    });
    child.once("message", (msg) => {
      response = msg;
    });
    child.on("error", (e) => {
      reason = e.message;
    });
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      clearInterval(rss);
      if (!reason && code === 0 && response?.result) resolve(response.result);
      else reject(Error(reason || response?.error || "child " + (signal ?? code) + " " + stderr));
    });
    child.send(job, (e) => {
      if (e) kill(e.message);
    });
  });
}

function compare(control, test, detect, watch) {
  const changes = {};
  let score = 0;
  for (const key of detect) {
    let count = 0,
      first;
    for (let i = 0; i < test.length; i++) {
      if (control[i][key] === test[i][key]) continue;
      count++;
      first ??= i + 1;
    }
    if (count) {
      changes[key] = { firstFrame: first, frames: count };
      score += count;
    }
  }
  const witnesses = [];
  for (const [j, offset] of watch.entries()) {
    const i = test.findIndex((r, k) => r.values[j] !== control[k].values[j]);
    if (i >= 0)
      witnesses.push({ offset, frame: i + 1, before: control[i].values[j], after: test[i].values[j] });
  }
  if (detect.includes("behavior") && witnesses.length) score += witnesses.length * test.length;
  const blank = (a) => a.length >= 5 && a.slice(-5).every((x) => x.flat);
  const still = (a) => a.length >= 30 && a.slice(-30).every((x) => x.visual === a.at(-1).visual);
  return {
    score,
    changes,
    witnesses,
    possibleFreeze: still(test) && !still(control),
    possibleBlank: blank(test) && !blank(control),
  };
}

async function targets(args, map, baseline) {
  if (args.targets) return args.targets.map((address) => ({ address }));
  const labels = new Map();
  const db = await lookupCheats({ platform: args.platform, fileName: basename(args.path) });
  for (const entry of db.entries ?? [])
    for (const p of entry.parts ?? []) {
      if (p?.kind !== "ram") continue;
      const address = args.platform === "snes" && p.address >>> 16 === 126 ? p.address & 65535 : p.address;
      if (address >= map.ramBase && address < map.ramBase + map.ramSize && !labels.has(address))
        labels.set(address, entry.desc?.slice(0, 100));
    }
  const pool = [...new Set([...labels.keys(), ...baseline.changed])];
  return pool.slice(0, 128).map((address) => ({ address, labelHint: labels.get(address) }));
}

// Feed already captured data into romdev's standard renderer. The encoder
// sees no guest state and never runs guest instructions.
export async function recordTrialClip({ status, clip }, path) {
  if (clip.length < 2) throw Error("Recording needs at least two replay frames");
  const { runVideo } = await import("../host/video/record-video.js");
  const { ROMDEV_PIXEL_FORMAT_RGBA8888: format } = await import("romdev-core-host/retroConstants.js");
  const state = { audioRing: [] };
  let frame;
  const playback = {
    state,
    status,
    stepFrames() {
      const { f, sound } = clip[status.frameCount++];
      frame = { width: f.width, height: f.height, pixels: f.rgba, pitch: f.width * 4, format };
      state.audioRing = sound;
    },
    getFramebuffer: () => frame,
  };
  status.frameCount = 0;
  const video = await runVideo(playback, { path, frames: clip.length });
  return { path, frames: clip.length, sha256: video.fileSha256 };
}

export async function discover(args, host) {
  if (busy) throw Error("A cheat discovery job is already running in this server");
  busy = true;
  try {
    if (!args.path && host) {
      const platform = host.status.platform;
      if (!["gb", "gbc", "nes", "snes"].includes(platform) || !host._loadArgs?.bytes)
        throw Error("Load a supported cartridge or supply path and platform");
      if (args.platform && args.platform !== platform) throw Error("Platform differs from loaded cartridge");
      if (args.warmup || args.statePath) throw Error("Supply path and platform with warmup or statePath");
      if (host.listActiveCheats().length) throw Error("Use a clean checkpoint without active cheats");
      const bytes = host._loadArgs.bytes;
      if (bytes.length > 8388608) throw Error("Cartridge exceeds 8 MiB");
      return await search(
        { ...args, platform },
        { bytes: Buffer.from(bytes), state: host.serializeState(), name: host.status.mediaPath },
      );
    }
    return await search(args);
  } finally {
    busy = false;
  }
}

async function search(args, live) {
  const {
    platform,
    path,
    bank,
    address,
    statePath,
    outputDir,
    maxCodes = 3,
    trials = 8,
    limit = 12,
    watchOffsets = [],
    detect = ["behavior", "visual", "audio"],
    steps = neutral(60),
    warmup = statePath || live ? [] : neutral(90),
    cursor = 0,
  } = args;
  if ((!path && !live) || !["nes", "snes", "gb", "gbc"].includes(platform))
    throw Error("discover requires path and platform gb, gbc, snes or nes");
  if (args.record && !outputDir) throw Error("record requires a fresh outputDir");
  if (statePath && warmup.length) throw Error("Choose statePath or warmup");
  if ([...warmup, ...steps].reduce((n, s) => n + s.frames, 0) > 3600)
    throw Error("Combined warmup and steps exceed 3600 frames");
  const bytes = live?.bytes ?? (await readBounded(path, 8388608));
  const map = layout(platform, bytes, args.mapping);
  if (watchOffsets.some((v) => v >= { nes: 2048, gb: 8192, gbc: 32768, snes: 131072 }[platform]))
    throw Error("watchOffsets outside system RAM");
  const gb = platform === "gb" || platform === "gbc";
  if (gb && bytes.length > 32768 && !bank && (address === undefined || address >= 16384))
    throw Error("Supply the active switchable ROM bank (integer) for this GB cartridge");
  if (bank !== undefined && (!gb || bank * 16384 >= bytes.length)) throw Error("Invalid GB ROM bank");
  const pinned = address === undefined ? null : lookupSite(platform, bytes, map, address, bank ?? 1);
  if (address !== undefined && !pinned)
    throw Error("No supported lookup at that instruction address. Check bank and mapping.");
  const core = resolveCore(platform);
  if (!core) throw Error("Missing bundled emulator for " + platform);
  const deadline = Date.now() + 90000;
  const job = {
    core,
    bytes,
    platform,
    map,
    bank,
    warmup,
    steps,
    watch: watchOffsets,
    codes: [],
    state: statePath ? await readBounded(statePath, 16777216) : live?.state,
  };
  const run = (options) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw Error("Discovery time budget exhausted");
    return trial({ ...job, ...options }, Math.min(15000, remaining));
  };
  const baseline = await run({ scan: true, pinned: address });
  job.state = baseline.state;
  const control = await run({});
  const channels = [...new Set(detect)];
  if (compare(control.frames, baseline.frames, channels, watchOffsets).score)
    throw Error("Unpatched replays diverged. Choose a different checkpoint or detection channels.");
  const sites = pinned ? [baseline.sites.find((s) => s.address === address) ?? pinned] : baseline.sites;
  const pool = await targets({ ...args, path: path ?? live?.name ?? "unknown" }, map, baseline);
  if (args.targets?.some((t) => t < map.ramBase || t >= map.ramBase + map.ramSize))
    throw Error("Target outside supported CPU work RAM");
  const candidates = [],
    seen = new Set();
  for (const { address: to, labelHint } of pool)
    for (const site of sites) {
      const target = to - (args.targets ? 0 : (site.index ?? 0));
      if (target < map.ramBase) continue;
      const candidate = redirect(platform, map, site, target, maxCodes);
      if (!candidate) continue;
      const key = candidate.codes.join("+");
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ ...candidate, labelHint });
    }
  const results = [],
    errors = [],
    noChange = [];
  let tested = 0,
    failed = 0,
    unchanged = 0;
  for (const candidate of candidates.slice(cursor, cursor + trials)) {
    if (Date.now() >= deadline - (outputDir ? 15000 : 0)) break;
    tested++;
    try {
      const patched = await run({ codes: candidate.codes });
      const diff = compare(control.frames, patched.frames, channels, watchOffsets);
      if (!diff.score) {
        unchanged++;
        if (noChange.length < limit)
          noChange.push({
            ...candidate,
            reason: candidate.site.frame ? "no-difference" : "lookup-not-observed",
          });
        continue;
      }
      const again = await run({ codes: candidate.codes });
      if (compare(patched.frames, again.frames, channels, watchOffsets).score)
        throw Error("patched replay diverged");
      results.push({ ...candidate, ...diff });
    } catch (e) {
      failed++;
      if (errors.length < 3) errors.push({ codes: candidate.codes, error: e.message });
    }
  }
  results.sort(
    (a, b) =>
      Number(a.possibleFreeze || a.possibleBlank) - Number(b.possibleFreeze || b.possibleBlank) ||
      b.score - a.score,
  );
  const report = {
    platform,
    source: live ? "live" : statePath ? "state" : "warmup",
    core: core.coreName,
    romSha256: hash(bytes),
    checkpointSha256: hash(job.state),
    mapping: map.mapping,
    frames: control.frames.length,
    detect: channels,
    traceLost: baseline.lost,
    sites: sites.slice(0, limit),
    targets: pool.slice(0, limit),
    total: candidates.length,
    tested,
    ...(sites.length === 0
      ? { hint: "No supported lookups observed. Replay the event or specify an opcode address." }
      : !pool.length
        ? { hint: "No work RAM targets found. Supply targets as numeric CPU addresses." }
        : !candidates.length
          ? { hint: "No compatible candidates. Check maxCodes and the observed index." }
          : {}),
    unchanged,
    noChange,
    failed,
    errors,
    changed: results.length,
    results: results.slice(0, limit),
    nextCursor: cursor + tested < candidates.length ? cursor + tested : null,
    note:
      "Review repeatable differences in gameplay. RAM labels are hints. Static scenes can look frozen." +
      (gb ? " Compare bytes can match multiple banks." : ""),
  };
  if (outputDir) {
    await mkdir(outputDir);
    const best = results[0];
    if (best) {
      try {
        const capture =
          best.changes.visual?.firstFrame ??
          Math.min(...Object.values(best.changes).map((d) => d.firstFrame));
        const clipStart = args.record
          ? Math.max(1, Math.min(capture - 12, control.frames.length - 89))
          : undefined;
        for (const [name, codes] of [
          ["control", []],
          ["patched", best.codes],
        ]) {
          const shot = await run({ codes, capture, clipStart });
          if (name === "control" && compare(control.frames, shot.frames, channels, watchOffsets).score)
            throw Error("Control capture diverged");
          if (
            name === "patched" &&
            JSON.stringify(compare(control.frames, shot.frames, channels, watchOffsets).changes) !==
              JSON.stringify(best.changes)
          )
            throw Error("Patched capture diverged");
          await writeFile(join(outputDir, name + ".png"), Buffer.from(shot.image, "base64"), { flag: "wx" });
          if (clipStart) {
            try {
              report.recordings ??= { startFrame: clipStart };
              report.recordings[name] = await recordTrialClip(shot, resolve(outputDir, name + ".mp4"));
            } catch (e) {
              report.videoError = e.message;
            }
          }
        }
        report.captureFrame = capture;
      } catch (e) {
        report.captureError = e.message;
      }
    }
    await writeFile(join(outputDir, "report.json"), JSON.stringify({ request: args, ...report }, null, 2), {
      flag: "wx",
    });
    report.outputDir = outputDir;
  }
  return report;
}

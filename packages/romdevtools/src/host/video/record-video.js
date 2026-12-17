// frame({op:'video'}): a range of frames and their audio, from one run, encoded to an mp4 (H.264 + AAC) by
// streaming every frame into ffmpeg through a pipe. No image files are written.
//
// The run is the same ranged capture as frame({op:'flash'}) and ({op:'record'}) (../flash/capture.js): the host's
// own fixed clock, an input schedule or sequence steps, debug commands before and during the range. Each frame's
// pixels go to ffmpeg's stdin at the host's native size, and the audio the host queued for that same frame (the
// ring audioDebug({op:'record'}) drains) goes to a second pipe, so frame N's picture and frame N's samples sit at
// the same time in the file. ffmpeg is found as ROMDEV_FFMPEG or `ffmpeg` on PATH.
//
// Beside the mp4 goes a sidecar JSON for whatever draws over the video later (arrows, circles, highlights): each
// frame's hash and the screen box of every tracked target, in the video's own pixels, plus marks where the tutorial
// wants to hold or slow down. Targets are read from what the cart already exposes: debug fields, a debug command's
// reply, emulator memory, a world point through a view-projection matrix the cart publishes, or a fixed rectangle.
//
// Plain JS ESM + JSDoc.

import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { captureRange } from "../flash/capture.js";
import { fieldValue, parseStopWhen, stopWhenHit } from "../../mcp/tools/step-fields.js";
import { hasDebugChannel, postDebugCommand, takeDebugReply } from "../debug-channel.js";

const OP = "frame({op:'video'})";
const PRESETS = ["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow", "slower", "veryslow"];

// A blocked pipe can drain hundreds of times before the child exits.
// Always remove the losing listener and release the optional stall timer.
function waitForDrain(stream, child, timeoutMs = 0) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    const done = () => {
      clearTimeout(timer);
      stream.off("drain", done);
      child.off("exit", done);
      resolve();
    };
    const timer = timeoutMs ? setTimeout(done, timeoutMs).unref() : undefined;
    stream.on("drain", done);
    child.on("exit", done);
  });
}

/** The ffmpeg binary to run, checked once per process. */
let ffmpegChecked = null;
export function findFfmpeg(env = process.env) {
  const bin = env.ROMDEV_FFMPEG || "ffmpeg";
  if (ffmpegChecked && ffmpegChecked.bin === bin) return ffmpegChecked;
  const r = spawnSync(bin, ["-hide_banner", "-encoders"], { encoding: "utf8", timeout: 20000 });
  if (r.error || r.status !== 0) throw new Error(`${OP}: ffmpeg is needed to encode the video and '${bin}' did not run (${r.error?.code ?? `exit ${r.status}`}). Install ffmpeg (with libx264) on the server's machine, or set ROMDEV_FFMPEG to its path.`);
  if (!/libx264/.test(r.stdout)) throw new Error(`${OP}: '${bin}' has no libx264 encoder; install an ffmpeg built with libx264, or set ROMDEV_FFMPEG to one.`);
  const v = spawnSync(bin, ["-hide_banner", "-version"], { encoding: "utf8", timeout: 20000 });
  ffmpegChecked = { bin, version: (v.stdout || "").split("\n")[0].replace(/^ffmpeg version\s*/, "").split(" ")[0] };
  return ffmpegChecked;
}

// ── targets ─────────────────────────────────────────────────────────────────

const num = (x) => (typeof x === "bigint" ? Number(x) : Number(x));

/** Pull a value out of a debug command's reply by a dotted path ("node.box", "items.0.pos"). */
function atPath(obj, p) {
  if (!p) return obj;
  let v = obj;
  for (const k of String(p).split(".")) { if (v == null) return undefined; v = v[k]; }
  return v;
}

/** [x, y, w, h] or [x, y] from a reply value: an array, or an object with x/y(/w/h, width/height). */
function valuesOf(v) {
  if (Array.isArray(v)) return v.map(num);
  if (v && typeof v === "object") {
    if ("x" in v && "y" in v) {
      const w = v.w ?? v.width, h = v.h ?? v.height;
      return w != null && h != null ? [num(v.x), num(v.y), num(w), num(h)] : [num(v.x), num(v.y)];
    }
  }
  if (typeof v === "number") return [v];
  return null;
}

/**
 * Validate the targets and say how each is read.
 * @param {object[]} targets
 * @param {object} host
 */
export function prepareTargets(targets = [], host) {
  if (!Array.isArray(targets)) throw new Error(`${OP}: targets must be an array of {name, ...source}`);
  const names = new Set();
  const out = [];
  for (const [k, t] of targets.entries()) {
    const bad = (why) => new Error(`${OP}: targets[${k}]${t?.name ? ` '${t.name}'` : ""} ${why}`);
    if (!t || typeof t !== "object" || typeof t.name !== "string" || !t.name) throw bad("needs a name");
    if (names.has(t.name)) throw bad("is named twice");
    names.add(t.name);
    const kinds = ["field", "command", "memory", "world", "rect"].filter((s) => t[s] !== undefined);
    if (kinds.length !== 1) throw bad(`takes exactly one source: field (a debug field), command (a debug command's reply), memory (emulator memory), world (a world point through a view-projection field) or rect (a fixed box); got ${kinds.length ? kinds.join(", ") : "none"}`);
    const kind = kinds[0];
    const layout = t.layout ?? (kind === "world" ? "xy" : "xywh");
    if (!["xywh", "xyxy", "xy"].includes(layout)) throw bad(`layout '${layout}': want xywh, xyxy or xy`);
    const units = t.units ?? "px";
    if (!["px", "norm", "ndc"].includes(units)) throw bad(`units '${units}': want px (frame pixels from the top left), norm (0..1 from the top left) or ndc (-1..1, y up)`);
    const divisor = t.divisor ?? 1;
    if (!(typeof divisor === "number" && divisor > 0)) throw bad("divisor must be a positive number (1000 for values stored x1000)");
    if (t.box && !(t.box.w > 0 && t.box.h > 0)) throw bad("box must be {w, h} in frame pixels");
    if (layout === "xy" && !t.box && kind !== "rect") { /* a point: reported as a point (w = h = 0) */ }
    const p = { name: t.name, kind, layout, units, divisor, index: t.index ?? 0, box: t.box ?? null, every: t.every ?? 1, spec: t };
    if (!(Number.isInteger(p.index) && p.index >= 0)) throw bad("index must be 0 or more");
    if (t.lag !== undefined && !(Number.isInteger(t.lag) && t.lag >= 0 && t.lag <= 30)) throw bad("lag must be a whole number of frames 0..30 (1 for cartwheel's screen command, which answers about the frame drawn before)");
    if (t.lag !== undefined && kind !== "command") throw bad("lag applies to a command target only");
    if (kind === "field") {
      if (typeof t.field !== "string") throw bad("field must be a debug field name");
      fieldValue(host, t.field); // fails fast on a typo
    } else if (kind === "command") {
      if (typeof t.command !== "string" || !t.command) throw bad("command must be the debug command's text");
      if (!hasDebugChannel(host)) throw bad("needs the cart's debug channel, and this cart has none");
    } else if (kind === "memory") {
      const m = t.memory;
      if (!Array.isArray(m) || m.length < 2 || m.some((e) => !e || typeof e.region !== "string" || !Number.isInteger(e.offset))) throw bad("memory must be [{region, offset, size?, signed?, bigEndian?}, ...]: x and y (and w, h, or the second corner)");
      if (typeof host.readMemory !== "function") throw bad("this host has no memory to read");
    } else if (kind === "world") {
      const w = t.world;
      const point = Array.isArray(w) ? w : null;
      if (!point && !(w && typeof w.field === "string")) throw bad("world must be [x, y, z] or {field, index?} naming the point's debug field");
      if (point && (point.length < 2 || point.some((x) => typeof x !== "number"))) throw bad("world [x, y, z] must be numbers");
      if (typeof t.viewProj !== "string") throw bad("viewProj must name the cart's debug field holding the 4x4 world-to-clip matrix (16 numbers, column-major unless rowMajor:true)");
      const vp = fieldValue(host, t.viewProj);
      if (!Array.isArray(vp) || vp.length < 16) throw bad(`viewProj field '${t.viewProj}' must hold 16 numbers (it has ${Array.isArray(vp) ? vp.length : 1})`);
      if (w && w.field) fieldValue(host, w.field);
    } else if (kind === "rect") {
      const r = t.rect;
      if (!r || [r.x, r.y, r.w, r.h].some((v) => typeof v !== "number")) throw bad("rect must be {x, y, w, h}");
    }
    out.push(p);
  }
  return out;
}

function readMem(host, e) {
  const size = e.size ?? 1;
  const b = Uint8Array.from(host.readMemory(e.region, e.offset, size));
  let v = 0;
  for (let i = 0; i < size; i++) v += b[e.bigEndian ? i : size - 1 - i] * 2 ** (8 * (size - 1 - i));
  if (e.signed && v >= 2 ** (8 * size - 1)) v -= 2 ** (8 * size);
  return v;
}

/** world point through a 4x4 matrix -> {x, y} in frame pixels and whether it is in front of the camera */
export function projectPoint(m, p, width, height, rowMajor = false) {
  const at = (r, c) => (rowMajor ? m[r * 4 + c] : m[c * 4 + r]);
  const [x, y, z = 0] = p;
  const cx = at(0, 0) * x + at(0, 1) * y + at(0, 2) * z + at(0, 3);
  const cy = at(1, 0) * x + at(1, 1) * y + at(1, 2) * z + at(1, 3);
  const cw = at(3, 0) * x + at(3, 1) * y + at(3, 2) * z + at(3, 3);
  if (!(cw > 0)) return { x: NaN, y: NaN, front: false };
  const nx = cx / cw, ny = cy / cw;
  return { x: (nx * 0.5 + 0.5) * width, y: (0.5 - ny * 0.5) * height, front: true };
}

/** values in the target's units -> frame pixels */
function toPx(units, x, y, width, height) {
  if (units === "norm") return [x * width, y * height];
  if (units === "ndc") return [(x * 0.5 + 0.5) * width, (0.5 - y * 0.5) * height];
  return [x, y];
}
function sizeToPx(units, w, h, width, height) {
  if (units === "norm") return [w * width, h * height];
  if (units === "ndc") return [w * 0.5 * width, h * 0.5 * height];
  return [w, h];
}

/** A target's raw numbers -> a box {x, y, w, h} in frame pixels (null when there are too few numbers). */
function boxOf(t, vals, width, height) {
  if (!vals) return null;
  const v = vals.slice(t.index).map((x) => x / t.divisor);
  if (t.layout === "xy") {
    if (v.length < 2) return null;
    const [px, py] = toPx(t.units, v[0], v[1], width, height);
    const bw = t.box?.w ?? 0, bh = t.box?.h ?? 0;
    return { x: px - bw / 2, y: py - bh / 2, w: bw, h: bh };
  }
  if (v.length < 4) return null;
  if (t.layout === "xyxy") {
    const [x0, y0] = toPx(t.units, v[0], v[1], width, height), [x1, y1] = toPx(t.units, v[2], v[3], width, height);
    return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
  }
  const [px, py] = toPx(t.units, v[0], v[1], width, height);
  const [bw, bh] = sizeToPx(t.units, v[2], v[3], width, height);
  // (x, y) names the box top left in the picture in every unit (ndc y up included)
  return { x: px, y: py, w: bw, h: bh };
}

const r1 = (x) => Math.round(x * 10) / 10;

/**
 * The tracker: one call per frame, after the frame ran, returning {name: {x, y, w, h, cx, cy, visible}} in OUTPUT
 * video pixels (frame pixels times the video scale). Command targets post their command before a frame
 * (beforeStep) and read the reply after it; with several command targets they take turns, one a frame. A reply
 * describes the frame `lag` frames before the one it was read after (cartwheel's `screen` answers at a frame's start
 * about the frame drawn before: lag 1), so command boxes are placed once the range ends (fill).
 */
export function createTracker(host, prepared, { scale = 1, busyFrames = new Set() } = {}) {
  const cmds = prepared.filter((t) => t.kind === "command");
  const got = new Map(cmds.map((t) => [t.name, []])); // per command target: [{frame, vals, hidden}] in order
  let pending = null; // {target, seq, frame}
  let turn = 0;
  return {
    beforeStep(f) {
      if (!cmds.length || pending || busyFrames.has(f)) return;
      const t = cmds[turn++ % cmds.length];
      if ((f % t.every) !== 0 && cmds.length === 1) return;
      pending = { target: t, seq: postDebugCommand(host, t.spec.command), frame: f };
    },
    read(f, width, height) {
      if (pending) {
        const rep = takeDebugReply(host, pending.seq);
        if (rep !== undefined) {
          if (rep && typeof rep === "object" && typeof rep.error === "string") throw new Error(`${OP}: target '${pending.target.name}': debug command '${pending.target.spec.command}' answered an error: ${rep.error}`);
          const v = atPath(rep, pending.target.spec.path);
          got.get(pending.target.name).push({ frame: f - (pending.target.spec.lag ?? 0), vals: valuesOf(v), hidden: !!(v && typeof v === "object" && v.visible === false) });
          pending = null;
        } else if (f - pending.frame > 30) throw new Error(`${OP}: target '${pending.target.name}': debug command '${pending.target.spec.command}' had no reply after 30 frames`);
      }
      const out = {};
      for (const t of prepared) {
        let box = null, front = true;
        if (t.kind === "field") box = boxOf(t, valuesOf(fieldValue(host, t.spec.field)), width, height);
        else if (t.kind === "memory") box = boxOf(t, t.spec.memory.map((e) => readMem(host, e)), width, height);
        else if (t.kind === "rect") box = boxOf({ ...t, layout: "xywh", index: 0 }, [t.spec.rect.x, t.spec.rect.y, t.spec.rect.w, t.spec.rect.h], width, height);
        else if (t.kind === "command") continue; // placed by fill() once the range ends
        else if (t.kind === "world") {
          const w = t.spec.world;
          const p = Array.isArray(w) ? w : valuesOf(fieldValue(host, w.field)).slice(w.index ?? 0, (w.index ?? 0) + 3);
          const m = fieldValue(host, t.spec.viewProj).map(num);
          const s = projectPoint(m, p, width, height, !!t.spec.rowMajor);
          front = s.front;
          const bw = t.box?.w ?? 0, bh = t.box?.h ?? 0;
          box = s.front ? { x: s.x - bw / 2, y: s.y - bh / 2, w: bw, h: bh } : null;
        }
        if (!box || ![box.x, box.y, box.w, box.h].every(Number.isFinite)) { out[t.name] = { visible: false, ...(front ? {} : { behind: true }) }; continue; }
        const onScreen = box.x + box.w >= 0 && box.y + box.h >= 0 && box.x <= width && box.y <= height;
        out[t.name] = place(box, onScreen);
      }
      return out;
    },
    /** Command targets into the rows: each row gets the newest reply about its frame or before (staleFrames: how much
     *  before); a row before the first reply has none (visible false). */
    fill(rows, warmup, width, height) {
      for (const t of cmds) {
        const list = got.get(t.name);
        let k = -1;
        for (const row of rows) {
          const f = row.i + warmup;
          while (k + 1 < list.length && list[k + 1].frame <= f) k++;
          row.targets ??= {};
          if (k < 0) { row.targets[t.name] = { visible: false, noReply: true }; continue; }
          const l = list[k], box = boxOf(t, l.vals, width, height);
          if (!box || ![box.x, box.y, box.w, box.h].every(Number.isFinite)) { row.targets[t.name] = { visible: false }; continue; }
          const onScreen = !l.hidden && box.x + box.w >= 0 && box.y + box.h >= 0 && box.x <= width && box.y <= height;
          row.targets[t.name] = { ...place(box, onScreen), ...(l.frame !== f ? { staleFrames: f - l.frame } : {}) };
        }
      }
    },
  };
  function place(box, visible) {
    const b = { x: box.x * scale, y: box.y * scale, w: box.w * scale, h: box.h * scale };
    return { x: r1(b.x), y: r1(b.y), w: r1(b.w), h: r1(b.h), cx: r1(b.x + b.w / 2), cy: r1(b.y + b.h / 2), visible };
  }
}

// ── marks (tutorial holds) ──────────────────────────────────────────────────

const MARK_KINDS = ["freeze", "slow", "note"];

function checkMark(m, where) {
  if (!m || typeof m !== "object") throw new Error(`${OP}: ${where} must be an object`);
  const kind = m.kind ?? "freeze";
  if (!MARK_KINDS.includes(kind)) throw new Error(`${OP}: ${where} kind '${kind}': want freeze (hold this frame), slow (play slower from here) or note (just a label)`);
  if (m.seconds != null && !(m.seconds > 0)) throw new Error(`${OP}: ${where} seconds must be positive`);
  if (m.frames != null && !(Number.isInteger(m.frames) && m.frames > 0)) throw new Error(`${OP}: ${where} frames must be a positive whole number`);
  if (m.rate != null && !(m.rate > 0 && m.rate <= 1)) throw new Error(`${OP}: ${where} rate must be in (0, 1] (0.25 = quarter speed)`);
  return { kind, ...(m.seconds != null ? { seconds: m.seconds } : {}), ...(m.frames != null ? { frames: m.frames } : {}), ...(m.rate != null ? { rate: m.rate } : kind === "slow" ? { rate: 0.5 } : {}), ...(m.label != null ? { label: String(m.label) } : {}) };
}

/** marks at fixed frames, plus marks where a debug field condition turns true (its rising edge) */
export function prepareMarks(marks = [], markWhen = []) {
  const fixed = marks.map((m, k) => {
    if (!(Number.isInteger(m?.frame) && m.frame >= 0)) throw new Error(`${OP}: marks[${k}] needs frame (a captured frame index from 0)`);
    return { frame: m.frame, ...checkMark(m, `marks[${k}]`) };
  });
  const when = markWhen.map((m, k) => ({ sw: parseStopWhen(m, `${OP} markWhen[${k}]`), mark: checkMark(m, `markWhen[${k}]`), was: false, field: m.field }));
  return { fixed, when };
}

// ── the run ─────────────────────────────────────────────────────────────────

/** fps as ffmpeg wants it (a rational for the common rates) */
function fpsArg(fps) {
  if (Math.abs(fps - Math.round(fps)) < 1e-9) return String(Math.round(fps));
  return fps.toFixed(9).replace(/0+$/, "");
}

/**
 * frame({op:'video'}).
 * @param {object} host - the loaded host (already reloaded/restored by the tool when seed/state was asked for)
 * @param {object} args - the frame tool's arguments
 * @param {object} [extra] - {start: what the tool did before the range}
 */
export async function runVideo(host, args, extra = {}) {
  const out = args.path;
  if (!out) throw new Error(`${OP}: path is required (an absolute .mp4 path on the server's machine)`);
  if (!path.isAbsolute(out)) throw new Error(`${OP}: path ${out}: want an absolute path`);
  if (!/\.mp4$/i.test(out)) throw new Error(`${OP}: path ${out}: want a .mp4 file`);
  const v = args.video ?? {};
  const scale = v.scale ?? 1;
  if (!(Number.isInteger(scale) && scale >= 1 && scale <= 8)) throw new Error(`${OP}: video.scale must be a whole number 1..8 (nearest-neighbour, for small retro pictures)`);
  const preset = v.preset ?? "veryfast";
  if (!PRESETS.includes(preset)) throw new Error(`${OP}: video.preset '${preset}': want one of ${PRESETS.join(", ")}`);
  const crf = v.crf ?? 18;
  if (!(Number.isInteger(crf) && crf >= 0 && crf <= 51)) throw new Error(`${OP}: video.crf must be 0..51 (lower is better; 18 is visually lossless)`);
  const audioKbps = v.audioKbps ?? 192;
  const frames = args.frames === 1 ? 600 : args.frames;
  const warmup = args.warmup ?? 0;
  const ff = findFfmpeg();

  const fps = host.status?.coreFps || 60;
  const rate = Math.round(host.status?.audioSampleRate || 48000);
  const prepared = prepareTargets(args.targets ?? [], host);
  const { fixed: fixedMarks, when: markWhen } = prepareMarks(args.marks ?? [], args.markWhen ?? []);
  const busyFrames = new Set((args.commandsAt ?? []).map((c) => c.frame));
  const tracker = prepared.length ? createTracker(host, prepared, { scale, busyFrames }) : null;
  const sidecarPath = args.sidecar ?? out.replace(/\.mp4$/i, ".json");
  if (!path.isAbsolute(sidecarPath)) throw new Error(`${OP}: sidecar ${sidecarPath}: want an absolute path`);

  fs.mkdirSync(path.dirname(out), { recursive: true });
  // two passes: the frames are encoded as they come (pass 1, video only, into vpart), and the run's audio, kept in
  // memory, is muxed beside them after the range (pass 2, the video stream copied). One ffmpeg reading two live
  // pipes deadlocks: it opens its inputs one after the other and blocks probing the second while the first is full.
  const part = out.replace(/\.mp4$/i, ".part.mp4"), vpart = out.replace(/\.mp4$/i, ".video.part.mp4");
  const audioChunks = [];
  let ffp = null, ffErr = "", ffExit = null, vin = null;
  let width = 0, height = 0, frameBuf = null, frameU32 = null;
  const vHash = createHash("sha256"), aHash = createHash("sha256");
  const frameRows = [];
  const marksOut = fixedMarks.map((m) => ({ ...m, t: Math.round((m.frame / fps) * 1e4) / 1e4 }));
  let samples = 0, peak = 0, audioFramesWithSound = 0;
  const perFrameSamples = [];
  // audio drained during the warmup (and before it) is dropped: the file starts at the first captured frame
  const drain = () => {
    const ring = host.state?.audioRing;
    if (!Array.isArray(ring) || !ring.length) { if (Array.isArray(ring)) ring.length = 0; return null; }
    let n = 0;
    for (const c of ring) n += c.length;
    const a = new Int16Array(n);
    let p = 0;
    for (const c of ring) { a.set(c, p); p += c.length; }
    ring.length = 0;
    return a;
  };
  drain();
  const t0 = performance.now();
  let encodeWaitMs = 0;
  const exited = () => ffExit !== null;

  const start = (d) => {
    width = d.width, height = d.height;
    frameBuf = Buffer.allocUnsafe(width * height * 4);
    frameU32 = new Uint32Array(frameBuf.buffer, frameBuf.byteOffset, width * height);
  };
  const spawnFf = (pixFmt) => {
    const vf = [];
    if (scale > 1) vf.push(`scale=iw*${scale}:ih*${scale}:flags=neighbor`);
    vf.push("pad=ceil(iw/2)*2:ceil(ih/2)*2", "format=yuv420p");
    const argv = [
      "-hide_banner", "-nostdin", "-loglevel", "error", "-y",
      // raw inputs with their formats given: no probing (ffmpeg opens inputs one after the other, and probing the
      // audio pipe for seconds while the video pipe is full would deadlock both)
      "-f", "rawvideo", "-pix_fmt", pixFmt, "-s", `${width}x${height}`, "-framerate", fpsArg(fps), "-i", "pipe:0",
      "-vf", vf.join(","),
      "-c:v", "libx264", "-preset", preset, "-crf", String(crf), "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
      "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:v", "+bitexact", "-f", "mp4", vpart,
    ];
    ffp = spawn(ff.bin, argv, { stdio: ["pipe", "ignore", "pipe"] });
    vin = ffp.stdio[0];
    // a closed pipe after ffmpeg failed surfaces as its exit, not as an unhandled EPIPE
    vin.on("error", () => {});
    ffp.stderr.on("data", (b) => { ffErr = (ffErr + b.toString()).slice(-4000); });
    ffp.on("exit", (code, sig) => { ffExit = code ?? sig; });
  };
  const write = async (stream, buf) => {
    if (exited()) throw new Error(`${OP}: ffmpeg ended early (${ffExit}): ${ffErr.trim() || "no message"}`);
    if (!stream.write(buf)) {
      const t = performance.now();
      await waitForDrain(stream, ffp, 120000);
      if (!exited() && stream.writableNeedDrain) throw new Error(`${OP}: ffmpeg took no frame for 120 s (stuck): ${ffErr.trim() || "no message"}`);
      encodeWaitMs += performance.now() - t;
      if (exited()) throw new Error(`${OP}: ffmpeg ended early (${ffExit}): ${ffErr.trim() || "no message"}`);
    }
  };

  let cap;
  try {
    cap = await captureRange({
      host, op: "video", frames, warmup, input: args.input, steps: args.steps, commandsAt: args.commandsAt ?? [], commands: args.commands ?? [],
      maxMs: (args.maxSeconds ?? 900) * 1000, raw: true,
      onSize: start,
      beforeStep: tracker ? (f) => { if (f >= warmup) tracker.beforeStep(f); } : undefined,
      afterStep: (f) => { if (f < warmup) drain(); },
      onFrame: async (fb, i) => {
        if (!ffp) spawnFf(fb.ri === 0 ? "rgb0" : "bgr0");
        // a compact copy at width*4 a row, the unused byte set (it may carry anything), so the hash is the picture's
        const rowBytes = width * 4;
        if (fb.pitch === rowBytes) frameBuf.set(fb.pixels.subarray(0, rowBytes * height));
        else for (let y = 0; y < height; y++) frameBuf.set(fb.pixels.subarray(y * fb.pitch, y * fb.pitch + rowBytes), y * rowBytes);
        const pad = fb.ri === 0 || fb.ri === 2 ? 0xff000000 : 0; // byte 3 is the unused one in both layouts
        for (let k = 0; k < frameU32.length; k++) frameU32[k] |= pad;
        vHash.update(frameBuf);
        const fh = createHash("sha256").update(frameBuf).digest("hex").slice(0, 16);
        const a = drain();
        let n = 0;
        if (a && a.length) {
          n = a.length / 2;
          let pk = 0;
          for (let k = 0; k < a.length; k++) { const s = a[k] < 0 ? -a[k] : a[k]; if (s > pk) pk = s; }
          if (pk > 0) audioFramesWithSound++;
          if (pk > peak) peak = pk;
          const ab = Buffer.from(a.buffer, a.byteOffset, a.byteLength);
          aHash.update(ab);
          samples += n;
          audioChunks.push(Buffer.from(ab));
        }
        perFrameSamples.push(n);
        const row = { i, t: Math.round((i / fps) * 1e4) / 1e4, hash: fh };
        if (tracker) row.targets = tracker.read(i + warmup, width, height);
        for (const w of markWhen) {
          const hit = stopWhenHit(host, w.sw).hit;
          if (hit && !w.was) marksOut.push({ frame: i, t: row.t, ...w.mark, when: w.field });
          w.was = hit;
        }
        frameRows.push(row);
        await write(vin, Buffer.from(frameBuf)); // a copy: the stream may hold it past the next frame
      },
    });
  } catch (e) {
    try { ffp?.kill("SIGKILL"); } catch { /* gone */ }
    for (const f of [part, vpart]) try { fs.rmSync(f, { force: true }); } catch { /* none */ }
    throw e;
  }
  if (tracker) tracker.fill(frameRows, warmup, width, height);
  if (!ffp || cap.captured < 1) throw new Error(`${OP}: no frame was captured${cap.truncated ? ` (${cap.truncated})` : ""}`);
  // the audio runs exactly as long as the video: a short tail (a cart that queued less) is padded with silence
  const want = Math.round((cap.captured * rate) / fps);
  const padded = Math.max(0, want - samples);
  if (padded) audioChunks.push(Buffer.alloc(padded * 4));
  const te = performance.now();
  vin.end();
  await new Promise((res) => (exited() ? res() : ffp.on("exit", res)));
  if (ffExit !== 0) {
    for (const f of [part, vpart]) try { fs.rmSync(f, { force: true }); } catch { /* none */ }
    throw new Error(`${OP}: ffmpeg failed (${ffExit}): ${ffErr.trim() || "no message"}`);
  }
  // pass 2: the audio beside the encoded video, the video stream copied as it is
  const mux = spawn(ff.bin, [
    "-hide_banner", "-nostdin", "-loglevel", "error", "-y",
    "-i", vpart, "-f", "s16le", "-ar", String(rate), "-ac", "2", "-i", "pipe:0",
    "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", `${audioKbps}k`,
    "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact", "-movflags", "+faststart", "-f", "mp4", part,
  ], { stdio: ["pipe", "ignore", "pipe"] });
  let muxErr = "";
  mux.stderr.on("data", (b) => { muxErr = (muxErr + b.toString()).slice(-4000); });
  mux.stdin.on("error", () => {});
  const muxed = new Promise((res) => mux.on("exit", (code, sig) => res(code ?? sig)));
  for (const c of audioChunks) {
    if (mux.stdin.destroyed || mux.exitCode !== null || mux.signalCode !== null) break;
    if (!mux.stdin.write(c)) await waitForDrain(mux.stdin, mux);
  }
  mux.stdin.end();
  const muxCode = await muxed;
  try { fs.rmSync(vpart, { force: true }); } catch { /* none */ }
  if (muxCode !== 0) {
    try { fs.rmSync(part, { force: true }); } catch { /* none */ }
    throw new Error(`${OP}: ffmpeg mux failed (${muxCode}): ${muxErr.trim() || "no message"}`);
  }
  const finishMs = performance.now() - te;
  fs.renameSync(part, out);
  const fileHash = createHash("sha256").update(fs.readFileSync(out)).digest("hex");
  const bytes = fs.statSync(out).size;
  const duration = cap.captured / fps;
  const totalMs = performance.now() - t0;
  const outW = width * scale + ((width * scale) % 2), outH = height * scale + ((height * scale) % 2);
  marksOut.sort((a, b) => a.frame - b.frame);
  const firstFrame = cap.startFrame != null ? cap.startFrame + warmup + 1 : null;
  const sidecar = {
    format: "romdev-video-sidecar", version: 1,
    video: { file: path.basename(out), width: outW, height: outH, source: [width, height], scale, fps, frames: cap.captured, duration: Math.round(duration * 1e4) / 1e4, firstHostFrame: firstFrame },
    coords: "output video pixels, origin top left; a box is x, y (its top left), w, h, and its middle cx, cy; visible is false when it is off the picture or behind the camera",
    times: "t = i / fps seconds from the start of the video, the time of frame i in the mp4",
    targets: prepared.map((t) => ({ name: t.name, source: { ...t.spec, name: undefined } })),
    marks: marksOut,
    frames: frameRows,
  };
  fs.writeFileSync(sidecarPath, JSON.stringify(sidecar));
  const minSpf = perFrameSamples.length ? Math.min(...perFrameSamples) : 0, maxSpf = perFrameSamples.length ? Math.max(...perFrameSamples) : 0;
  return {
    op: "video", path: out, bytes, fileSha256: fileHash,
    frames: cap.captured, fps, duration: Math.round(duration * 1e4) / 1e4,
    width: outW, height: outH, source: [width, height], scale,
    framesHash: vHash.digest("hex"),
    audio: {
      sampleRate: rate, channels: 2, samples: samples + padded, seconds: Math.round(((samples + padded) / rate) * 1e4) / 1e4, fromHost: samples, paddedSamples: padded,
      hash: aHash.digest("hex"), peak, silent: peak === 0, framesWithSound: audioFramesWithSound,
      samplesPerFrame: { min: minSpf, max: maxSpf, expected: Math.round((rate / fps) * 100) / 100 },
      ...(samples > want ? { note: `the host queued ${samples - want} more samples than ${cap.captured} frames at ${fps} fps hold; the audio runs ${(((samples - want) / rate) * 1000).toFixed(1)} ms longer than the video` } : {}),
    },
    firstHostFrame: firstFrame, warmup,
    sidecar: { path: sidecarPath, targets: prepared.map((t) => t.name), marks: marksOut.length },
    encoder: { ffmpeg: ff.version, video: `libx264 ${preset} crf ${crf} yuv420p`, audio: `aac ${audioKbps}k` },
    ...(extra.start ? { start: extra.start } : {}),
    ...(cap.setup.length ? { setup: cap.setup } : {}),
    ...(cap.timedReplies.length ? { commandsAt: cap.timedReplies } : {}),
    ...(cap.truncated ? { truncated: cap.truncated } : {}),
    timing: { totalMs: Math.round(totalMs), captureFps: Math.round((cap.captured / (totalMs / 1000)) * 10) / 10, stepMs: cap.timing.stepMs, readMs: cap.timing.readAndFilterMs, frameWorkMs: cap.timing.analyseMs, encoderWaitMs: Math.round(encodeWaitMs), encoderFinishMs: Math.round(finishMs) },
  };
}

// frame({op:'video'}): a range of frames and the game audio from the same run, streamed into ffmpeg as one mp4,
// with a sidecar of tracked boxes and marks. Gates, each with a control that must fail:
//   - determinism: the same cart, seed and schedule twice give the same frame hash (and the same file); a
//     different schedule must give a different hash;
//   - A/V sync: the fixture's cue lights a small square and starts a tone on the same frame; in the mp4 every
//     cue's sound lands within one frame of its picture; the same mp4 with the audio moved 5 frames must fail;
//   - tracking: the kart's box from its debug field, and from its world point through the cart's view-projection
//     field, holds the orange kart in the decoded frames on many frames while it moves; the same box moved 40 px,
//     and a fixed box where the kart started, must fail;
//   - marks: markWhen puts a freeze on each cue frame.
// The fixture (test/fixtures/avsync.c) is a 2D cart: no GPU is used. GL and WebGPU carts are recorded by the
// same capture path (frame({op:'flash'}) covers them); a pool lane runs this op on real cartwheel games.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";
import { checkAvSync, checkBoxes } from "../src/host/video/verify-video.js";
import { projectPoint } from "../src/host/video/record-video.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CART = path.join(HERE, "fixtures", "avsync.wasc");
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "romdev-video-"));

let reg;
async function video(sk, args) {
  reg ??= await buildToolRegistry();
  const r0 = await runTool(reg.get("loadMedia"), { platform: "wasmcart", path: CART }, sk);
  assert.ok(r0.ok, r0.error);
  const r = await runTool(reg.get("frame"), { op: "video", ...args }, sk);
  assert.ok(r.ok, `frame video failed: ${r.error}`);
  return r.result.content ? JSON.parse(r.result.content[0].text) : r.result;
}
const TARGETS = [
  { name: "kart", field: "kart.box" },
  { name: "kartWorld", world: { field: "kart.world" }, viewProj: "cam.vp", box: { w: 28, h: 16 } },
  { name: "cue", rect: { x: 290, y: 10, w: 20, h: 20 } },
];
const ORANGE = (r, g, b) => r > 190 && g > 80 && g < 190 && b < 110;

test.after(() => { if (!process.env.ROMDEV_KEEP_VIDEO) fs.rmSync(DIR, { recursive: true, force: true }); clearHost("video-a"); clearHost("video-b"); clearHost("video-c"); });

test("projectPoint: a column-major world-to-clip matrix maps to frame pixels, behind the camera is not shown", () => {
  const m = new Array(16).fill(0);
  m[0] = 2 / 320, m[12] = -1, m[5] = -2 / 240, m[13] = 1, m[10] = 1, m[15] = 1;
  assert.deepEqual(projectPoint(m, [160, 120, 0], 320, 240), { x: 160, y: 120, front: true });
  assert.deepEqual(projectPoint(m, [0, 0, 0], 320, 240), { x: 0, y: 0, front: true });
  const behind = m.slice(); behind[15] = -1;
  assert.equal(projectPoint(behind, [1, 1, 0], 320, 240).front, false);
});

let A, B;
test("video: the same seed and schedule twice give the same frames, audio and file; another schedule does not", async () => {
  const args = { frames: 300, seed: 7, input: "20:right:100,160:left:80", targets: TARGETS, markWhen: [{ field: "cue.on", equals: 1, kind: "freeze", seconds: 1.5, label: "cue" }] };
  A = await video("video-a", { ...args, path: path.join(DIR, "a.mp4") });
  B = await video("video-b", { ...args, path: path.join(DIR, "b.mp4") });
  assert.equal(A.frames, 300); assert.equal(A.fps, 60); assert.equal(A.duration, 5);
  assert.equal(A.audio.samples, 240000); assert.equal(A.audio.seconds, 5); assert.equal(A.audio.silent, false);
  assert.equal(A.framesHash, B.framesHash, "two identical runs differ");
  assert.equal(A.audio.hash, B.audio.hash);
  assert.equal(A.fileSha256, B.fileSha256, "the mp4 bytes differ between identical runs");
  // control: a different schedule must change the hash
  const C = await video("video-c", { ...args, input: "20:left:100", path: path.join(DIR, "c.mp4") });
  assert.notEqual(C.framesHash, A.framesHash, "a different schedule gave the same frames: the hash proves nothing");
  // the start was the reload with the seed
  assert.equal(A.start.seed, 7);
  assert.ok(fs.statSync(A.path).size > 10000);
  // ffprobe agrees on what the result says
  const pr = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,width,height,r_frame_rate,nb_frames,sample_rate", "-of", "json", A.path], { encoding: "utf8" });
  const st = JSON.parse(pr.stdout).streams;
  const v = st.find((s) => s.codec_name === "h264"), a = st.find((s) => s.codec_name === "aac");
  assert.ok(v && a, pr.stdout);
  assert.equal(v.width, 320); assert.equal(v.height, 240); assert.equal(v.r_frame_rate, "60/1"); assert.equal(Number(v.nb_frames), 300);
  assert.equal(Number(a.sample_rate), 48000);
});

test("video: every cue's sound is within one frame of its picture in the mp4; audio moved 5 frames fails", async () => {
  const opts = { width: 320, height: 240, fps: 60, region: { x: 293, y: 13, w: 14, h: 14 } };
  const sync = await checkAvSync(A.path, opts);
  assert.ok(sync.cues >= 3, JSON.stringify(sync));
  assert.ok(sync.ok, `A/V out of sync: ${JSON.stringify(sync)}`);
  // control: the same file with the audio 5 frames late
  const late = path.join(DIR, "late.mp4");
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", A.path, "-map", "0:v", "-map", "0:a", "-c:v", "copy", "-af", `adelay=${(5000 / 60).toFixed(3)}:all=1`, "-c:a", "aac", late]);
  assert.equal(r.status, 0, String(r.stderr));
  const bad = await checkAvSync(late, opts);
  assert.equal(bad.ok, false, `a 5-frame offset passed: ${JSON.stringify(bad)}`);
  assert.ok(bad.worstOffsetFrames >= 4, JSON.stringify(bad));
});

test("video: the sidecar's kart boxes hold the kart while it moves; a moved box and a fixed box fail", async () => {
  const side = JSON.parse(fs.readFileSync(A.sidecar.path, "utf8"));
  assert.equal(side.frames.length, 300);
  assert.deepEqual(side.targets.map((t) => t.name), ["kart", "kartWorld", "cue"]);
  // frames where the kart is wholly on the picture, every 15th
  const whole = (b) => b.visible && b.x >= 0 && b.y >= 0 && b.x + b.w <= 320 && b.y + b.h <= 240;
  const pick = (name, dx = 0) => new Map(side.frames.filter((f) => f.i % 15 === 7 && whole(f.targets.kart)).map((f) => [f.i, { ...f.targets[name], x: f.targets[name].x + dx }]));
  const moved = [...pick("kart").values()];
  const spread = Math.max(...moved.map((b) => b.x)) - Math.min(...moved.map((b) => b.x)) + Math.max(...moved.map((b) => b.y)) - Math.min(...moved.map((b) => b.y));
  assert.ok(spread > 100, `the kart hardly moved (${spread} px): the check would prove little`);
  const opts = { width: 320, height: 240, isThing: ORANGE };
  for (const name of ["kart", "kartWorld"]) {
    const rows = await checkBoxes(A.path, { ...opts, boxes: pick(name) });
    assert.ok(rows.length >= 12, `only ${rows.length} frames with the kart wholly on the picture`);
    for (const r of rows) {
      assert.ok(r.thingPx > 200, `${name} frame ${r.frame}: only ${r.thingPx} kart pixels`);
      assert.ok(r.inside >= 0.95 && r.fill >= 0.6, `${name} frame ${r.frame}: box ${JSON.stringify(r.box)} holds ${r.inside} of the kart, fill ${r.fill}`);
    }
  }
  // controls: the box 40 px off, and a fixed box where the kart started
  const off = await checkBoxes(A.path, { ...opts, boxes: pick("kart", 40) });
  assert.ok(off.every((r) => r.inside < 0.5), `a box 40 px off held the kart: ${JSON.stringify(off.filter((r) => r.inside >= 0.5)[0])}`);
  const first = side.frames[0].targets.kart;
  const fixed = await checkBoxes(A.path, { ...opts, boxes: new Map([...pick("kart").keys()].map((i) => [i, first])) });
  assert.ok(fixed.filter((r) => r.inside >= 0.95).length <= 2, "a fixed box held the moving kart on most frames");
});

test("video: markWhen marks each cue frame; times are frame / fps", () => {
  const side = JSON.parse(fs.readFileSync(A.sidecar.path, "utf8"));
  assert.ok(side.marks.length >= 3, JSON.stringify(side.marks));
  for (const m of side.marks) {
    assert.equal(m.kind, "freeze"); assert.equal(m.seconds, 1.5); assert.equal(m.label, "cue");
    assert.equal(m.t, Math.round((m.frame / 60) * 1e4) / 1e4);
    assert.equal((m.frame + 1 - 45) % 90, 0, `mark at ${m.frame} is not a cue frame`);
  }
});

// A command target on a host that answers like cartwheel's `screen`: at the start of each frame, about the frame
// drawn before. With lag 1 every row gets the box of its own frame; with lag 0 (the control) every box is a frame
// late, which a moving thing shows.
function fakeChannelHost() {
  const mem = new Uint8Array(8192);
  const CMD = 0, REPLY = 1024;
  const vals = { "dbg.cmd_seq": 0, "dbg.reply_seq": 0, "dbg.reply_len": 0 };
  let frame = 0, handled = 0;
  const thingAt = (f) => ({ x: 10 + 3 * f, y: 20, w: 8, h: 6 }); // drawn in frame f
  return {
    frame: () => frame,
    thingAt,
    readDebugState: () => [{ name: "dbg.cmd", valuePtr: CMD, len: 1024 }, { name: "dbg.reply", valuePtr: REPLY, len: 4096 }, ...Object.keys(vals).map((n) => ({ name: n }))],
    readDebugValue: (n) => ({ value: vals[n] }),
    writeDebugValue: (n, v) => { vals[n] = v; },
    readMemory: (o, n) => mem.slice(o, o + n),
    writeMemory: (o, b) => mem.set(b, o),
    stepFrames() {
      // the frame's start: answer a new request about the frame drawn before, then draw this one
      if (vals["dbg.cmd_seq"] !== handled) {
        handled = vals["dbg.cmd_seq"];
        const text = Buffer.from(mem.slice(CMD, CMD + 1024)).toString("utf8").split("\0")[0];
        const body = Buffer.from(JSON.stringify({ drawn_frame: frame - 1, request: text, nodes: [{ ...thingAt(frame - 1), visible: true }] }));
        mem.set(body, REPLY);
        vals["dbg.reply_len"] = body.length; vals["dbg.reply_seq"] = handled;
      }
      frame++;
    },
  };
}

test("command target: lag 1 places each reply on the frame it describes; lag 0 (the control) is a frame late", async () => {
  const { createTracker, prepareTargets } = await import("../src/host/video/record-video.js");
  for (const lag of [1, 0]) {
    const h = fakeChannelHost();
    h.stepFrames(); // frame 0 drawn
    const prepared = prepareTargets([{ name: "thing", command: "screen Thing", path: "nodes.0", lag }], h);
    const tr = createTracker(h, prepared);
    const rows = [];
    for (let i = 0; i < 20; i++) {
      tr.beforeStep(i);
      h.stepFrames(); // draws frame i + 1, the captured frame i
      rows.push({ i, targets: tr.read(i, 320, 240) });
    }
    tr.fill(rows, 0, 320, 240);
    // captured frame i is the host's frame i + 1
    const right = rows.filter((r) => r.targets.thing.x === h.thingAt(r.i + 1).x && !r.targets.thing.staleFrames).length;
    if (lag === 1) assert.ok(right >= 19, `lag 1: ${right} of 20 rows hold their own frame's box`);
    else assert.equal(right, 0, `lag 0 must be a frame late on every row, ${right} were not`);
  }
});

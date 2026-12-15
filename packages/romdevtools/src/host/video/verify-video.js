// Read an mp4 back for checks: its frames as RGB and its audio as samples, decoded by ffmpeg through pipes, plus
// the checks frame({op:'video'})'s gates run on them (A/V sync of a cue, a tracked box against the picture).
//
// Plain JS ESM + JSDoc.

import { spawn } from "node:child_process";
import { findFfmpeg } from "./record-video.js";

/**
 * Every frame of the video as RGB24, handed to onFrame(rgb, index) in order.
 * @param {string} file @param {number} width @param {number} height
 * @param {(rgb: Buffer, i: number) => void} onFrame
 */
export function decodeFrames(file, width, height, onFrame) {
  const ff = findFfmpeg();
  return new Promise((resolve, reject) => {
    const p = spawn(ff.bin, ["-hide_banner", "-nostdin", "-loglevel", "error", "-i", file, "-map", "0:v:0", "-f", "rawvideo", "-pix_fmt", "rgb24", "-fps_mode", "passthrough", "pipe:1"], { stdio: ["ignore", "pipe", "pipe"] });
    const size = width * height * 3;
    let buf = Buffer.alloc(0), i = 0, err = "";
    p.stdout.on("data", (b) => {
      buf = buf.length ? Buffer.concat([buf, b]) : b;
      while (buf.length >= size) { onFrame(buf.subarray(0, size), i++); buf = buf.subarray(size); }
    });
    p.stderr.on("data", (b) => { err += b; });
    p.on("exit", (c) => (c === 0 ? resolve(i) : reject(new Error(`ffmpeg decode of ${file} failed (${c}): ${err.trim()}`))));
  });
}

/** The audio track as mono s16 at its own rate (the mean of the two channels). */
export function decodeAudio(file, rate = 48000) {
  const ff = findFfmpeg();
  return new Promise((resolve, reject) => {
    const p = spawn(ff.bin, ["-hide_banner", "-nostdin", "-loglevel", "error", "-i", file, "-map", "0:a:0", "-f", "s16le", "-ac", "1", "-ar", String(rate), "pipe:1"], { stdio: ["ignore", "pipe", "pipe"] });
    const parts = [];
    let err = "";
    p.stdout.on("data", (b) => parts.push(b));
    p.stderr.on("data", (b) => { err += b; });
    p.on("exit", (c) => {
      if (c !== 0) return reject(new Error(`ffmpeg audio decode of ${file} failed (${c}): ${err.trim()}`));
      const b = Buffer.concat(parts);
      resolve(new Int16Array(b.buffer, b.byteOffset, Math.floor(b.length / 2)));
    });
  });
}

/** Onsets: the first index of each run of true values (runs closer than `gap` merge). */
function onsets(flags, gap) {
  const out = [];
  let last = -Infinity;
  for (let i = 0; i < flags.length; i++) if (flags[i]) { if (i - last > gap) out.push(i); last = i; }
  return out;
}

/**
 * A/V sync of a cue that lights a screen region and starts a sound on the same frame: each lit onset (frames whose
 * region mean passes `level`) is paired with the nearest sound onset (|sample| over `threshold` after silence), and
 * the offset is given in frames. ok when every cue pairs and every offset is within `maxFrames`.
 */
export async function checkAvSync(file, { width, height, fps, rate = 48000, region, level = 180, threshold = 2000, maxFrames = 1 }) {
  const lit = [];
  await decodeFrames(file, width, height, (rgb) => {
    let s = 0, n = 0;
    for (let y = region.y; y < region.y + region.h; y++) for (let x = region.x; x < region.x + region.w; x++) { const o = (y * width + x) * 3; s += rgb[o] + rgb[o + 1] + rgb[o + 2]; n += 3; }
    lit.push(s / n > level);
  });
  const audio = await decodeAudio(file, rate);
  const loud = new Uint8Array(audio.length);
  for (let i = 0; i < audio.length; i++) loud[i] = Math.abs(audio[i]) > threshold ? 1 : 0;
  const vOn = onsets(lit, 2), aOn = onsets(loud, rate / 20);
  const pairs = vOn.map((f) => {
    const tv = f / fps;
    let best = null;
    for (const s of aOn) { const d = s / rate - tv; if (!best || Math.abs(d) < Math.abs(best.d)) best = { s, d }; }
    return { frame: f, videoS: Math.round(tv * 1e4) / 1e4, audioS: best ? Math.round((best.s / rate) * 1e4) / 1e4 : null, offsetFrames: best ? Math.round(best.d * fps * 100) / 100 : null };
  });
  const worst = pairs.reduce((m, p) => Math.max(m, p.offsetFrames == null ? Infinity : Math.abs(p.offsetFrames)), 0);
  return { ok: vOn.length > 0 && vOn.length === aOn.length && worst <= maxFrames, cues: vOn.length, sounds: aOn.length, worstOffsetFrames: worst, pairs };
}

/**
 * How well boxes hold a thing of a known colour, frame by frame: for each checked frame, the share of the
 * thing's pixels inside the box (`inside`) and the share of the box the thing covers (`fill`).
 * @param {(r:number,g:number,b:number)=>boolean} isThing
 * @param {Map<number,{x:number,y:number,w:number,h:number}>} boxes - frame index -> box in video pixels
 */
export async function checkBoxes(file, { width, height, boxes, isThing, pad = 2 }) {
  const rows = [];
  await decodeFrames(file, width, height, (rgb, i) => {
    const b = boxes.get(i);
    if (!b) return;
    let all = 0, inside = 0;
    const x0 = Math.floor(b.x - pad), y0 = Math.floor(b.y - pad), x1 = Math.ceil(b.x + b.w + pad), y1 = Math.ceil(b.y + b.h + pad);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 3;
      if (!isThing(rgb[o], rgb[o + 1], rgb[o + 2])) continue;
      all++;
      if (x >= x0 && x < x1 && y >= y0 && y < y1) inside++;
    }
    const area = Math.max(1, b.w * b.h);
    rows.push({ frame: i, box: b, thingPx: all, inside: all ? Math.round((inside / all) * 1000) / 1000 : 0, fill: Math.round(Math.min(1, inside / area) * 1000) / 1000 });
  });
  return rows;
}

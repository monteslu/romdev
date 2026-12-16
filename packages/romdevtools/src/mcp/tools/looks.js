// Looks: debug commands, screenshots and field reads at chosen frames INSIDE
// one range, with every reply returned in the same response.
//
// A gate that looks at a cart at frames it knows before the run (a screenshot
// and the cart's `notes` reply every 15 frames; `hud labels 0`, a shot,
// `hud labels 1`) used to make each look its own requests: a step to get
// there, a screenshot, a wasm({op:'command'}) per command. Thousands of
// requests a run. With `looks` the run is ONE request: the range op stops at
// each look's frame, does what the look lists, and goes on.
//
//   looks: [{frame: 150, shot: '/abs/a.png', commands: ['notes']},
//           {frame: 165, commands: ['hud labels 0', {shot: {path: '/abs/b.png', crop: {x, y, w, h}}}, 'hud labels 1'], fields: ['hud.n']}]
//
// `frame` counts the frames of the call (0 = before its first frame). At that
// frame the look takes its `shot`, reads its `fields`, then runs its
// `commands` in order: a string is a debug command, posted and answered before
// the next (as wasm({op:'command'}) does: the cart answers at the start of its
// next frame, so the reply describes the frame the shot shows, and about one
// frame runs per command); {shot} and {fields} items take a picture or read
// fields at that point in the list. The frames the commands run are frames of
// the range: the schedule stays absolute, so a look at frame 165 is frame 165
// of the call whatever the earlier looks ran. A reply that is an error stops
// the call naming the look and the text (fail fast); so does a look whose
// frame the call has already passed (the commands of the look before it ran
// past it).
//
// Plain JS ESM + JSDoc.

import fs from "node:fs";
import path from "node:path";
import { cropPng } from "romdev-core-host/framebuffer-png.js";
import { postDebugCommand, takeDebugReply, isErrorReply } from "../../host/debug-channel.js";
import { readFields } from "./step-fields.js";

export const MAX_LOOKS = 20000;

const SHAPE = "looks:[{frame, shot?:'/abs/x.png' | {path, crop?:{x,y,w,h}}, fields?:['name'], commands?:['notes', {shot}, {fields:[...]}, ...], maxFrames?}] (frame counts the call's frames, 0 = before its first)";

function parseShot(s, where, tool) {
  const o = typeof s === "string" ? { path: s } : s;
  if (!o || typeof o !== "object" || typeof o.path !== "string" || !path.isAbsolute(o.path)) {
    throw new Error(`${tool}: ${where}: a shot is an absolute PNG path or {path:'/abs/x.png', crop?:{x,y,w,h}}`);
  }
  if (o.crop != null && (typeof o.crop !== "object" || ["x", "y", "w", "h"].some((k) => o.crop[k] != null && !(Number.isInteger(o.crop[k]) && o.crop[k] >= 0)))) {
    throw new Error(`${tool}: ${where}: crop is {x, y, w, h} in whole frame pixels`);
  }
  return { kind: "shot", path: o.path, ...(o.crop ? { crop: o.crop } : {}) };
}

function parseNames(names, where, tool) {
  if (!Array.isArray(names) || !names.length || names.some((n) => typeof n !== "string")) {
    throw new Error(`${tool}: ${where}: fields is a non-empty array of debug field names (wasm({op:'debugState'}) lists them; 'wasm.memory' is the cart's memory)`);
  }
  return names;
}

/**
 * Validate `looks` into a frame-ordered plan: [{index, frame, items:[{kind:'shot'|'fields'|'command', ...}], maxFrames}].
 * @param {any} looks
 * @param {string} tool
 * @param {{maxFrame?: number}} [opts]  the last frame the range can reach (a look past it is an error)
 */
export function parseLooks(looks, tool, { maxFrame = Infinity } = {}) {
  if (looks == null) return null;
  if (!Array.isArray(looks) || !looks.length) throw new Error(`${tool}: \`looks\` must be a non-empty array: ${SHAPE}`);
  if (looks.length > MAX_LOOKS) throw new Error(`${tool}: ${looks.length} looks is over the ${MAX_LOOKS} cap: split the range`);
  const plan = looks.map((l, index) => {
    const where = `looks[${index}]`;
    if (!l || typeof l !== "object" || Array.isArray(l)) throw new Error(`${tool}: ${where} is not an object: ${SHAPE}`);
    if (!Number.isInteger(l.frame) || l.frame < 0) throw new Error(`${tool}: ${where}: \`frame\` must be a whole frame of the call, 0 or more`);
    if (l.frame > maxFrame) throw new Error(`${tool}: ${where}: frame ${l.frame} is past the range's ${maxFrame} frames`);
    const items = [];
    if (l.shot != null) items.push(parseShot(l.shot, where, tool));
    if (l.fields != null) items.push({ kind: "fields", names: parseNames(l.fields, where, tool) });
    if (l.commands != null) {
      if (!Array.isArray(l.commands)) throw new Error(`${tool}: ${where}: \`commands\` is an array of command strings, {shot} and {fields} items`);
      l.commands.forEach((c, j) => {
        const w = `${where}.commands[${j}]`;
        if (typeof c === "string") items.push({ kind: "command", text: c });
        else if (c && typeof c === "object" && c.shot != null) items.push(parseShot(c.shot, w, tool));
        else if (c && typeof c === "object" && c.fields != null) items.push({ kind: "fields", names: parseNames(c.fields, w, tool) });
        else throw new Error(`${tool}: ${w}: a command string, {shot: path | {path, crop}} or {fields: [...]}`);
      });
    }
    if (!items.length) throw new Error(`${tool}: ${where} does nothing: give it a shot, fields or commands`);
    const maxFrames = l.maxFrames ?? 8;
    if (!Number.isInteger(maxFrames) || maxFrames < 1 || maxFrames > 600) throw new Error(`${tool}: ${where}: maxFrames (frames to wait for each reply) is 1-600`);
    return { index, frame: l.frame, items, maxFrames };
  });
  for (let i = 1; i < plan.length; i++) {
    if (plan[i].frame < plan[i - 1].frame) throw new Error(`${tool}: looks must be in frame order: looks[${i}] (frame ${plan[i].frame}) comes before looks[${i - 1}] (frame ${plan[i - 1].frame})`);
  }
  return plan;
}

/**
 * Runs a look plan against a range. `pos` is the call's frame counter (the
 * caller adds the frames it steps; the looks add the frames their commands run).
 */
export class LookRunner {
  /**
   * @param {object} host
   * @param {ReturnType<typeof parseLooks>} plan
   * @param {string} tool
   */
  constructor(host, plan, tool, trace) {
    this.trace = trace;
    this.host = host;
    this.plan = plan ?? [];
    this.tool = tool;
    this.pos = 0;
    this.next = 0;
    this.results = [];
    for (const d of new Set(this.plan.flatMap((l) => l.items.filter((it) => it.kind === "shot").map((it) => path.dirname(it.path))))) fs.mkdirSync(d, { recursive: true });
  }

  /** The frame of the next look, or Infinity. */
  nextFrame() { return this.next < this.plan.length ? this.plan[this.next].frame : Infinity; }

  /** Run every look due at the current frame (fail fast on one the call has passed). */
  async fireDue() {
    while (this.next < this.plan.length && this.plan[this.next].frame <= this.pos) {
      const look = this.plan[this.next];
      if (look.frame < this.pos) {
        const prev = this.results[this.results.length - 1];
        throw new Error(`${this.tool}: looks[${look.index}] is at frame ${look.frame}, but the call is already at frame ${this.pos}${prev ? ` (the commands of looks[${prev.look}] at frame ${prev.frame} ran ${prev.framesRun} frames)` : ""}: move it to frame ${this.pos} or later`);
      }
      this.next++;
      await this.run(look);
      if (this.trace?.stopped) break;
    }
  }

  async shoot(it) {
    const start = performance.now();
    const s = await this.host.screenshot();
    let b64 = s.pngBase64, width = s.width, height = s.height;
    if (it.crop) { const c = cropPng(b64, it.crop); b64 = c.base64; width = c.width; height = c.height; }
    fs.writeFileSync(it.path, Buffer.from(b64, "base64"));
    if (this.trace) this.trace.timing.captureMs += performance.now()-start;
    return { path: it.path, width, height };
  }

  async run(look) {
    const host = this.host;
    const r = { look: look.index, frame: look.frame, frameCount: host.status?.frameCount ?? null };
    const shots = [], replies = [], reads = [];
    let fields = null, framesRun = 0;
    for (const it of look.items) {
      if (it.kind === "shot") shots.push(await this.shoot(it));
      else if (it.kind === "fields") {
        const got = readFields(host, it.names);
        if (!fields && !replies.length) fields = got;
        else reads.push({ afterReplies: replies.length, fields: got });
      } else {
        const seq = postDebugCommand(host, it.text);
        let reply, n = 0;
        while ((reply = takeDebugReply(host, seq)) === undefined && n < look.maxFrames) {
          const got = this.trace ? await this.trace.step() : await host.stepFrames(1);
          n++;
          if (this.trace?.stopped) {
            reply = takeDebugReply(host,seq);
            break;
          }
          if (!got) break;
        }
        framesRun += n; this.pos += n;
        if (reply === undefined && this.trace?.stopped) break;
        if (reply === undefined) throw new Error(`${this.tool}: looks[${look.index}] (frame ${look.frame}): '${it.text}' got no reply after ${n} frames (is the host paused, or does the cart lack a debug channel?)`);
        replies.push({ text: it.text, reply, framesRun: n });
        if (isErrorReply(reply)) throw new Error(`${this.tool}: looks[${look.index}] (frame ${look.frame}): '${it.text}' answered an error: ${JSON.stringify(reply).slice(0, 1000)} (${this.results.length} looks done before it)`);
      }
      if (this.trace?.stopped) break;
    }
    if (shots.length) r.shots = shots;
    if (fields) r.fields = fields;
    if (reads.length) r.reads = reads;
    if (replies.length) { r.replies = replies; r.framesRun = framesRun; }
    this.results.push(r);
    return r;
  }

  /**
   * Step to frame `end` of the call, firing the looks on the way.
   * @param {number} end
   * @param {(n:number) => Promise<{framesRun:number, stopped?:any}>} step  steps n frames (stopWhen inside)
   * @returns {Promise<{stopped:any, short?:boolean}>}
   */
  async runTo(end, step) {
    for (;;) {
      if (this.trace?.stopped) return { stopped:this.trace.stopped };
      await this.fireDue();
      if (this.trace?.stopped) return { stopped:this.trace.stopped };
      if (this.pos >= end) return { stopped: null };
      const want = Math.min(end, this.nextFrame(), this.trace ? this.pos+1 : Infinity) - this.pos;
      const r = await step(want);
      this.pos += r.framesRun;
      if (r.stopped) return { stopped: r.stopped };
      if (r.framesRun < want) return { stopped: null, short: true };
    }
  }

  /** The response fields: each look's result, and how many were not reached (a stop before them). */
  report() {
    const notReached = this.plan.length - this.next;
    return { lookResults: this.results, ...(notReached ? { looksNotReached: notReached } : {}) };
  }
}

/** The `looks` argument's schema (zod passed in, as the tool registries do). */
export function looksSchema(z, ops) {
  const crop = z.object({ x: z.number().int().min(0).optional(), y: z.number().int().min(0).optional(), w: z.number().int().min(1).optional(), h: z.number().int().min(1).optional() });
  const shot = z.union([z.string(), z.object({ path: z.string(), crop: crop.optional() })]);
  return z.array(z.object({
    frame: z.number().int().min(0),
    shot: shot.optional(),
    fields: z.array(z.string()).optional(),
    commands: z.array(z.union([z.string(), z.object({ shot }), z.object({ fields: z.array(z.string()) })])).optional(),
    maxFrames: z.number().int().min(1).max(600).optional(),
  })).max(MAX_LOOKS).optional().describe(
    `${ops}: commands, screenshots and reads at chosen frames INSIDE this one range, every reply returned: ` +
    "[{frame, shot?:'/abs/x.png' | {path, crop:{x,y,w,h}}, fields?:[names], commands?:['notes', {shot:'/abs/y.png'}, 'hud labels 0', {fields:[...]}], maxFrames?}]. " +
    "`frame` counts the call's frames (0 = before its first; in frame order). At it the look takes `shot`, reads `fields`, then runs `commands` in order: a string is a debug command answered before the next " +
    "(the cart answers at the start of its next frame, so the reply describes the frame the shot shows; about one frame each, counted in the range, so the schedule stays absolute); " +
    "{shot} / {fields} items take a picture or read at that point. Returns lookResults[{look, frame, frameCount, shots[{path}], fields, replies[{text, reply, framesRun}], reads}] " +
    "(looksNotReached when stopWhen ended the range first). An error reply, or a look at a frame the earlier looks' commands already passed, fails the call naming it. " +
    "One request for a whole schedule of looks: never a step, a screenshot and a command per look.",
  );
}

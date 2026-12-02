// input({op:'policy'}): a closed-loop input policy run inside the host, so a bot
// that reacts to the screen plays a whole stretch of frames in ONE request.
//
// A range with an input schedule (input({op:'sequence'}), frame({op:'timing'})
// ...) cannot express a bot whose next stick depends on what it saw at the end
// of the last stretch, so such bots looped a step plus a read per look: about
// 2,500 looks and over 5,000 requests for one level of a shooter. The policy
// moves that loop here. Every `every` frames (or the `hold` the script asks
// for) the host reads the named debug fields, hands them to the caller's JS
// function with the earlier looks (`delay` of them: a reaction time), holds
// the ports it returns until the next look, and stops on a field condition,
// on the script's own say, or at the frame budget.
//
// The script runs in a node:vm context of its own: no require, no import, no
// process, no timers, no Date, no eval or Function from strings, and a time
// limit on every call. Math.random and the global rng() are seeded by `seed`,
// so a run is a function of the cart, the seed and the script.
//
// Plain JS ESM + JSDoc.

import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import { readFields, parseStopWhen, stepUntil } from "./step-fields.js";
import { parseLooks, LookRunner } from "./looks.js";
import { runDebugCommands } from "../../host/debug-channel.js";

const TOOL = "input({op:'policy'})";
export const POLICY_DEFAULTS = { every: 6, delay: 0, seed: 1, timeoutMs: 250 };
const MAX_LOGS = 1000;
const MAX_SHOTS = 500;

/* The sandbox prelude: a seeded rng (mulberry32) as rng() and Math.random, and
   no clock or other nondeterministic or outward-reaching globals. */
const PRELUDE = `"use strict";
(() => {
  let s = (__seed >>> 0) || 1;
  const rng = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  Object.defineProperty(globalThis, "rng", { value: rng, enumerable: true });
  Object.defineProperty(Math, "random", { value: rng });
  for (const k of ["Date", "console", "WebAssembly", "SharedArrayBuffer", "Atomics", "FinalizationRegistry", "WeakRef"]) delete globalThis[k];
  delete globalThis.__seed;
})();`;

/* One look: the current fields, the history (oldest first, at most __delay
   looks, a separate copy the script cannot have changed), the look info. */
const STEP = `(() => {
  const f = JSON.parse(__in), t = JSON.parse(__t), h = __hist.slice();
  __hist.push(JSON.parse(__in));
  while (__hist.length > __delay) __hist.shift();
  const r = __policy(f, h, t);
  if (r && typeof r.then === "function") throw new Error("the policy returned a promise: it must return {ports, pointer?, commands?, hold?, stop?, log?, shot?, result?} synchronously");
  return r === undefined ? "null" : JSON.stringify(r);
})()`;

/**
 * Compile a policy script in a fresh sandbox.
 * @param {string} source  a JS expression that evaluates to a function (fields, history, t) => ({ports, hold?, stop?, log?, shot?, result?})
 * @param {{seed?: number, timeoutMs?: number, delay?: number}} [opts]
 * @returns {{decide: (fields: object, t: object) => any, ms: () => number}}
 */
export function compilePolicy(source, { seed = POLICY_DEFAULTS.seed, timeoutMs = POLICY_DEFAULTS.timeoutMs, delay = POLICY_DEFAULTS.delay } = {}) {
  if (typeof source !== "string" || !source.trim()) {
    throw new Error(`${TOOL}: \`script\` is required: JS source of a function, e.g. "(fields, history, t) => ({ports:[{right: fields['hero.x'] < 10}]})" (an IIFE that returns the function keeps state between looks in its closure)`);
  }
  const ctx = vm.createContext({ __seed: seed, __delay: delay, __hist: [] }, {
    name: "romdev-policy",
    codeGeneration: { strings: false, wasm: false },
    microtaskMode: "afterEvaluate",
  });
  new vm.Script(PRELUDE, { filename: "policy-prelude.js" }).runInContext(ctx, { timeout: timeoutMs });
  let fn;
  try {
    fn = new vm.Script(`(${source}\n)`, { filename: "policy.js" }).runInContext(ctx, { timeout: timeoutMs });
  } catch (e) {
    throw new Error(`${TOOL}: the script did not compile or its set-up threw: ${e?.message ?? e}`);
  }
  if (typeof fn !== "function") throw new Error(`${TOOL}: the script must evaluate to a function (fields, history, t) => ({ports, ...}); it evaluated to ${fn === null ? "null" : typeof fn}`);
  ctx.__policy = fn;
  const step = new vm.Script(STEP, { filename: "policy-step.js" });
  let spent = 0;
  return {
    decide(fields, t) {
      ctx.__in = JSON.stringify(fields);
      ctx.__t = JSON.stringify(t);
      const t0 = performance.now();
      let out;
      try {
        out = step.runInContext(ctx, { timeout: timeoutMs });
      } catch (e) {
        const msg = String(e?.message ?? e);
        throw new Error(`${TOOL}: the script threw at look ${t.look} (frame ${t.frame}): ${/timed out/i.test(msg) ? `it ran past timeoutMs (${timeoutMs} ms) on one look` : msg}`);
      } finally {
        spent += performance.now() - t0;
      }
      return JSON.parse(out);
    },
    ms: () => spent,
  };
}

/**
 * Validate the shots clause: {dir, at?: [frame], every?: n, end?: bool, prefix?}.
 * Frames count from the start of the policy run.
 */
export function parseShots(shots) {
  if (shots == null) return null;
  const bad = (why) => new Error(`${TOOL}: shots ${why}: pass {dir:'/abs/dir', at:[600, 1200], every?:N, end?:true, prefix?:'look'} (frames count from the start of the run; the script can also return shot:true at a look)`);
  if (typeof shots !== "object" || Array.isArray(shots)) throw bad("must be an object");
  if (typeof shots.dir !== "string" || !path.isAbsolute(shots.dir)) throw bad("needs `dir`, an absolute directory");
  const at = shots.at ?? [];
  if (!Array.isArray(at) || at.some((f) => !Number.isInteger(f) || f < 0)) throw bad("`at` must be whole frame numbers");
  if (shots.every !== undefined && (!Number.isInteger(shots.every) || shots.every < 1)) throw bad("`every` must be a whole number of frames, 1 or more");
  const prefix = shots.prefix ?? "policy";
  if (typeof prefix !== "string" || /[\\/]/.test(prefix)) throw bad("`prefix` must be a plain file-name prefix");
  return { dir: shots.dir, at: [...new Set(at)].sort((a, b) => a - b), every: shots.every ?? 0, end: shots.end === true, prefix };
}

/** The next scheduled shot frame strictly after `after`, or Infinity. */
function nextShot(sh, after) {
  if (!sh) return Infinity;
  let n = Infinity;
  for (const f of sh.at) if (f > after) { n = f; break; }
  if (sh.every) n = Math.min(n, (Math.floor(after / sh.every) + 1) * sh.every);
  return n;
}

function validPorts(ports, look) {
  if (!Array.isArray(ports) || ports.length < 1 || ports.length > 4 || ports.some((p) => !p || typeof p !== "object" || Array.isArray(p))) {
    throw new Error(`${TOOL}: look ${look}: \`ports\` must be an array of 1-4 pad objects ([{south:true, axes:{lx:0.5}}, {}])`);
  }
  return ports;
}

/** A pointer the script returned ({x, y, left?, right?, id?, active?}, as input({op:'pointer'})), checked and normalised. */
function validPointer(p, look) {
  if (!p || typeof p !== "object" || Array.isArray(p) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
    throw new Error(`${TOOL}: look ${look}: \`pointer\` must be {x, y, left?, right?, id?, active?} in cart pixels (id 0 = mouse, 1-9 = touch fingers; active:false lifts a finger)`);
  }
  const id = p.id == null ? 0 : p.id;
  if (!Number.isInteger(id) || id < 0 || id > 9) throw new Error(`${TOOL}: look ${look}: pointer \`id\` must be 0-9 (0 = mouse, 1-9 = touch fingers)`);
  return { id, x: Math.round(p.x), y: Math.round(p.y), left: !!p.left, right: !!p.right, active: p.active !== false };
}

/**
 * Run a policy on `host`.
 * @param {object} host  a host with stepFrames, setInput and readDebugValue
 * @param {object} args  {script, fields, every?, delay?, maxFrames, seed?, timeoutMs?, stopWhen?, shots?, ports?, release?}
 * @param {{keysFor?: Function}} [hooks]
 */
export async function runPolicy(host, args, hooks = {}) {
  const names = args.fields ?? [];
  if (!Array.isArray(names) || names.some((n) => typeof n !== "string")) throw new Error(`${TOOL}: \`fields\` must be an array of debug field names (wasm({op:'debugState'}) lists them), read at every look`);
  const every = args.every ?? POLICY_DEFAULTS.every;
  const delay = args.delay ?? POLICY_DEFAULTS.delay;
  const seed = args.seed ?? POLICY_DEFAULTS.seed;
  const timeoutMs = args.timeoutMs ?? POLICY_DEFAULTS.timeoutMs;
  const maxFrames = args.maxFrames;
  if (!Number.isInteger(every) || every < 1) throw new Error(`${TOOL}: \`every\` must be a whole number of frames, 1 or more (the frames between looks)`);
  if (!Number.isInteger(delay) || delay < 0) throw new Error(`${TOOL}: \`delay\` must be 0 or more looks (how many earlier looks the script gets as history)`);
  if (!Number.isInteger(maxFrames) || maxFrames < 1) throw new Error(`${TOOL}: \`maxFrames\` is required: the frame budget of the run (it stops there if nothing stops it before)`);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10000) throw new Error(`${TOOL}: \`timeoutMs\` must be 1-10000 (the time limit on one look's call)`);
  const sw = parseStopWhen(args.stopWhen, TOOL);
  const sh = parseShots(args.shots);
  if (sh) fs.mkdirSync(sh.dir, { recursive: true });
  const policy = compilePolicy(args.script, { seed, timeoutMs, delay });
  // looks at fixed frames of the run (looks.js), and the script's own commands (replies in the next look's t.replies)
  const lookPlan = parseLooks(args.looks, TOOL, { maxFrame: maxFrames });
  const looker = new LookRunner(host, lookPlan, TOOL);
  let pendingReplies = null, commandFrames = 0;

  const startFrame = host.status?.frameCount ?? 0;
  const t0 = performance.now();
  const logs = [], shots = [];
  let logsDropped = 0, framesRun = 0, looks = 0, stopped = null, result, held = null, keysHeld = null, keyReport = null, nPorts = 2, pointer = null, pointerSets = 0;

  const shoot = (why) => {
    if (!sh) throw new Error(`${TOOL}: a shot (${why}) needs \`shots:{dir}\`, the directory to write it to`);
    if (shots.length >= MAX_SHOTS) return;
    const p = path.join(sh.dir, `${sh.prefix}-${String(framesRun).padStart(6, "0")}${why === "script" ? `-look${looks}` : ""}.png`);
    const s = host.screenshot();
    fs.writeFileSync(p, Buffer.from(s.pngBase64, "base64"));
    shots.push({ frame: framesRun, frameCount: host.status?.frameCount ?? null, path: p, why });
  };

  /* run the looks due now; their command frames are frames of the run */
  const fireLooks = async () => {
    looker.pos = framesRun;
    await looker.fireDue();
    framesRun = looker.pos;
  };
  /* step `n` frames (frames a look's commands run count toward them), stopping at scheduled shots, looks and on stopWhen */
  const run = async (n) => {
    const end = framesRun + n;
    while (framesRun < end) {
      await fireLooks();
      if (framesRun >= end) break;
      const shotAt = nextShot(sh, framesRun);
      const chunk = Math.min(end - framesRun, shotAt - framesRun, looker.nextFrame() - framesRun);
      const r = await stepUntil(host, chunk, sw);
      framesRun += r.framesRun;
      if (r.stopped) return { stopped: { reason: "stopWhen", field: r.stopped.field, value: r.stopped.value } };
      if (r.framesRun < chunk) return { stopped: { reason: "paused", note: "the host ran fewer frames than asked (paused or ended)" } };
      if (framesRun === shotAt) shoot("scheduled");
      await fireLooks();
    }
    return {};
  };

  // commands: posted at EVERY look before the script runs, each answered before the next (one frame each, counted
  // in the run and taken from the hold, so looks keep their cadence); the replies are the script's fields 'cmd:<text>'
  const lookCommands = args.commands ?? [];
  if (!Array.isArray(lookCommands) || lookCommands.some((c) => typeof c !== "string")) throw new Error(`${TOOL}: \`commands\` must be an array of debug command strings, posted at every look (their replies are the fields 'cmd:<text>')`);
  try {
  if (sh && sh.at.includes(0)) shoot("scheduled");
  await fireLooks();
  for (;;) {
    if (framesRun >= maxFrames) { stopped = { reason: "maxFrames" }; break; }
    let lookCmdFrames = 0;
    const cmdFields = {};
    if (lookCommands.length) {
      const cr = await runDebugCommands(host, lookCommands, 8, `${TOOL}: look ${looks} (frame ${framesRun}) commands`);
      framesRun += cr.framesRun; commandFrames += cr.framesRun; lookCmdFrames = cr.framesRun;
      for (const x of cr.replies) cmdFields[`cmd:${x.text}`] = x.reply;
    }
    const fields = { ...readFields(host, names), ...cmdFields };
    const t = { look: looks, frame: framesRun, frameCount: host.status?.frameCount ?? null, every, maxFrames };
    if (pendingReplies) { t.replies = pendingReplies; pendingReplies = null; }
    const out = policy.decide(fields, t);
    looks++;
    if (out && typeof out !== "object") throw new Error(`${TOOL}: look ${looks - 1}: the script returned ${typeof out}; return {ports, hold?, stop?, log?, shot?, result?} (or nothing to keep holding)`);
    const o = out ?? {};
    if (o.result !== undefined) result = o.result;
    if (o.log !== undefined) { if (logs.length < MAX_LOGS) logs.push({ look: looks - 1, frame: framesRun, log: o.log }); else logsDropped++; }
    if (o.shot) shoot("script");
    if (o.stop) { stopped = { reason: "script", ...(o.stop !== true ? { value: o.stop } : {}) }; break; }
    if (o.ports !== undefined || o.keys !== undefined || o.pointer !== undefined) {
      const input = {};
      if (o.ports !== undefined) { held = validPorts(o.ports, looks - 1); nPorts = held.length; input.ports = held; }
      else if (held) input.ports = held; // a pointer-only answer keeps the pads held (setInput sets the pads every call)
      if (o.pointer !== undefined && o.pointer !== null) { pointer = validPointer(o.pointer, looks - 1); input.pointer = pointer; pointerSets++; }
      if (hooks.keysFor) {
        const kb = hooks.keysFor(host, o.keys ?? keysHeld ?? undefined, "policy");
        if (o.keys !== undefined) keysHeld = o.keys;
        Object.assign(input, kb.input);
        if (kb.report.keyboard !== undefined && keyReport?.keyboard !== false) keyReport = { keyboard: kb.report.keyboard, ...(kb.report.note ? { note: kb.report.note } : {}) };
      }
      host.setInput(input);
    }
    const hold = o.hold ?? every;
    if (!Number.isInteger(hold) || hold < 1) throw new Error(`${TOOL}: look ${looks - 1}: \`hold\` must be a whole number of frames, 1 or more`);
    // the script's commands: posted now, each answered before the next (their frames are the first of the hold,
    // with the ports just chosen held); the replies reach the script as the next look's t.replies
    let cmdFrames = 0;
    if (o.commands !== undefined) {
      if (!Array.isArray(o.commands) || o.commands.some((c) => typeof c !== "string")) throw new Error(`${TOOL}: look ${looks - 1}: \`commands\` must be an array of debug command strings`);
      if (o.commands.length) {
        const cr = await runDebugCommands(host, o.commands, 8, `${TOOL}: look ${looks - 1}`);
        framesRun += cr.framesRun; commandFrames += cr.framesRun; cmdFrames = cr.framesRun;
        pendingReplies = cr.replies;
      }
    }
    const r = await run(Math.max(0, Math.min(hold - cmdFrames - lookCmdFrames, maxFrames - framesRun)));
    if (r.stopped) { stopped = r.stopped; break; }
  }
  } catch (e) {
    // never an empty error: what ended the run, and how far it got
    const msg = String(e?.message ?? "") || `${e?.name || typeof e} with no message (${String(e?.stack ?? e).split("\n").slice(0, 2).join(" | ")})`;
    const err = new Error(`${msg.startsWith(TOOL) ? "" : `${TOOL}: `}${msg} [the run stopped at look ${looks}, frame ${framesRun} of ${maxFrames}, frameCount ${host.status?.frameCount ?? "?"}]`);
    err.cause = e;
    throw err;
  }
  const finalFields = names.length ? readFields(host, names) : undefined;
  if (args.release !== false) {
    // released: the pads, and a pointer the script left down comes up where it is
    host.setInput({ ports: Array.from({ length: nPorts }, () => ({})), ...(pointer && (pointer.left || pointer.right) ? { pointer: { ...pointer, left: false, right: false } } : {}) });
  }
  if (sh?.end) shoot("end");
  return {
    framesRun,
    looks,
    stopped,
    ...(finalFields ? { fields: finalFields } : {}),
    ...(result !== undefined ? { result } : {}),
    ports: held,
    ...(pointerSets ? { pointer, pointerSets } : {}),
    released: args.release !== false,
    ...(logs.length ? { logs } : {}),
    ...(logsDropped ? { logsDropped } : {}),
    ...(shots.length ? { shots } : {}),
    ...(lookPlan ? looker.report() : {}),
    ...(commandFrames ? { commandFrames } : {}),
    ...(keyReport ?? {}),
    startFrame,
    frameCount: host.status?.frameCount ?? null,
    scriptMs: Math.round(policy.ms()),
    wallMs: Math.round(performance.now() - t0),
  };
}

import { cartTrace, traceSchema } from "./cart-trace.js";
import { sequenceReview } from "./sequence-review.js";
import { getHost } from "../state.js";
import { jsonContent, safeTool } from "../util.js";
import { getInputLayoutCore } from "./input-layout.js";
import { humanCoDriveWarning } from "./playtest.js";
import { attachObserverFrame } from "./watch-memory.js";
import { keyScancodes, keyName } from "../../host/wasmcart-keys.js";
import { readFields, parseStopWhen, stepUntil } from "./step-fields.js";
import { runPolicy } from "./policy.js";
import { parseLooks, LookRunner, looksSchema } from "./looks.js";

// Atari800 polls RETRO_DEVICE_KEYBOARD. Its IDs follow SDL 1, while
// input keys are USB HID usages. Reject unmapped keys before changing state.
function atariKey(code) {
  if (code >= 4 && code <= 29) return code + 93;
  if (code >= 30 && code <= 38) return code + 19;
  if (code >= 58 && code <= 69) return code + 224;
  const id = {
    39:48, 40:13, 41:27, 42:8, 43:9, 44:32, 45:45, 46:61, 47:91, 48:93,
    49:92, 51:59, 52:39, 53:96, 54:44, 55:46, 56:47, 57:301, 72:19,
    73:277, 74:278, 75:280, 76:127, 77:279, 78:281, 79:275, 80:276,
    81:274, 82:273, 224:306, 225:304, 226:308, 228:305, 229:303, 230:307,
  }[code];
  if (!id) throw Error("Unsupported Atari keyboard scancode " + code);
  return id;
}

/**
 * The keyboard half of a pad set: `keys` (SDL scancode names or numbers) on a
 * DOS, Atari 8-bit or wasmcart host. Returns the fields to add to the host's setInput call and to
 * the result. Other hosts refuse keys (the C64 has pressKey/typeText),
 * and keys on a cart that never asked for the keyboard are reported, not
 * silently dropped: a binding that "never fires" because the cart lacks
 * WC_FLAG_KEYBOARD must read as a fact about the cart.
 */
function keysFor(host, keys, op) {
  const dos = host?.status?.platform === "dos" && typeof host?.mod?._romdev_dos_keyboard === "function";
  const wasmcart = host?.kind === "wasmcart" || typeof host?.setKeys === "function";
  if (keys != null && !Array.isArray(keys)) throw new Error(`input({op:'${op}'}): \`keys\` must be an array of key names (['space', 'w']) or scancode numbers.`);
  const atari = host?.status?.platform === "atari800";
  if (!wasmcart && !dos && !atari) {
    if (keys && keys.length) throw new Error(`input({op:'${op}'}): \`keys\` drive a wasmcart cart's keyboard, an Atari 8-bit keyboard or a DOS keyboard; this ${host?.kind || host?.status?.platform || "host"} has no keyboard here (C64: pressKey / typeText).`);
    return { input: {}, report: {} };
  }
  let codes;
  try { codes = keyScancodes(keys ?? []); } catch (e) { throw new Error(`input({op:'${op}'}): ${e.message}`); }
  if (atari) {
    const held = codes.map(atariKey);
    host.state.keysDown.clear();
    for (const key of held) host.state.keysDown.add(key);
  }
  const wanted = atari || dos ? true : typeof host.keyboardWanted === "function" ? host.keyboardWanted() : null;
  const report = codes.length ? { keys: codes.map(keyName), scancodes: codes, keyboard: wanted } : {};
  if (codes.length && wanted === false) {
    report.note = "the cart did not set WC_FLAG_KEYBOARD: a real host sends it no keys either, so these keys reach nothing. Pads still work.";
  }
  return { input: { keys: codes }, report };
}

// Spreadable co-drive conflict marker for every input-driving op: while a
// human is actively playing in this session's playtest window, their input
// overwrites the agent's each tick - so the agent must be TOLD its press/set
// may not take. Empty (no field) when there's no conflict.
function coDriveFields(sessionKey) {
  const warning = humanCoDriveWarning(sessionKey);
  return warning ? { humanCoDriveWarning: warning } : {};
}

// Resolve a platform-native button alias to the libretro button the host
// understands. Genesis pads have A/B/C (+ X/Y/Z on 6-button) which libretro
// maps onto a/b/y (+ x/.../z); the common confusion is Genesis `c`. SMS/GG
// pads label their two buttons 1/2 → libretro a/b. Pass-through otherwise.
// Exported so watchMemory/runUntilWrite's `pressDuring` resolves aliases the
// same way the standalone pressButton tool does.
export function resolveButtonAlias(button, platform) {
  // Only the platform-NATIVE aliases (c / 1 / 2) are remapped here; raw
  // libretro names (a/b/x/y) and spatial names (north/east/south/west) pass
  // through unchanged so pressButton stays consistent with setInput.
  //
  // genesis_plus_gx maps the Genesis face buttons A/B/C onto libretro y/b/a
  // respectively (verified empirically against the running core 2026-06-05),
  // so the Genesis-native button C is libretro 'a'. (Earlier this mapped
  // c→y, which actually pressed Genesis A - the inverted bug that showed
  // up when SGDK BUTTON_A wouldn't fire. Genesis A/B are libretro y/b, reached
  // via setInput({y/b}) or the spatial east/south/west names.)
  if (platform === "genesis" || platform === "megadrive" || platform === "md") {
    if (button === "c") return "a";   // Genesis C = libretro A
  }
  if (platform === "sms" || platform === "gg") {
    // genesis_plus_gx maps SMS/GG button 1 (TL) → libretro 'b' and button 2 (TR)
    // → libretro 'a' (verified empirically against the running gpgx core
    // 2026-06-05 - same a↔primary inversion as the Genesis A/B/C → y/b/a map).
    if (button === "1") return "b";   // button 1 (TL) = libretro B
    if (button === "2") return "a";   // button 2 (TR) = libretro A
  }
  // If a native alias wasn't resolved for this platform, fall back to a sane
  // default so the call doesn't silently press nothing. (Genesis C → libretro a;
  // for non-gpgx platforms 1→a/2→b is the libretro-standard order.)
  if (button === "c") return "a";
  if (button === "1") return "a";
  if (button === "2") return "b";
  return button;
}

function buttonShape(z) {
  return z
    .object({
      // D-pad
      up: z.boolean().optional(),
      down: z.boolean().optional(),
      left: z.boolean().optional(),
      right: z.boolean().optional(),
      // Cross-platform face buttons (spatial - preferred for portability)
      north: z.boolean().optional(),
      east: z.boolean().optional(),
      south: z.boolean().optional(),
      west: z.boolean().optional(),
      // Raw libretro names (also supported; spatial names are resolved to these per platform)
      a: z.boolean().optional(),
      b: z.boolean().optional(),
      x: z.boolean().optional(),
      y: z.boolean().optional(),
      l: z.boolean().optional(),
      r: z.boolean().optional(),
      l2: z.boolean().optional(),
      r2: z.boolean().optional(),
      l3: z.boolean().optional(),
      r3: z.boolean().optional(),
      start: z.boolean().optional(),
      select: z.boolean().optional(),
      // Raw analog channel - additive to the digital buttons above.
      axes: z.object({
        lx: z.number().optional(), ly: z.number().optional(),
        rx: z.number().optional(), ry: z.number().optional(),
        lt: z.number().optional(), rt: z.number().optional(),
      }).optional().describe(
        "Raw analog state: sticks lx/ly/rx/ry in -1..1, triggers lt/rt in 0..1. "
        + "Additive - the digital buttons stay the game-facing mask; axes feed the "
        + "libretro ANALOG device (real stick deflection on N64) and an Active "
        + "Bezel's ab.input analog reads.",
      ),
    })
    // passthrough (not the zod default of stripping) so a TYPO'd button name
    // ({jump:true}, {aa:true}) survives into the handler and can be reported as
    // ignored - instead of being silently dropped, leaving the agent believing
    // it pressed something it didn't.
    .passthrough()
    .describe(
      "Per-port controller state, POSITIONAL: ports[N] IS port N, so holding A on port 1 is ports:[{}, {a:true}] - there is no 'port' key. Each button is its own boolean key ({a:true, b:true}), NOT a list ({buttons:['a','b']} is rejected). Prefer the spatial face-button names (north/east/south/west) for cross-platform code - they map to the physical button in that compass position on each platform's controller (e.g. on NES east=A, on SNES east=A, on Genesis east=C). Raw libretro names (a/b/x/y/l/r/...) also work if you need direct control. Omitted buttons are released. A malformed port object is REJECTED rather than partially applied: a press that silently doesn't happen would turn into a false negative about the game.",
    );
}

// Every button key portInputToMask + the spatial resolver actually honor.
// Anything else in a `ports` object is a typo and gets reported, not pressed.
const KNOWN_BUTTONS = new Set([
  "up", "down", "left", "right",
  "north", "east", "south", "west",
  "a", "b", "x", "y", "l", "r", "l2", "r2", "l3", "r3", "start", "select",
]);

// ── *Core functions for the `input` tool ──

/** op:'set' - set held controller state (persists until changed). */
function inputSetCore({ ports, keys }, sessionKey) {
      // REJECT a malformed port object before touching the host.
      //
      // This used to only warn, and only on keys whose value was literally
      // `true` - so {port:0, buttons:['a','b']} (a plausible-looking shape, and
      // a real report) slipped past the check AND the `requested` filter, and
      // came back {inputSet:true, requested:[[]]}: accepted, nothing pressed.
      //
      // A silent no-op here is the most expensive wrong answer this tool can
      // give, because it poisons NEGATIVE results downstream: a button-gated
      // branch that "never fires" when the button was never actually held reads
      // as a finding about the game. Every other tool rejects unknown keys
      // loudly; this one has the most to lose by not doing so.
      //
      // Ports are positional (index = port number), so `port` is not a key
      // either - {port:1, a:true} means "port 0, with a stray key", never port 1.
      const problems = [];
      const AXIS_KEYS = new Set(["lx", "ly", "rx", "ry", "lt", "rt"]);
      ports.forEach((p, port) => {
        for (const k of Object.keys(p)) {
          // `axes` is the raw analog channel ({lx,ly,rx,ry,lt,rt}: sticks
          // -1..1, triggers 0..1) - additive to the digital buttons, read by
          // the ANALOG device and Active Bezel input. Validated here, applied
          // by setInput below alongside the mask.
          if (k === "axes") {
            if (typeof p[k] !== "object" || p[k] === null || Array.isArray(p[k])) {
              problems.push(`port ${port}: 'axes' must be an object like {lx:0.5, rt:1}.`);
              continue;
            }
            for (const [ak, av] of Object.entries(p[k])) {
              if (!AXIS_KEYS.has(ak)) problems.push(`port ${port}: unknown axis '${ak}' (valid: lx, ly, rx, ry, lt, rt).`);
              else if (typeof av !== "number" || !Number.isFinite(av)) problems.push(`port ${port}: axis '${ak}' must be a finite number.`);
            }
            continue;
          }
          if (!KNOWN_BUTTONS.has(k)) {
            problems.push(
              k === "port"
                ? `port ${port}: 'port' is not a button - ports are positional, so ports[N] IS port N. Pass buttons directly: ports:[{}, {a:true}] holds A on port 1.`
                : k === "buttons"
                  ? `port ${port}: 'buttons' is not a valid key - buttons are individual boolean keys, not a list. Use {a:true, b:true}, not {buttons:['a','b']}.`
                  : `port ${port}: unknown button '${k}'.`,
            );
          } else if (typeof p[k] !== "boolean") {
            problems.push(`port ${port}: button '${k}' must be true or false, got ${Array.isArray(p[k]) ? "an array" : typeof p[k]}.`);
          }
        }
      });
      if (problems.length) {
        throw new Error(
          `input({op:'set'}): ${problems.join(" ")} Valid buttons: ${[...KNOWN_BUTTONS].join(", ")}. ` +
          "Rejected rather than partially applied - a press that silently doesn't happen turns into a false negative about the game.",
        );
      }
      const host = getHost(sessionKey);
      const kb = keysFor(host, keys, "set");
      host.setInput({ ports, ...kb.input });
      const requested = ports.map((p) => Object.keys(p).filter((k) => p[k] === true && KNOWN_BUTTONS.has(k)));
      // axes are input too: echo them, or an axis-only set reads as requested:[[]]
      const requestedAxes = ports.map((p) => (p.axes && typeof p.axes === "object" ? p.axes : null));
      return {
        inputSet: true,
        requested,
        ...(requestedAxes.some(Boolean) ? { requestedAxes } : {}),
        ...kb.report,
        ...coDriveFields(sessionKey),
      };
}

/** op:'press' - press one named button N frames then release (port 0 default). */
async function inputPressCore({ button, frames = 2, port: p = 0 }, sessionKey) {
      const host = getHost(sessionKey);
      const resolved = resolveButtonAlias(button, host.status.platform);
      // GUARANTEE a released->pressed EDGE. If the button is already held
      // (a prior input({op:'set'}) or an overlapping schedule), the game's
      // newpress detector never fires and the press silently does nothing -
      // the "one-shot press didn't pause the game" report (0.27.0 #7).
      // One released frame first makes the edge unconditional.
      host.setInput({ ports: [{}, {}] });
      await host.stepFrames(1);
      const pressed = { ports: [{}, {}] };
      pressed.ports[p][resolved] = true;
      host.setInput(pressed);
      await host.stepFrames(frames);
      host.setInput({ ports: [{}, {}] });
      await host.stepFrames(1);
      return {
        button,
        ...(resolved !== button ? { resolvedTo: resolved } : {}),
        frames,
        releaseFrames: 1,
        preReleaseFrames: 1,
        framesStepped: frames + 2,
        ...(resolved === "start" ? { nextStep: 'A blank transition can last several frames. Before diagnosing a crash try frame({"op":"stepAndShot","frames":60,"inline":true}). Then check controls with input op sequence and review.' } : {}),
        frameCount: host.status.frameCount,
        ...coDriveFields(sessionKey),
      };
}

/**
 * op:'sequence' - scripted frame-by-frame inputs (ports shape per step).
 * Each step may hold `keys` (on the step or inside its `input`); a step that
 * names none releases them, as it releases the buttons it does not name.
 * `fields` are read after the last frame run; `stopWhen` ends the sequence
 * early (the step it stopped in, and the frames run, are reported).
 */
async function inputSequenceCore({ steps, fields, stopWhen, looks, trace: options }, sessionKey, review) {
      const host = getHost(sessionKey);
      if (!Array.isArray(steps) || !steps.length) throw new Error("input({op:'sequence'}): `steps` must be a non-empty array of {input:{ports:[...], keys?:[...]}, frames}.");
      const sw = parseStopWhen(stopWhen, "input({op:'sequence'})");
      const names = fields == null ? [] : fields;
      if (!Array.isArray(names) || names.some((n) => typeof n !== "string")) throw new Error("input({op:'sequence'}): `fields` must be an array of debug field names (['cue.arrow', 'game.done']).");
      let stopped = null, keyReport = null, short = false;
      // looks: frames count from the sequence's first frame; a look's command frames are frames of the
      // schedule (the step they fall in holds its input through them), so step ends stay absolute
      const totalFrames = steps.reduce((a, st) => a + (Number.isInteger(st?.frames) && st.frames > 0 ? st.frames : 0), 0);
      const plan = parseLooks(looks, "input({op:'sequence'})", { maxFrame: totalFrames });
      if (options && sw) throw Error("Use trace.until instead of stopWhen while tracing");
      const start = performance.now();
      const trace = cartTrace(host,options,totalFrames);
      const runner = new LookRunner(host, plan, "input({op:'sequence'})",trace);
      let end = 0;
      for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        if (!step || typeof step !== "object") throw new Error(`input({op:'sequence'}): step ${i} is not an object.`);
        const frames = step.frames;
        if (!Number.isInteger(frames) || frames < 0) throw new Error(`input({op:'sequence'}): step ${i}: \`frames\` must be a whole number (0 or more).`);
        const input = step.input && typeof step.input === "object" ? step.input : {};
        const keys = step.keys ?? input.keys;
        const kb = keysFor(host, keys, "sequence");
        // a sequence that used keys says whether the cart takes a keyboard (a client on an older
        // server, whose schema drops `keys`, sees no `keyboard` field and knows its keys went nowhere)
        if (kb.report.keyboard !== undefined && keyReport?.keyboard !== false) keyReport = { keyboard: kb.report.keyboard, ...(kb.report.note ? { note: kb.report.note } : {}) };
        host.setInput({ ...input, ports: input.ports ?? [{}], ...kb.input });
        if (!frames) continue;
        end += frames;
        // await: a WebGPU cart steps asynchronously (an event-loop turn per
        // frame), so the next step's input must wait for this burst to end
        const r = await runner.runTo(end, async (k) => trace ? {framesRun:await trace.step(),stopped:trace.stopped} : stepUntil(host,k,sw));
        review?.capture(runner.pos);
        if (r.stopped) { stopped = { ...r.stopped, step: i, frameCount: host.status.frameCount }; break; }
        if (r.short) { short = true; stopped = null; break; }
      }
      if (!stopped && !short && !trace?.stopped) await runner.fireDue(); // looks at the last frame
      return {
        ...(trace ? {trace:{...trace.finish(),serverMs:performance.now()-start}} : {}),
        stepsRun: stopped ? stopped.step + 1 : steps.length,
        framesRun: runner.pos,
        ...(short ? { short: true, note: "the host ran fewer frames than asked (paused?)" } : {}),
        ...(plan ? runner.report() : {}),
        frameCount: host.status.frameCount,
        ...(sw ? { stopped: stopped ?? false } : {}),
        ...(names.length ? { fields: readFields(host, names) } : {}),
        ...(keyReport ?? {}),
        ...coDriveFields(sessionKey),
      };
}

/** op:'navigate' - drive menus by advancing on SCREEN CHANGE; reports consumed per step. */

/**
 * op:'timeline' - frame-EXACT input on an absolute schedule.
 *
 * `sequence` expresses input as consecutive relative runs ("hold this for 30
 * frames, then that for 12"), which is fine for driving a menu and wrong for
 * differential testing: to compare against a reference you need to say "hold
 * button 1 on frames 600-609, then left on 700-729" and have frame 600 mean
 * frame 600. Translating that into relative runs by hand is where phase drift
 * comes from, and a one-frame drift is a different frame of animation.
 *
 * Entries are {frame, buttons[], port?} with `until` (exclusive) or
 * `holdFrames`. The runner builds a per-frame pad state, so:
 *   - OVERLAPPING entries on a port are OR'd into a chord, not overwritten;
 *   - a frame with no entry is explicitly NEUTRAL, not "whatever was held";
 *   - the schedule is absolute, so two runs with the same timeline are
 *     frame-identical regardless of how the entries are ordered or split.
 */
async function inputTimelineCore({ timeline, untilFrame }, sessionKey) {
  const host = getHost(sessionKey);
  const platform = host.status.platform;
  if (!Array.isArray(timeline) || timeline.length === 0) {
    throw new Error("input({op:'timeline'}): `timeline` must be a non-empty array of {frame, buttons[]}.");
  }

  const windows = [];
  for (const e of timeline) {
    const from = e.frame ?? 0;
    const to = e.until != null ? e.until : from + (e.holdFrames ?? 1);
    if (to <= from) {
      throw new Error(`input({op:'timeline'}): entry at frame ${from} ends at ${to} - `
        + "`until` is EXCLUSIVE and must be greater than `frame` (or use holdFrames).");
    }
    const buttons = Array.isArray(e.buttons) ? e.buttons : (e.button ? [e.button] : []);
    if (!buttons.length) throw new Error(`input({op:'timeline'}): entry at frame ${from} names no buttons.`);
    windows.push({ from, to, port: e.port ?? 0, buttons });
  }

  const lastFrame = Math.max(untilFrame ?? 0, ...windows.map((w) => w.to));
  const startedAt = host.status.frameCount;
  const firstFrame = Math.min(...windows.map((w) => w.from));

  // ABSOLUTE means measured against the EMULATOR'S frame counter, not against
  // "however many frames this call has run". Stepping `firstFrame` frames from
  // wherever the session happens to sit put a window declared at frame 600 at
  // frame 710 when the ROM had already run 100 frames -- the schedule silently
  // became relative, which is precisely the phase drift this op exists to
  // remove. Two runs of the same timeline must land on the same ROM frames.
  if (startedAt > firstFrame) {
    throw new Error(
      `input({op:'timeline'}): the schedule is ABSOLUTE, but this session is already at frame `
      + `${startedAt} and the timeline's first window starts at frame ${firstFrame} - that frame `
      + `has already gone by, and frames cannot be un-run. Reset to a known point first `
      + `(state({op:'load'}) a save state, or loadMedia to start from frame 0), or move the `
      + `window to a frame at or after ${startedAt}.`);
  }

  // Step to the first frame that has input in ONE call: the pad is neutral
  // until then, and stepping in bulk is far cheaper than frame-at-a-time.
  if (firstFrame > startedAt) {
    host.setInput({ ports: [{}, {}] });
    await host.stepFrames(firstFrame - startedAt);
  }

  let chordFrames = 0;
  for (let f = firstFrame; f < lastFrame; f++) {
    const ports = [{}, {}];
    let anyHeld = false;
    for (const w of windows) {
      if (f < w.from || f >= w.to) continue;
      for (const b of w.buttons) {
        // Resolve the platform alias exactly as input({op:'press'}) does, so
        // one button name means one physical button across both tools.
        ports[w.port][resolveButtonAlias(b, platform)] = true;
        anyHeld = true;
      }
    }
    if (anyHeld) chordFrames++;
    host.setInput({ ports });
    await host.stepFrames(1);
  }
  // Release, so a following step cannot inherit the last frame's chord.
  host.setInput({ ports: [{}, {}] });

  return {
    entries: windows.length,
    startedAtFrame: startedAt,
    firstFrame, lastFrame,
    framesRun: host.status.frameCount - startedAt,
    framesWithInput: chordFrames,
    frameCount: host.status.frameCount,
    note: "Absolute schedule anchored to the EMULATOR's frame counter (this run began at frame "
      + `${startedAt}, so a window at frame N was held on ROM frame N). `
      + "`frame` is a frame NUMBER and `until` is exclusive. "
      + "Overlapping entries on one port are OR'd into a chord; frames outside every "
      + "window are explicitly neutral; the pad is released at the end - so the run is "
      + "reproducible and nothing bleeds into the next call.",
    ...coDriveFields(sessionKey),
  };
}

async function inputNavigateCore({ steps }, sessionKey) {
      const host = getHost(sessionKey);
      const platform = host.status.platform;
      const results = [];
      let totalFrames = 0;
      for (const step of steps) {
        const resolved = resolveButtonAlias(step.button, platform);
        const before = host.framebufferHash();
        const pressed = { ports: [{}, {}] };
        pressed.ports[0][resolved] = true;
        host.setInput(pressed);
        await host.stepFrames(step.holdFrames);
        totalFrames += step.holdFrames;
        host.setInput({ ports: [{}, {}] });
        await host.stepFrames(1);
        totalFrames += 1;
        let waited = 0, consumed = false;
        for (let i = 0; i < step.maxWaitFrames; i++) {
          await host.stepFrames(1);
          waited++; totalFrames++;
          if (host.framebufferHash() !== before) { consumed = true; break; }
        }
        if (consumed && step.settleFrames) {
          await host.stepFrames(step.settleFrames);
          totalFrames += step.settleFrames;
        }
        results.push({
          button: step.button,
          ...(resolved !== step.button ? { resolvedTo: resolved } : {}),
          consumed,
          framesWaited: waited,
        });
      }
      const dropped = results.filter((r) => !r.consumed).length;
      return {
        steps: results,
        framesRun: totalFrames,
        frameCount: host.status.frameCount,
        ...(dropped ? { droppedPresses: dropped, note: `${dropped} step(s) had consumed:false - the screen never changed after the press (wrong screen / press dropped / game polls input on a specific frame). Re-run those steps, increase holdFrames, or reach the screen via state save/load.` } : {}),
        ...coDriveFields(sessionKey),
      };
}

/* The one button vocabulary. Exported so every tool that takes a button --
 * input({op:'press'}) and the watch/breakpoint `pressDuring` schedules --
 * validates against the SAME list. They used to diverge: `input` required a
 * bare string from this enum while `pressDuring` demanded an object and
 * rejected the bare string, so the spelling that worked in one tool was an
 * error in the other. */
export const BUTTON_ENUM = [
  "up", "down", "left", "right",
  "north", "east", "south", "west",
  "a", "b", "x", "y",
  "l", "r", "l2", "r2", "l3", "r3",
  "start", "select",
  "c", "1", "2",
];

export function reviewSchema(z) {
  const region = z.object({x:z.number().int().min(0),y:z.number().int().min(0),w:z.number().int().positive(),h:z.number().int().positive()}).strict();
  return z.object({
    inline:z.boolean().optional(), path:z.string().min(1).optional(),
    baseline:z.union([z.literal("record"),z.array(z.string().regex(/^[a-f0-9]{64}$/)).min(2).max(12)]).optional()
      .describe("record returns exact visual hashes including endpoint 0. Replay with the returned array to detect changes across builds."),
    region:region.optional(),
    checks:z.array(z.object({
      name:z.string().trim().min(1).max(80), region:region.optional(),
      from:z.number().int().min(0), to:z.number().int().positive(),
      expect:z.enum(["changed","unchanged"]),
    }).strict()).min(1).max(12).optional().describe("Named HUD or sprite comparisons across step endpoints. Frame before input is endpoint 0."),
    track:z.union([z.string().regex(/^#[0-9a-fA-F]{6}$/),z.object({x:z.number().int().min(0),y:z.number().int().min(0)})]).optional(),
    expect:z.array(z.enum(["any","changed","unchanged","nonflat","visible","hidden","left","right","up","down"])).optional(),
  }).strict();
}

export async function runSequence(args, sessionKey) {
  const review = sequenceReview(getHost(sessionKey),args.steps,args.review);
  const result = await inputSequenceCore(args, sessionKey,review);
  const summary = await review?.finish(!result.short && result.framesRun === args.steps.reduce((n,s)=>n+s.frames,0));
  if (summary) result.review = summary.report;
  return {result, image:summary?.image};
}

export function registerInputTools(server, z, sessionKey) {
  const port = buttonShape(z);
  server.tool(
    "input",
    "Drive the controller. `op`: 'set' | 'press' | 'sequence' | 'policy' | 'navigate' | 'layout'.\n" +
    "'set': hold controller state (persists until changed) via `ports:[{a:true,...},{...}]`. " +
    "The held state is honored by frame({op:'step'}) AND by watch/breakpoint runs that have NO `pressDuring` " +
    "schedule (they inherit it). If a watch/breakpoint IS given `pressDuring`, that schedule OWNS the pad for " +
    "the run and this set state is ignored - so drive a watched window with `pressDuring`, not a prior `set`.\n" +
    "'press': press one named `button` for `frames` then release (port 0 default). Runs ONE released frame " +
    "first so edge-triggered handlers (START pause, menu confirm) always see a fresh newpress even if the " +
    "button was already held by a prior set.\n" +
    "'sequence': scripted frame-by-frame `steps:[{input:{ports, keys?}, frames}]` for replays/tests and bots: `fields` returns named debug fields after the last frame and `stopWhen:{field, equals}` ends the range early, so a bot looks at the cart in the SAME request that moved it (one request per decision, never a step then a read).\n" +
    "DOS AND WASMCART KEYBOARD: `keys:['space','w']` (SDL scancode names, or scancode numbers) on 'set' and on each 'sequence' step holds those keys while the step holds, delivered as a real host's keyboard (key down/up events with modifiers, the held mask every frame); a step or set without `keys` releases them, as it releases unnamed buttons. The result says `keyboard:false` when the cart never asked for a keyboard.\n" +
    "'policy': a REACTIVE bot in ONE call, for input that depends on what the cart shows (a range cannot say that): every `every` frames (default 6) the host reads the debug `fields`, calls `script` (JS source of a function (fields, history, t) => ({ports, hold?, stop?, log?, shot?, result?}); an IIFE returning it keeps state in its closure) with the last `delay` looks as `history` (oldest first: a reaction time) and t = {look, frame, frameCount}, and holds the returned ports for `hold` frames (default `every`; no ports = keep holding). Stops on `stopWhen`, on stop:true, or at `maxFrames` (required). Sandboxed (node:vm: no I/O, no clock, no eval; `timeoutMs` a look, default 250); rng() and Math.random are seeded by `seed`, so a run repeats exactly. `shots:{dir, at?:[frames], every?, end?}` writes PNGs. The script may also return pointer:{x, y, left?, right?, id?, active?} (a tap or drag at cart pixels; a pointer-only answer keeps the pads) and commands:[...] (debug commands answered at once, replies in the next look's t.replies). Returns {framesRun, looks, stopped:{reason}, fields, result, logs, shots, pointer, lookResults}. A gate that looped a step and a read per look is one call per run with this.\n" +
    "'sequence' and 'policy' (and frame({op:'step'})) take looks:[{frame, shot?, fields?, commands?:['notes', {shot}, ...]}]: debug commands, screenshots and reads at chosen frames inside the one range, every reply returned in lookResults.\n" +
    "'navigate': walk a menu by advancing on SCREEN CHANGE - `steps:[{button, holdFrames?, maxWaitFrames?, " +
    "settleFrames?}]`; reports `consumed` per step (false = the screen never reacted: wrong screen / press dropped / " +
    "game polls on a specific frame).\n" +
    "'layout': the platform's input register format + which buttons physically exist (call BEFORE writing input " +
    "code or choosing controls).\n" +
    "FACE-BUTTON TRAP: raw libretro names (a/b/x/y) are NOT the printed labels - Genesis maps A/B/C onto libretro " +
    "y/b/a, so set({a:true}) presses Genesis C and Genesis A is {y:true}. Prefer SPATIAL names (north/east/south/" +
    "west) or press/navigate's native aliases (Genesis c→a internally, SMS/GG 1/2→b/a). layout.faceButtons has the " +
    "exact map. NOTE on 'set': `requested` is what you SET, NOT proof the pad saw it - the game only reads input " +
    "when ITS code polls; re-apply immediately before the consuming frame step and verify via the held-buttons RAM " +
    "byte, not this echo.",
    {
      op: z.enum(["set", "press", "sequence", "timeline", "policy", "navigate", "layout", "pressKey", "typeText", "joyport", "pointer", "wheel"]).describe("set/hold buttons; press one button; run a sequence; policy = a closed-loop bot run inside the host (a sandboxed JS function picks the pad from debug fields every few frames, for a whole range in ONE call); navigate a menu; get the input layout. Pointer supports DOS mouse, WASMCART FLAG_POINTER and DS stylus (bottom screen, x=0..255 y=0..191, left=true to touch, active=false to lift). Wheel scrolls on WASMCART. C64-ONLY: pressKey/typeText/joyport."),
      // pointer (wasmcart absolute cursor)
      x: z.number().int().optional().describe("op=pointer: cursor X in cart pixels."),
      y: z.number().int().optional().describe("op=pointer: cursor Y in cart pixels."),
      left: z.boolean().optional().describe("op=pointer: hold the left/primary mouse button."),
      right: z.boolean().optional().describe("op=pointer: hold the right/secondary mouse button."),
      id: z.number().int().min(0).max(9).optional().describe("op=pointer: which pointer SLOT (wasmcart's wc_pointer_t[10]). 0 = MOUSE (default). 1-9 = TOUCH FINGERS - what an Android/tablet host fills in. Use 1+ to test the commonest portability trap: a cart that polls only pointer[0] works perfectly with a desktop mouse and silently ignores every touch on a phone. Multi-finger gestures (pinch, two-finger drag) = several slots active at once."),
      active: z.boolean().optional().describe("op=pointer: false RELEASES this slot (finger lifted / cursor gone). Default true. For a touch slot, set active:false to end the contact - that is what a real host does on touchend."),
      // wheel (wasmcart scroll delta, ABI v3.1)
      notches: z.number().optional().describe("op=wheel: vertical scroll in NOTCHES - one click of a detented mouse wheel is 1, and fractions are allowed (0.25 = a trackpad nudge). POSITIVE IS UP / away from you, matching SDL and LOVE's wheelmoved. This is the units a cart author thinks in; `dy` is the raw 1/120 form if you need it."),
      notchesX: z.number().optional().describe("op=wheel: horizontal scroll in notches, positive RIGHT. Tilt wheels and trackpads produce this; most mice never do."),
      dx: z.number().int().optional().describe("op=wheel: raw horizontal delta in 1/120 of a notch (the WHEEL_DELTA convention). Use `notchesX` unless you are asserting exact ABI values."),
      dy: z.number().int().optional().describe("op=wheel: raw vertical delta in 1/120 of a notch, positive UP. Use `notches` unless you are asserting exact ABI values."),
      // set
      ports: z.array(port).min(1).max(4).optional().describe("op=set: per-port input, ports 0-3 (a wasmcart cart reads four pads; a core with fewer ports ignores the rest). [{a:true,right:true}] holds A+Right on port 0."),
      // press
      timeline: z.array(z.object({
        frame: z.number().int().min(0).describe("ABSOLUTE frame number this entry starts on."),
        buttons: z.array(z.enum(BUTTON_ENUM)).min(1).optional().describe("Buttons held for this window (chord). `button` accepts a single name."),
        button: z.enum(BUTTON_ENUM).optional().describe("Shorthand for a one-button window."),
        until: z.number().int().min(0).optional().describe("EXCLUSIVE end frame. Frames [frame, until) are held."),
        holdFrames: z.number().int().min(1).optional().describe("Length in frames, if `until` is not given (default 1)."),
        port: z.number().int().min(0).max(1).optional().describe("Controller port (default 0)."),
      })).optional().describe("op=timeline: FRAME-EXACT schedule on absolute frame numbers, e.g. [{frame:600, button:'1', until:610}, {frame:700, button:'left', until:730}] = hold 1 on frames 600-609, then left on 700-729. Overlapping entries on a port are OR'd into a chord; frames outside every window are explicitly NEUTRAL; the pad is released at the end. Use this (not `sequence`) for differential comparison against a reference - `sequence` is relative runs, and converting a frame schedule into them by hand is where phase drift comes from."),
      untilFrame: z.number().int().min(0).optional().describe("op=timeline: keep stepping (pad neutral) until this absolute frame, even if every window has ended."),
      button: z.enum(BUTTON_ENUM).optional().describe("op=press: button to press (native aliases + spatial names accepted)."),
      frames: z.number().int().min(1).max(600).default(2).describe("op=press: frames to hold the button. op=pressKey: frames to hold the C64 key (default 4)."),
      port: z.number().int().min(0).max(1).default(0).describe("op=press: which port (default 0)."),
      // sequence
      trace: traceSchema(z),
      review: reviewSchema(z).optional().describe("sequence: check RGB changes per step (1–11 steps, 3600 frames max). expect one check per step. For direction checks track a unique #RRGGBB or {x,y} initial screen pixel by color centroid. Optional pixel region and inline or path for a PNG contact sheet."),
      steps: z.array(z.any()).optional().describe("op=sequence: [{input:{ports:[...], keys?:['space']}, frames}] (keys: DOS, atari800 or wasmcart; `keys` may also sit on the step itself). op=navigate: [{button, holdFrames?, maxWaitFrames?, settleFrames?}]. (Two distinct step shapes by op.)"),
      keys: z.array(z.union([z.string(), z.number().int().min(0).max(255)])).optional().describe("op=set (DOS, atari800 or wasmcart): keyboard keys held from the next frame on, SDL scancode names ('space', 'w', 'return', 'left', 'lshift', 'f1', ...) or USB HID scancode numbers; omitted = no key held. Released by the next set/sequence step that does not name them."),
      fields: z.array(z.string()).optional().describe("op=sequence/policy: debug field names (policy: read at EVERY look and handed to the script; also returned at the end). op=sequence: debug field names (wasm({op:'debugState'}) names, e.g. ['cue.arrow', 'game.done']) read from the cart after the last frame run, returned as `fields:{name: value}` (a number, an array, or a bytes field's text). One request per decision for a bot: the step and the look together."),
      stopWhen: z.object({ field: z.string(), equals: z.any().optional(), atLeast: z.number().optional(), atMost: z.number().optional(), index: z.number().int().min(0).optional(), every: z.number().int().min(1).optional() }).optional().describe("op=sequence/policy: end the sequence (or the policy run) as soon as a debug field meets the condition ({field:'game.done', equals:1}; or atLeast / atMost; `index` picks an element of an array field; `every` = frames between checks, default 1). The result's `stopped` is {field, value, step, frameCount} or false, and framesRun counts the frames actually run."),
      commands: z.array(z.string()).optional().describe("op=policy: debug commands posted at EVERY look before the script runs, each answered before the next (one frame each, counted in framesRun and commandFrames and taken from the hold, so looks keep their cadence); each reply is the script's field 'cmd:<text>' (e.g. commands:['pirates_ai 0'] -> fields['cmd:pirates_ai 0'].yaw)."),
      looks: looksSchema(z, "op=sequence/policy (frames count from the sequence's or the policy run's first frame)"),
      // policy
      script: z.string().optional().describe("op=policy: JS source of a function (fields, history, t) => ({ports:[{...}], hold?, stop?, log?, shot?, result?}), or an expression (an IIFE) that returns one; runs sandboxed, seeded, synchronously."),
      every: z.number().int().min(1).optional().describe("op=policy: frames between looks when the script names no `hold` (default 6)."),
      delay: z.number().int().min(0).max(1000).optional().describe("op=policy: how many earlier looks the script gets as `history` (oldest first), for a reaction delay (default 0)."),
      maxFrames: z.number().int().min(1).max(10_000_000).optional().describe("op=policy: the frame budget (required); the run stops there if nothing stops it before."),
      seed: z.number().int().optional().describe("op=policy: seeds the sandbox's rng() and Math.random (default 1)."),
      timeoutMs: z.number().int().min(1).max(10000).optional().describe("op=policy: time limit on one look's script call, ms (default 250)."),
      shots: z.object({ dir: z.string(), at: z.array(z.number().int().min(0)).optional(), every: z.number().int().min(1).optional(), end: z.boolean().optional(), prefix: z.string().optional() }).optional().describe("op=policy: screenshots to `dir` (absolute) at run frames `at`, every `every` frames, and at the `end`; the script can also return shot:true."),
      release: z.boolean().optional().describe("op=policy: release the pads when the run ends (default true)."),
      // layout
      platform: z.string().optional().describe("op=layout: platform id (nes, gb, snes, genesis, ...)."),
      // C64 keyboard
      key: z.string().optional().describe("op=pressKey (C64): key name - f1/f3/f5/f7, return, space, run/stop, a-z, 0-9, ctrl, cbm, home, down, right, lshift, rshift."),
      text: z.string().optional().describe("op=typeText (C64): string fed into the keyboard buffer; \\r / \\n become RETURN. e.g. 'LOAD\"*\",8,1\\rRUN\\r'."),
      joyport: z.number().int().min(1).max(2).optional().describe("op=joyport (C64): set the active joystick port (1 or 2). Omit to just GET the current port. Default is 2 (most C64 games)."),
      verify: z.boolean().default(false).describe("op=pressKey (C64): also sample CIA1 $DC00/$DC01 (the keyboard/joystick scan ports the KERNAL reads) BEFORE / DURING (key held) / AFTER, plus matrix coords + active joyport. Use to tell apart 'my key never reached VICE' (before==during) from 'VICE saw it but the game ignored it' (they differ but no reaction) when a C64 game doesn't respond to a key."),
    },
    safeTool(async (args) => {
      switch (args.op) {
        case "set": {
          if (!args.ports && args.keys && ["dos","atari800"].includes(getHost(sessionKey)?.status?.platform)) args.ports = [{}];
          if (!args.ports) throw new Error("input({op:'set'}): `ports` is required.");
          return attachObserverFrame(jsonContent(inputSetCore(args, sessionKey)), getHost(sessionKey), "input set");
        }
        case "pointer": {
          const host = getHost(sessionKey);
          if (typeof host?.setInput !== "function") throw new Error("input({op:'pointer'}): no host loaded.");
          if (args.x == null || args.y == null) throw new Error("input({op:'pointer'}): `x` and `y` are required.");
          /* `id` selects the pointer SLOT: 0 = mouse (default, unchanged), 1-9
           * = touch fingers. Without it romdev could only simulate a mouse, so
           * the commonest portability trap -- a cart polling only pointer[0],
           * which works on desktop and ignores every touch on Android -- was
           * untestable. `active:false` releases a finger. */
          const id = args.id == null ? 0 : args.id | 0;
          if (id < 0 || id > 9) {
            throw new Error(`input({op:'pointer'}): \`id\` must be 0-9 (0 = mouse, 1-9 = touch fingers), got ${args.id}.`);
          }
          const active = args.active === false ? false : true;
          host.setInput({ pointer: { id, x: args.x, y: args.y, left: !!args.left, right: !!args.right, active } });
          return attachObserverFrame(
            jsonContent({ pointer: { id, x: args.x, y: args.y, left: !!args.left, right: !!args.right, active } }),
            host,
            `pointer${id ? ` #${id}` : ""} ${args.x},${args.y}`,
          );
        }
        case "wheel": {
          const host = getHost(sessionKey);
          if (typeof host?.setInput !== "function") throw new Error("input({op:'wheel'}): no host loaded.");
          /* Two ways in, because they serve different callers: `notches` is
           * what a cart author thinks in (one click = 1, fractions allowed),
           * and `dx`/`dy` are the raw 1/120 units for a test asserting exact
           * ABI values. Notches win when both are given, and are rounded
           * rather than truncated so 0.1 notches is 12 and not 0. */
          const hasNotch = args.notches != null || args.notchesX != null;
          const hasRaw = args.dx != null || args.dy != null;
          if (!hasNotch && !hasRaw) {
            throw new Error(
              "input({op:'wheel'}): pass `notches` (one wheel click = 1, positive UP) " +
              "or the raw `dy` in 1/120 units. `notchesX`/`dx` scroll horizontally.",
            );
          }
          const dx = hasNotch ? Math.round((args.notchesX ?? 0) * 120) : (args.dx | 0);
          const dy = hasNotch ? Math.round((args.notches ?? 0) * 120) : (args.dy | 0);
          if (dx === 0 && dy === 0) {
            throw new Error(
              "input({op:'wheel'}): a zero delta is a no-op - the host CLEARS the wheel " +
              "after every frame, so there is nothing to zero out. Pass a non-zero scroll.",
            );
          }
          /* The delta belongs to the NEXT frame the cart runs: CartHost writes
           * it before wc_render and zeroes it after, so this must be followed
           * by a frame step to be observed. Repeated calls before that step
           * ACCUMULATE, which is how a real host delivers a trackpad flick. */
          host.setInput({ wheel: { dx, dy } });
          return attachObserverFrame(
            jsonContent({ wheel: { dx, dy, notches: +(dy / 120).toFixed(4), notchesX: +(dx / 120).toFixed(4) } }),
            host,
            `wheel ${dy > 0 ? "up" : dy < 0 ? "down" : ""}${dx ? ` x${dx}` : ""} ${(dy / 120).toFixed(2)}`,
          );
        }
        case "press": {
          if (!args.button) throw new Error("input({op:'press'}): `button` is required.");
          return attachObserverFrame(jsonContent(await inputPressCore(args, sessionKey)), getHost(sessionKey), `press ${args.button}`);
        }
        case "sequence": {
          if (!args.steps) throw new Error("input({op:'sequence'}): `steps` is required.");
          const host = getHost(sessionKey);
          const {result, image} = await runSequence(args, sessionKey);
          const response = jsonContent(result);
          if (image) response.content.push(image);
          return attachObserverFrame(response, host, "input sequence");
        }
        case "timeline": {
          if (!args.timeline) throw new Error("input({op:'timeline'}): `timeline` is required - [{frame, buttons:[...], until?|holdFrames?, port?}].");
          return attachObserverFrame(jsonContent(await inputTimelineCore(args, sessionKey)), getHost(sessionKey), "input timeline");
        }
        case "policy": {
          if (!args.script) throw new Error("input({op:'policy'}): `script` is required: JS source of (fields, history, t) => ({ports, hold?, stop?, log?, shot?, result?}).");
          const host = getHost(sessionKey);
          const r = await runPolicy(host, args, { keysFor });
          return attachObserverFrame(jsonContent({ ...r, ...coDriveFields(sessionKey) }), host, `policy ${r.looks} looks`);
        }
        case "navigate": {
          if (!args.steps) throw new Error("input({op:'navigate'}): `steps` is required.");
          // Fill per-step defaults the old navigate schema provided.
          const steps = args.steps.map((s) => ({ holdFrames: 2, maxWaitFrames: 120, settleFrames: 2, ...s }));
          return attachObserverFrame(jsonContent(await inputNavigateCore({ steps }, sessionKey)), getHost(sessionKey), "navigate");
        }
        case "layout": {
          if (!args.platform) throw new Error("input({op:'layout'}): `platform` is required.");
          return jsonContent(getInputLayoutCore(args));
        }
        case "pressKey": {
          if (!args.key) throw new Error("input({op:'pressKey'}): `key` is required (C64 keyboard key, e.g. 'f1', 'return', 'run/stop').");
          const host = getHost(sessionKey);
          if (args.verify) {
            const v = host.pressC64KeyVerify(args.key, args.frames ?? 4);
            return jsonContent({ pressedKey: v.key, matrix: [v.row, v.col], frames: v.frames, joyport: v.joyport, autoReleased: v.autoReleased, cia1: v.cia1, frameCount: host.status.frameCount, note: v.note });
          }
          const r = host.pressC64Key(args.key, args.frames ?? 4);
          return jsonContent({ pressedKey: r.key, matrix: [r.row, r.col], frames: r.frames, frameCount: host.status.frameCount });
        }
        case "typeText": {
          if (typeof args.text !== "string") throw new Error("input({op:'typeText'}): `text` is required (string fed into the C64 keyboard buffer).");
          const host = getHost(sessionKey);
          const rc = host.typeC64Text(args.text);
          return jsonContent({ typed: args.text, fedResult: rc, note: "Queued into the C64 keyboard buffer - step frames so the screen editor drains it." });
        }
        case "joyport": {
          const host = getHost(sessionKey);
          if (args.joyport === undefined) {
            return jsonContent({ joyport: host.getC64JoyPort(), note: "Active C64 joystick port. Most C64 games use port 2 (the default). Pass `joyport:1` or `joyport:2` to change it." });
          }
          const set = host.setC64JoyPort(args.joyport);
          return jsonContent({ joyport: set, set: true });
        }
        default: throw new Error(`input: unknown op '${args.op}'`);
      }
    }),
  );
}


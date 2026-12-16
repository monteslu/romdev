import { spawnSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
import { keyScancodes } from "../host/wasmcart-keys.js";
import { stateAt, divergence, branch, parallel, jobLimit } from "./replay.js";
import { record, rollback, save, shrink, summary } from "./cart-session.js";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const usage = `romdevtools replay
  run|compare|rollback|minimize|batch PLAN.json NEW_DIR
  For run/compare use steps or frames + input (keyboard transitions array or JSON path relative to PLAN.json).
  scrub REPORT.json FRAME
  diff LEFT_REPORT.json RIGHT_REPORT.json
  branch REPORT.json NEW_DIR FRAME TAIL_STEPS.json
  reload REPORT.json NEW_DIR NEW_CART
  cpu CARTWHEEL_ENGINE_DIR EXE --frames N --fields cw.tick [--repeat --jobs N ...]`;

// Cartwheel transitions replace the held set BEFORE frame N. Save the
// expanded plan so a failure bundle never depends on the input file.
export function keyboardPlan(plan, file) {
  if (!Object.hasOwn(plan, "input")) return plan;
  const { input, frames, ...base } = plan;
  if (Object.hasOwn(base, "steps")) throw Error("Choose input or steps, not both");
  if (!Number.isInteger(frames) || frames < 1 || frames > 36000) throw Error("input needs frames in 1..36000");
  if (base.profile || base.review) throw Error("Keyboard plans have no boot frame for profile or review. Use trace fields and assertions.");
  const events = typeof input === "string" ? read(resolve(dirname(file), input)) : input;
  if (!Array.isArray(events)) throw Error("input must contain an array of keyboard transitions");
  const steps = [];
  let start = 0, keys = [];
  for (const event of events) {
    if (!Number.isInteger(event?.frame) || event.frame < 1 || event.frame > frames ||
        event.frame <= start)
      throw Error("input transitions must be in strictly increasing frame order within 1..frames");
    if (!Array.isArray(event.keys) || Object.keys(event).some(k => k !== "frame" && k !== "keys"))
      throw Error("Keyboard transitions require {frame,keys}. Use steps for other input.");
    keyScancodes(event.keys);
    const duration = event.frame - (start || 1);
    if (duration) steps.push({ frames: duration, keys });
    start = event.frame;
    keys = event.keys;
  }
  steps.push({ frames: frames + 1 - (start || 1), keys });
  return { ...base, deferFirstFrame: true, steps };
}

export async function replayMain([op, file, out, arg, tail, ...args]) {
  if (!op || op === "--help") {
    console.log(usage);
    return;
  }
  if (op === "cpu") {
    // Local CLI only. Never let a server request choose a native executable.
    const flags = [arg, tail, ...args].filter(Boolean);
    const jobs = flags.indexOf("--jobs");
    if (flags.some((f) => f.startsWith("--jobs=")) || jobs !== flags.lastIndexOf("--jobs"))
      throw Error("Use one --jobs N");
    if (jobs < 0) flags.push("--jobs", "1");
    else flags[jobs + 1] = String(jobLimit(Number(flags[jobs + 1])));
    const result = spawnSync(process.execPath, [resolve(file, "tools/simulate.mjs"), resolve(out), ...flags], {
      stdio: "inherit",
    });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
    return;
  }
  if (!file || !out) throw Error(usage);
  const raw = read(file);
  const data = op === "run" || op === "compare" ? keyboardPlan(raw, file) : raw;
  if (op === "scrub") return console.log(JSON.stringify(stateAt(data.trace.history, Number(out))));
  if (op === "diff") {
    const difference = divergence(data.trace.history, read(out).trace.history);
    console.log(JSON.stringify({ difference }));
    if (difference) process.exitCode = 1;
    return;
  }
  mkdirSync(out);
  let result;
  switch (op) {
    case "run":
      result = summary(await record(data, out));
      break;
    case "compare": {
      const [gl, webgpu] = await parallel(["gl", "webgpu"], data.jobs, (backend) =>
        record({ ...data, backend }, join(out, backend), { finalShot: true }),
      );
      save(join(out, "plan.json"), { ...data, cart: resolve(data.cart) });
      const difference = gl.trace && webgpu.trace && divergence(gl.trace.history, webgpu.trace.history);
      if (difference || !gl.passed || !webgpu.passed)
        writeFileSync(join(out, "repro.txt"), "romdevtools replay compare plan.json retry\n");
      result = {
        passed: gl.passed && webgpu.passed && !difference,
        difference,
        failure: [gl, webgpu].map(r => r.trace?.failure).filter(Boolean).sort((a, b) => a.frame - b.frame)[0],
        gl: summary(gl),
        webgpu: summary(webgpu),
      };
      break;
    }
    case "branch":
    case "reload": {
      if (!data.passed || !arg) throw Error("Provide a passing report and a checkpoint or new cart");
      const frame = op === "branch" ? Number(arg) : data.trace.history.at(-1).frame;
      stateAt(data.trace.history, frame);
      const plan = op === "branch" ? branch(data.plan, frame, read(tail)) : { ...data.plan, cart: arg };
      result = summary(await record(plan, out, { reference: data, through: frame, keep: op === "reload" }));
      break;
    }
    case "rollback":
      result = await rollback(data, out);
      break;
    case "minimize":
      result = await shrink(data, out);
      break;
    case "batch": {
      if (!data.plans?.length || data.plans.length > 64) throw Error("batch requires 1..64 plans");
      const runs = await parallel(data.plans, data.jobs, async (plan, i) =>
        summary(await record(plan, join(out, String(i)))),
      );
      result = { passed: runs.every((r) => r.passed), runs };
      break;
    }
    default:
      throw Error(usage);
  }
  save(join(out, "summary.json"), result);
  console.log(JSON.stringify(result));
  if (!result.passed) process.exitCode = 1;
}

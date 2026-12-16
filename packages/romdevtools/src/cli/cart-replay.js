import { spawnSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { stateAt, divergence, branch, parallel, jobLimit } from "./replay.js";
import { record, rollback, save, shrink, summary } from "./cart-session.js";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const usage = `romdevtools replay
  run|compare|rollback|minimize|batch PLAN.json NEW_DIR
  scrub REPORT.json FRAME
  diff LEFT_REPORT.json RIGHT_REPORT.json
  branch REPORT.json NEW_DIR FRAME TAIL_STEPS.json
  reload REPORT.json NEW_DIR NEW_CART
  cpu CARTWHEEL_ENGINE_DIR EXE --frames N --fields cw.tick [--repeat --jobs N ...]`;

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
  const data = read(file);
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

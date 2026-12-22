import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PNG } from "pngjs";
import { z } from "zod";
import { readBounded } from "../../cheats/discover.js";
import { verifyWide } from "./verify.js";

export const probeSchema = z
  .array(
    z
      .object({
        frame: z.number().int().positive(),
        hud: z.array(z.record(z.string(), z.unknown())).max(16).optional(),
        edges: z.array(z.record(z.string(), z.unknown())).max(16).optional(),
      })
      .strict(),
  )
  .max(6)
  .optional();
export function checkpointProbes(plan, frames) {
  const probes = new Map();
  for (const { frame, ...probe } of plan.probes ?? []) {
    if (!frames.includes(frame) || probes.has(frame))
      throw Error("Use one probe set per requested checkpoint.");
    probes.set(frame, probe);
  }
  return probes;
}
const frame = z.number().int().min(1).max(9000);
const buttons = z
  .object(
    Object.fromEntries(
      "a b x y up down left right l r l2 r2 l3 r3 start select"
        .split(" ")
        .map((k) => [k, z.boolean().optional()]),
    ),
  )
  .extend({
    axes: z
      .object({
        lx: z.number().min(-1).max(1).optional(),
        ly: z.number().min(-1).max(1).optional(),
        rx: z.number().min(-1).max(1).optional(),
        ry: z.number().min(-1).max(1).optional(),
        lt: z.number().min(0).max(1).optional(),
        rt: z.number().min(0).max(1).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
const schedule = z
  .array(
    z
      .object({
        frames: frame,
        input: z
          .object({ ports: z.array(buttons).min(1).max(2) })
          .strict()
          .optional(),
      })
      .strict(),
  )
  .min(1)
  .max(512);
export function timeline(plan) {
  const steps = schedule.parse(plan.steps ?? [{ frames: plan.frames ?? 120 }]);
  const total = steps.reduce((n, s) => n + s.frames, 0);
  const frames = z
    .array(frame)
    .min(1)
    .max(6)
    .parse(plan.checkpoints ?? [total]);
  const budget = plan.longReplay === true ? 9000 : 3600;
  if (
    total > budget ||
    frames.some((f, i) => f > total || (i > 0 && f <= frames[i - 1]))
  )
    throw Error(
      "Use at most " + budget + " frames and increasing in-range checkpoints.",
    );
  return { steps, frames };
}

// Hardware cores own process-global GL state. One fresh worker per image
// avoids changing the active session or restoring another build's savestate.
export function replay(job) {
  return new Promise((accept, reject) => {
    const child = fork(
      fileURLToPath(new URL("./worker.js", import.meta.url)),
      [],
      {
        execArgv: ["--max-old-space-size=384"],
        stdio: ["ignore", "ignore", "pipe", "ipc"],
      },
    );
    let result,
      reason,
      stderr = "";
    const stop = (error) => {
      reason = String(error);
      child.kill("SIGKILL");
    };
    const seconds = job.platform === "dreamcast" ? 300 : 120;
    const timer = setTimeout(
      () => stop("Replay exceeded " + seconds + " seconds"),
      seconds * 1000,
    );
    child.stderr.on("data", (b) => {
      stderr = (stderr + b).slice(-600);
    });
    child.once("message", (r) => {
      result = r;
    });
    child.on("error", (e) => {
      reason = e.message;
    });
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0 && result?.shots?.length === job.frames.length && !reason)
        accept(result.shots);
      else
        reject(
          Error(
            reason ||
              result?.error ||
              "Replay stopped " + (signal ?? code) + " " + stderr,
          ),
        );
    });
    child.send(job);
  });
}

export async function compareFrames(before, after, options, dir, label) {
  const png = (path) => readBounded(path, 24 * 1024 * 1024);
  const a = await png(before),
    b = await png(after);
  const check = verifyWide(a, b, options);
  if (dir) {
    // The hardware may deliver an anamorphic raster. Preserve all rows and
    // keep the original captures for measurement. Scale only the viewing copy.
    const src = PNG.sync.read(b);
    const width = Math.round((src.height * 16) / 9);
    const out = new PNG({ width, height: src.height });
    for (let y = 0; y < src.height; y++) {
      for (let x = 0; x < width; x++) {
        const at = y * src.width + Math.floor(((x + 0.5) * src.width) / width);
        out.data.writeUInt32LE(
          src.data.readUInt32LE(at * 4),
          (y * width + x) * 4,
        );
      }
    }
    check.displayPath = resolve(dir, label + "-16x9.png");
    await writeFile(check.displayPath, PNG.sync.write(out), { flag: "wx" });
  }
  return check;
}

// Trusted CLI only. Native libraries and states are never accepted by MCP.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  rm,
  readFile,
  writeFile,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { traceSpec } from "../mod/performance.js";
import { PNG } from "pngjs";
import { z } from "zod";
import {
  timeline,
  compareFrames,
  probeSchema,
  checkpointProbes,
} from "./replay.js";
import { comparisonPage } from "./viewer.js";
import { readBounded } from "../../cheats/discover.js";

const file = z.string().max(4096).refine(isAbsolute, "Use an absolute path");
const word = z.number().int().min(0).max(0xffffffff);
const spec = z
  .object({
    path: file.refine((p) => /\.iso$/i.test(p), "Use a PS2 ISO"),
    state: file.optional(),
    outputDir: file,
    saveState: z.boolean().optional(),
    trace: traceSpec.optional(),
    watch: z.array(word.max(0x1fffffc).multipleOf(4)).max(128).default([]),
    edits: z
      .array(
        z
          .object({
            address: word.max(0x1fffffc).multipleOf(4),
            before: word,
            after: word,
          })
          .strict(),
      )
      .max(128)
      .default([]),
    probes: probeSchema,
    steps: z.array(z.unknown()).optional(),
    frames: z.number().optional(),
    checkpoints: z.array(z.number()).optional(),
    options: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export function lrps2Plan(request) {
  const r = spec.parse(request);
  if (r.watch.length && !r.saveState)
    throw Error("Use saveState:true for final EE observations.");
  if (r.frames !== undefined && r.steps) throw Error("Use steps or frames.");
  if (r.edits.length && !r.state)
    throw Error("Guarded EE edits need a matched gameplay state.");
  if (new Set(r.edits.map((e) => e.address)).size !== r.edits.length)
    throw Error("Repeated EE address");
  if (r.options?.native || r.options?.sourceAspect !== undefined)
    throw Error("LRPS2 expects a 4:3 source and 16:9 target.");
  const timing = timeline(r);
  checkpointProbes(r, timing.frames);
  return { ...r, ...timing };
}

const digest = (b) => createHash("sha256").update(b).digest("hex");
async function replay(r, core, bios, label) {
  const cwd = await mkdtemp(join(tmpdir(), "romdev-lrps2-"));
  try {
    const worker = fileURLToPath(new URL("./lrps2.py", import.meta.url));
    const edits = r.edits.map((e) => [
      e.address,
      e.before,
      label === "wide" ? e.after : e.before,
    ]);
    const input = JSON.stringify({
      core,
      bios,
      path: r.path,
      state: r.state,
      steps: r.steps,
      frames: r.frames,
      edits,
      saveState: r.saveState && label === "before",
      watch: r.watch,
      trace: r.trace,
      inputHash: r.trace ? digest(JSON.stringify(r.steps)) : undefined,
    });
    await new Promise((ok, fail) => {
      const child = execFile(
        "python3",
        ["-I", worker],
        {
          cwd,
          env: { PATH: process.env.PATH, HOME: cwd, TMPDIR: cwd },
          timeout: 120000,
          killSignal: "SIGKILL",
          maxBuffer: 256 * 1024,
        },
        (error, stdout, stderr) =>
          error
            ? fail(
                Error(
                  "LRPS2 worker: " +
                    (stderr.trim().slice(-600) || error.message),
                ),
              )
            : ok(),
      );
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    });
    if (r.trace)
      await writeFile(
        join(r.outputDir, label + "-trace.json"),
        await readBounded(join(cwd, "trace.json"), 8 << 20),
        { flag: "wx", mode: 0o600 },
      );
    const shots = [];
    for (const frame of r.frames) {
      const raw = await readFile(join(cwd, frame + ".raw"));
      const width = raw.readUInt32LE(0),
        height = raw.readUInt32LE(4);
      if (
        width > 2048 ||
        height > 1200 ||
        !width ||
        !height ||
        raw.length !== 8 + width * height * 4
      )
        throw Error("Invalid LRPS2 frame");
      const image = new PNG({ width, height });
      for (let p = 0; p < image.data.length; p += 4) {
        image.data[p] = raw[p + 10];
        image.data[p + 1] = raw[p + 9];
        image.data[p + 2] = raw[p + 8];
        image.data[p + 3] = 255;
      }
      const file = join(r.outputDir, label + "-" + frame + ".png"),
        png = PNG.sync.write(image);
      await writeFile(file, png, { flag: "wx" });
      shots.push({ frame, file, width, height, hash: digest(png) });
    }
    if (r.saveState && label === "before") {
      for (const name of ["words.json", "final.state"])
        await writeFile(
          join(r.outputDir, name),
          await readBounded(join(cwd, name), 96 << 20),
          { flag: "wx", mode: 0o600 },
        );
    }
    return shots;
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

export async function lrps2Main(args) {
  if (args.length !== 1 || args[0] === "--help")
    return console.log(
      "romdevtools widescreen lrps2 request.json (trusted Linux CLI only). Configure ROMDEV_LRPS2_CORE and ROMDEV_LRPS2_BIOS. See LRPS2.md.",
    );
  const request = JSON.parse(await readBounded(args[0], 256 * 1024));
  const r = lrps2Plan(request);
  const core = process.env.ROMDEV_LRPS2_CORE,
    bios = process.env.ROMDEV_LRPS2_BIOS;
  if (!core || !bios || !isAbsolute(core) || !isAbsolute(bios))
    throw Error(
      "Set ROMDEV_LRPS2_CORE and ROMDEV_LRPS2_BIOS to absolute paths.",
    );
  for (const [path, max] of [
    [r.path, 9 * 1024 ** 3],
    [core, 256 << 20],
    [bios, 8 << 20],
    ...(r.state ? [[r.state, 96 << 20]] : []),
  ]) {
    const s = await stat(path);
    if (!s.isFile() || !s.size || s.size > max)
      throw Error("Invalid LRPS2 input size or type: " + path);
  }
  const dir = r.outputDir;
  await mkdir(dir);
  const before = await replay(r, core, bios, "before");
  const report = {
    backend: "LRPS2 software",
    request,
    before,
    verified: false,
  };
  if (r.edits.length) {
    const repeat = await replay(r, core, bios, "control");
    const after = await replay(r, core, bios, "wide");
    const pairs = [],
      options = { ...r.options, anamorphic: true };
    const probes = checkpointProbes(r, r.frames);
    for (const [i, shot] of after.entries()) {
      const check = await compareFrames(
        before[i].file,
        shot.file,
        { ...options, ...probes.get(shot.frame) },
        dir,
        "wide-" + shot.frame,
      );
      if (repeat[i].hash !== before[i].hash) {
        check.verified = false;
        check.reasons.push("Baseline replay differs");
      }
      pairs.push({ after: shot, check });
    }
    report.repeat = repeat;
    report.variants = [{ pairs }];
    report.verified = !!options.strict && pairs.every((p) => p.check.verified);
    await writeFile(
      join(dir, "compare.html"),
      comparisonPage(before, report.variants, options),
      { flag: "wx" },
    );
  }
  const reportPath = join(dir, "report.json");
  await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
  });
  console.log(
    JSON.stringify({
      reportPath,
      verified: report.verified,
      reasons: report.variants?.[0].pairs.map((p) => p.check.reasons),
    }),
  );
}

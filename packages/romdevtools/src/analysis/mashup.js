import { createHash } from "node:crypto";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { readBounded, runIsolated } from "../cheats/discover.js";
import { resolveCore } from "../cores/registry.js";

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/);
const byte = z.number().int().min(0).max(255);
const ref = z.object({ game: id, offset: z.number().int().min(0).max(262143) }).strict();
const buttons = z.object(Object.fromEntries(
  "a b x y up down left right l r start select".split(" ").map(k => [k, z.boolean().optional()]),
)).strict();
const steps = z.array(z.object({
  frames: z.number().int().min(1).max(1800),
  input: z.object({ ports: z.array(buttons).min(1).max(2) }).strict().optional(),
}).strict()).min(1).max(128);
const rule = z.object({
  from: ref,
  on: z.enum(["change", "rise", "fall", "equals", "always"]).default("change"),
  value: byte.optional(),
  to: ref.optional(),
  set: byte.optional(),
  add: z.number().int().min(-255).max(255).optional(),
  switchTo: id.optional(),
}).strict();
const schema = z.object({
  games: z.array(z.object({
    id, platform: z.enum(["nes", "gb", "gbc", "snes", "genesis", "sms", "gg", "gba"]),
    path: z.string().min(1).max(4096),
    warmup: z.number().int().min(0).max(600).default(90),
  }).strict()).min(2).max(4),
  active: id.optional(),
  pauseInactive: z.boolean().default(false),
  rules: z.array(rule).min(1).max(32),
  watch: z.array(ref).max(16).default([]),
  steps: steps.optional(),
  branches: z.array(z.object({ id, steps }).strict()).max(8).default([]),
}).strict();

async function prepare(plan, batch) {
  const data = schema.parse(plan);
  const ids = new Set(data.games.map(g => g.id));
  if (ids.size !== data.games.length || new Set(data.branches.map(b => b.id)).size !== data.branches.length)
    throw Error("Duplicate game or branch id");
  data.active ??= data.games[0].id;
  const check = game => {
    if (!ids.has(game)) throw Error("Unknown game id " + game);
  };
  check(data.active);
  data.watch.forEach(w => check(w.game));
  for (const r of data.rules) {
    check(r.from.game);
    if (r.to) check(r.to.game);
    if (r.switchTo) check(r.switchTo);
    if (!r.to && !r.switchTo) throw Error("A mashup rule needs to or switchTo");
    if ((r.on === "equals") !== (r.value !== undefined)) throw Error("Only equals requires value");
    if (r.add !== undefined && r.set !== undefined) throw Error("Choose set or add");
    if (!r.to && (r.add !== undefined || r.set !== undefined)) throw Error("set and add require to");
  }
  if (batch && !data.steps) throw Error("Batch mashup requires steps");
  const timeline = [...(data.steps ?? []), ...data.branches.flatMap(b => b.steps)];
  if (timeline.reduce((n, s) => n + s.frames, 0) > 1800) throw Error("Mashup exceeds 1800 total frames");
  // Only the parent touches cartridge paths. The child has no write permission.
  const games = [];
  for (const { path, ...g } of data.games) {
    const core = resolveCore(g.platform);
    if (!core) throw Error("Missing emulator for " + g.platform);
    // Reject pipes before opening them. readBounded checks the opened file again.
    if (!(await stat(path)).isFile()) throw Error("Expected a regular cartridge file");
    const bytes = await readBounded(path, 8388608);
    games.push({ ...g, core, bytes, sha256: createHash("sha256").update(bytes).digest("hex") });
  }
  return { ...data, games };
}

// Interactive CLI owns its process and must dispose on exit.
export async function createMashup(plan) {
  const { openMashup } = await import("./mashup/runtime.js");
  return openMashup(await prepare(plan, false));
}

const worker = fileURLToPath(new URL("./mashup/child.js", import.meta.url));
let busy = false;
export async function mashup({ plan, outputDir }) {
  if (busy) throw Error("Another mashup is running");
  busy = true;
  try {
    const job = await prepare(plan, true);
    const report = await runIsolated(worker, job.games.map(g => g.core), job, 30000);
    report.games = job.games.map(({ id, platform, warmup, sha256 }) => ({ id, platform, warmup, sha256 }));
    if (outputDir !== undefined) {
      if (typeof outputDir !== "string" || !outputDir.trim()) throw Error("Expected output directory");
      const dir = resolve(outputDir);
      await mkdir(dir);
      report.reportPath = join(dir, "report.json");
      await writeFile(report.reportPath, JSON.stringify({ plan, ...report }, null, 2), { flag: "wx" });
    }
    return report;
  } finally {
    busy = false;
  }
}

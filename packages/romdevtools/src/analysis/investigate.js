// One immutable observation per file. A saved record is data, never a recipe
// to open another ROM, fetch a plugin, run a script, or change the live host.
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import manifest from "../../package.json" with { type: "json" };
import { z } from "zod";
import { resolveCore } from "../cores/registry.js";
import { readBounded, trial } from "../cheats/discover.js";
import { analyzeDecompile, analyzeXrefs } from "./analyze.js";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const uint = z.number().int().min(0).max(0xffffffff);
const button = z
  .object(
    Object.fromEntries(
      "a b x y up down left right l r start select"
        .split(" ")
        .map((k) => [k, z.boolean().optional()]),
    ),
  )
  .strict();
const steps = z
  .array(
    z
      .object({
        frames: z.number().int().min(1).max(1800),
        input: z
          .object({ ports: z.array(button).min(1).max(2) })
          .strict()
          .optional(),
      })
      .strict(),
  )
  .min(1)
  .max(64);
const id = z.string().regex(/^[0-9a-f]{64}$/);
const label = z
  .object({
    name: z.string().regex(/^[a-zA-Z_]\w{0,63}$/),
    address: uint,
    bank: uint.optional(),
    kind: z.enum(["function", "ram", "register", "table"]),
    reason: z.string().min(1).max(384),
    type: z.string().max(120).optional(),
  })
  .strict();
const plan = z
  .object({
    registers: z
      .array(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,14}$/))
      .max(8)
      .default([]),
    expect: z
      .array(
        z
          .object({
            frame: uint.min(1).max(600),
            side: z.enum(["control", "variant"]).default("variant"),
            offset: uint,
            value: uint.max(255),
          })
          .strict(),
      )
      .max(64)
      .default([]),
    warmup: steps.default([{ frames: 90 }]),
    control: steps.optional(),
    variant: steps,
    watch: z.array(uint).max(16).default([]),
    start: uint.default(0),
    size: z.number().int().min(1).max(65536).default(8192),
  })
  .strict();
const common = {
  parent: id.optional(),
  question: z.string().min(1).max(360).optional(),
};
const schema = z.discriminatedUnion("op", [
  z
    .object({
      op: z.literal("match"),
      ...common,
      offset: uint,
      length: uint.min(1).max(65536),
      candidates: z.array(z.string().min(1).max(65536)).min(1).max(8),
      mode: z.enum(["arm", "thumb", "m68k", "sh2", "sh4"]).optional(),
      optimization: z.enum(["O0", "O1", "O2", "O3", "Os", "Og"]).default("O2"),
    })
    .strict(),
  plan.extend({ op: z.literal("observe"), ...common }),
  z
    .object({
      op: z.literal("samples"),
      parent: id,
      frames: z.array(uint.min(1).max(600)).min(1).max(32),
      side: z.enum(["variant", "control"]).default("variant"),
    })
    .strict(),
  z.object({ op: z.literal("compare"), parent: id }).strict(),
  z
    .object({
      op: z.literal("label"),
      parent: id,
      labels: z.array(label).min(1).max(32),
    })
    .strict(),
  z.object({ op: z.literal("context"), ...common }).strict(),
  z
    .object({
      op: z.literal("graph"),
      parent: id,
      address: uint.optional(),
      bank: uint.optional(),
      offset: uint.default(0),
      limit: uint.min(1).max(32).default(10),
    })
    .strict(),
  z
    .object({
      op: z.literal("page"),
      parent: id,
      offset: uint.default(0),
      limit: z.number().int().min(256).max(12000).default(4096),
    })
    .strict(),
]);
const ramBase = {
  nes: 0,
  gb: 0xc000,
  gbc: 0xc000,
  snes: 0x7e0000,
  sms: 0xc000,
  gg: 0xc000,
  gba: 0x02000000,
  genesis: null,
};
const frames = (steps) => steps.reduce((a, s) => a + s.frames, 0);
let busy = false;
async function run(platform, bytes, recipe) {
  if (!Object.hasOwn(ramBase, platform))
    throw Error(
      "Mechanic replays support nes, gb, gbc, snes, sms, gg, gba and genesis",
    );
  const core = resolveCore(platform);
  if (!core) throw Error("Missing core for " + platform);
  const count = frames(recipe.variant);
  if (
    count > 600 ||
    frames(recipe.warmup) > 1800 ||
    recipe.size * count > 8388608
  )
    throw Error(
      "Limit warmup to 1800 frames, variant to 600, and size × frames to 8 MiB",
    );
  if (
    recipe.expect.some(
      (e) => e.frame > count || !recipe.watch.includes(e.offset),
    )
  )
    throw Error(
      "Expectations must name watched offsets within the branch duration",
    );
  const control = recipe.control ?? [{ frames: count }];
  if (frames(control) !== count)
    throw Error("control and variant must run the same number of frames");
  const cpuBase = ramBase[platform];
  const coreHash = hash(await readBounded(core.wasmPath, 64 * 1024 * 1024));
  const data = await trial(
    { core, bytes, platform, study: { ...recipe, control, cpuBase } },
    30000,
  );
  return { ...data, coreHash, core: core.coreName };
}

export function firstDifference(a, b) {
  if (
    a.coreHash !== b.coreHash ||
    a.start !== b.start ||
    a.size !== b.size ||
    a.trace.length !== b.trace.length ||
    JSON.stringify(a.watch) !== JSON.stringify(b.watch)
  )
    throw Error("Incompatible emulator, frame count or RAM window");
  const differences = {};
  for (let i = 0; i < a.trace.length; i++) {
    const x = a.trace[i],
      y = b.trace[i];
    for (const side of ["control", "variant"]) {
      const reg = side + "Registers";
      for (const name of Object.keys(x[reg] ?? {})) {
        const key = side + ".registers." + name;
        const expected = x[reg][name],
          actual = y[reg]?.[name];
        if (expected !== actual && !differences[key])
          differences[key] = { frame: i + 1, field: key, expected, actual };
      }
      for (const [j, offset] of a.watch.entries()) {
        const key = side + "." + offset;
        if (x[side][j] !== y[side][j] && !differences[key])
          differences[key] = {
            frame: i + 1,
            field: key,
            expected: x[side][j],
            actual: y[side][j],
          };
      }
    }
    for (const key of [
      "variantRam",
      "controlRam",
      "pixels",
      "controlPixels",
      "audio",
      "controlAudio",
    ])
      if (x[key] !== y[key] && !differences[key])
        differences[key] = {
          frame: i + 1,
          field: key,
          expected: x[key],
          actual: y[key],
        };
  }
  return Object.values(differences).sort((x, y) => x.frame - y.frame);
}
function constraints(data) {
  return [
    "Only the recorded inputs, RAM window, requested registers and raw video and audio outputs were checked. Timing outside these frames is unknown.",
    "RAM offsets are relative to system_ram. Writer PCs are observations, not function entry points.",
    ...(data.writeLimit ? [data.writeLimit] : []),
    ...(data.lost ? ["Write events omitted: " + data.lost] : []),
    ...(data.changedOffsets > data.changes.length
      ? ["Only the first 256 changed offsets are stored"]
      : []),
  ];
}
const maxRecord = 2097152;
async function previous(root, parent) {
  const raw = await readBounded(join(root, parent + ".json"), maxRecord);
  if (hash(raw) !== parent)
    throw Error("Evidence content changed. Restore the original record.");
  const record = JSON.parse(raw);
  if (record.format !== "romdev-study-1")
    throw Error("Unsupported evidence format");
  return record;
}
function pageArgs(dir, parent, offset = 0, limit = 4096) {
  return {
    target: "investigate",
    outputDir: dir,
    study: { op: "page", parent, offset, limit },
  };
}
export async function storeEvidence(dir, record, summary) {
  const raw = JSON.stringify(
    { ...record, romdev: manifest.version, format: "romdev-study-1" },
    null,
    2,
  );
  if (Buffer.byteLength(raw) > maxRecord)
    throw Error("Evidence exceeds 2 MiB. Use a smaller scan.");
  const key = hash(raw);
  await mkdir(dir, { recursive: true });
  try {
    await writeFile(join(dir, key + ".json"), raw, { flag: "wx", mode: 0o600 });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    await previous(dir, key);
  }
  return {
    ...summary,
    id: key,
    parent: record.parent,
    bytes: Buffer.byteLength(raw),
    page: pageArgs(dir, key),
  };
}
export async function investigate(args, annotations) {
  if (!args.outputDir)
    throw Error("Supply outputDir to retain the investigation");
  const dir = resolve(args.outputDir);
  const study = schema.parse(args.study);
  const { op, parent } = study;
  const prior = parent ? await previous(dir, parent) : null;
  if (op === "page") {
    const raw = JSON.stringify(prior, null, 2);
    const end = study.offset + study.limit;
    if (study.offset >= raw.length) throw Error("Offset past end of evidence");
    return {
      id: parent,
      offset: study.offset,
      totalChars: raw.length,
      text: raw.slice(study.offset, end),
      next: end < raw.length ? pageArgs(dir, parent, end, study.limit) : null,
    };
  }
  const platform = args.platform ?? prior?.platform;
  if (!platform || (prior && prior.platform !== platform))
    throw Error("Supply platform matching the investigation");
  let labels = z
    .array(label)
    .max(128)
    .parse(prior?.labels ?? []);
  if (op === "samples") {
    const obs = prior.observation;
    if (!obs || !prior.recipe) throw Error("Samples require an observation");
    const recipe = plan.parse(prior.recipe);
    const side = study.side;
    const inputs = (recipe[side] ?? [{ frames: obs.trace.length }]).flatMap(
      (s, i) =>
        Array.from({ length: s.frames }, (_, j) => ({
          step: i + 1,
          stepFrame: j + 1,
          ports: s.input?.ports ?? [{}],
        })),
    );
    const rows = study.frames.map((frame) => {
      const row = obs.trace[frame - 1];
      if (!row) throw Error("Frame outside observation");
      const last = frame === 1 ? obs.initial : obs.trace[frame - 2][side];
      const values = row[side];
      const { step, stepFrame, ports } = inputs[frame - 1];
      return {
        frame,
        step,
        stepFrame,
        buttons: ports.map((port) => Object.keys(port).filter((k) => port[k])),
        values,
        delta: values.map((v, j) => ((v - last[j] + 128) & 255) - 128),
        registers: row[side + "Registers"],
      };
    });
    return { id: parent, side, watch: obs.watch, rows };
  }
  if (op === "graph") {
    // Keep the bank with each endpoint. A runtime writer PC alone cannot
    // resolve which cartridge bank was mapped when that instruction ran.
    const links = prior.links ?? [];
    const selected = links.filter((e) =>
      [e.from, e.to].some(
        (x) =>
          (study.address === undefined || study.address === x.address) &&
          (study.bank === undefined || study.bank === x.bank),
      ),
    );
    const name = (x) => ({
      ...x,
      label: labels.find(
        (l) =>
          l.address === x.address && l.bank === x.bank && l.kind === x.kind,
      )?.name,
    });
    const end = study.offset + study.limit;
    return {
      id: parent,
      total: selected.length,
      links: selected
        .slice(study.offset, end)
        .map((e) => ({ ...e, from: name(e.from), to: name(e.to) })),
      next:
        end < selected.length
          ? {
              target: "investigate",
              outputDir: dir,
              study: { ...study, offset: end },
            }
          : null,
    };
  }
  if (op === "label") {
    labels = [
      ...new Map(
        [...labels, ...study.labels].map((l) => [
          [l.kind, l.bank, l.address].join("/"),
          l,
        ]),
      ).values(),
    ];
    if (labels.length > 128)
      throw Error("Maximum 128 labels per investigation");
    const record = { ...prior, parent, labels, op };
    return storeEvidence(dir, record, {
      platform,
      added: study.labels.length,
      hypotheses: labels.length,
      limits: [
        "Labels are user or model hypotheses. A matching trace does not prove their meaning.",
      ],
    });
  }
  if (!args.path) throw Error("Supply path to a ROM");
  const bytes = await readBounded(args.path, 64 * 1024 * 1024);
  const rom = hash(bytes);
  if (prior && op !== "compare" && prior.rom !== rom)
    throw Error(
      "Different ROM. Use study.op=compare against the original observation.",
    );
  const question = study.question ?? prior?.question;
  const record = {
    platform,
    rom,
    op,
    parent,
    question,
    labels: op === "compare" && rom !== prior.rom ? [] : labels,
    bank: args.bank ?? prior?.bank,
  };
  function link(edges, limits) {
    const links = [
      ...new Map(
        [...(prior?.rom === rom ? (prior.links ?? []) : []), ...edges].map(
          (e) => [JSON.stringify(e), e],
        ),
      ).values(),
    ];
    if (links.length > 512)
      limits.push(
        "Only the latest 512 unique links are retained. Page parent records for earlier links.",
      );
    record.links = links.slice(-512);
  }
  if (op === "match") {
    const { matchRoutine } = await import("./routine-match.js");
    const { offset, length, optimization } = study;
    const mode =
      study.mode ??
      { gba: "arm", genesis: "m68k", saturn: "sh2", dreamcast: "sh4" }[
        platform
      ];
    const history = prior?.attempts ?? [];
    if (
      history.length >= 64 ||
      history.some(
        (a) => a.offset !== offset || a.length !== length || a.mode !== mode,
      )
    )
      throw Error(
        "Start a new match after 64 attempts or when changing range or mode",
      );
    if (history.length && prior.romdev !== manifest.version)
      throw Error("Start a new match after changing romdev versions");
    const attempts = [...history];
    for (const source of study.candidates) {
      if (attempts.some((a) => a.exact) || attempts.length >= 64) break;
      const digest = hash(source);
      if (
        attempts.some(
          (a) => a.digest === digest && a.optimization === optimization,
        )
      )
        continue;
      const result = await matchRoutine({
        platform,
        bytes,
        offset,
        length,
        mode,
        optimization,
        source,
      });
      attempts.push({ ...result, digest, source });
    }
    const rank = (a) =>
      a.exact
        ? 2 * length + 1
        : a.stage
          ? -2
          : a.relocations
            ? -1
            : a.matchingBytes;
    const { source: _source, ...best } = [...attempts].sort(
      (a, b) => rank(b) - rank(a),
    )[0];
    return storeEvidence(
      dir,
      { ...record, attempts },
      {
        platform,
        rom,
        attempted: attempts.length - history.length,
        total: attempts.length,
        best,
        limits: [
          "Compares complete relocatable .text including pools and padding. This checks only the selected range.",
        ],
      },
    );
  }
  if (op === "context") {
    if (platform === "saturn")
      throw Error("Use study.op=match for Saturn SH-2");
    if (args.address == null) throw Error("Supply a function entry address");
    const bank = record.bank;
    const visible = labels
      .filter((l) => l.bank === undefined || l.bank === bank)
      .sort(
        (a, b) => Number(b.bank !== undefined) - Number(a.bank !== undefined),
      );
    const fn = await analyzeDecompile(
      args.path,
      args.address,
      platform,
      bank ?? null,
      {
        project: args.project,
        splatYaml: args.splatYaml,
        segment: args.segment,
      },
    );
    const limits = [
      "Pseudocode and labels are hypotheses. Static references can miss indirect calls.",
    ];
    let refs = [];
    if (bank != null)
      limits.push("Static xrefs omitted for a bank-specific view");
    else
      try {
        refs = (await analyzeXrefs(args.path, args.address, platform)).refs;
      } catch (e) {
        limits.push("xrefs unavailable: " + e.message.slice(0, 170));
      }
    if (hash(await readBounded(args.path, 64 * 1024 * 1024)) !== rom)
      throw Error("ROM changed during analysis");
    const idioms = await annotations(bytes, platform, args.address, bank);
    const entry = visible.find(
      (l) => l.address === args.address && l.kind === "function",
    );
    link(
      refs.slice(0, 128).map((r) => ({
        relation: r.type,
        from: { kind: "instruction", address: r.from },
        to: { kind: "function", address: r.to },
      })),
      limits,
    );
    const cited = new Set([
      args.address,
      ...refs.map((r) => r.from),
      ...(prior?.observation?.writers ?? []).map((w) => w.address),
    ]);
    const related = visible.filter((l) => cited.has(l.address));
    const context = {
      address: args.address,
      entry,
      idioms,
      refs: refs.slice(0, 128),
      fn,
    };
    if (refs.length > 128)
      limits.push("Only the first 128 references are stored");
    return storeEvidence(
      dir,
      {
        ...record,
        ...context,
        recipe: prior?.recipe,
        observation: prior?.observation,
        limits,
      },
      {
        platform,
        address: args.address,
        entry,
        question,
        rom,
        idioms: idioms.slice(0, 4),
        refs: refs.slice(0, 6),
        refCount: refs.length,
        pseudocode: fn.code?.slice(0, 1600),
        warnings: fn.warnings?.slice(0, 4),
        truncated: fn.code?.length > 1600,
        labels: related.slice(0, 6),
        writers: prior?.observation?.writers?.slice(0, 4),
        limits,
      },
    );
  }
  if (busy)
    throw Error("Another investigation is running. Retry after it finishes.");
  busy = true;
  try {
    let recipe;
    if (op === "observe") {
      const { op: _op, parent: _parent, question: _question, ...rest } = study;
      recipe = plan.parse(rest);
    } else {
      if (!prior.observation || !prior.recipe)
        throw Error("Comparison requires a recorded observation");
      recipe = plan.parse(prior.recipe);
    }
    const observation = await run(platform, bytes, recipe);
    const {
      watch,
      trace,
      changes,
      changedOffsets,
      writers,
      writerOffset,
      stateHash,
    } = observation;
    const limits = constraints(observation);
    link(
      writers.map((w) => ({
        relation: "writes",
        from: { kind: "instruction", address: w.pc },
        to: { kind: "ram", address: w.address },
        firstFrame: w.firstFrame,
        hits: w.hits,
        stateHash,
      })),
      limits,
    );
    const comparison =
      op === "compare"
        ? firstDifference(prior.observation, observation)
        : undefined;
    const curves = watch.map((offset, j) => {
      const values = trace.map((t) => t.variant[j]);
      const first = values.findIndex((v) => v !== observation.initial[j]);
      const back = values.findIndex(
        (v, i) => first >= 0 && i > first && v === observation.initial[j],
      );
      return {
        offset,
        initial: observation.initial[j],
        min: Math.min(...values),
        max: Math.max(...values),
        firstChange: first + 1 || null,
        firstReturn: back + 1 || null,
      };
    });
    const failures = recipe.expect
      .map(({ offset, value, frame, side }) => ({
        offset,
        expected: value,
        frame,
        side,
        actual: trace[frame - 1][side][watch.indexOf(offset)],
      }))
      .filter((f) => f.expected !== f.actual)
      .sort((a, b) => a.frame - b.frame);
    const summary = {
      curves,
      checked: recipe.expect.length,
      firstFailure: failures[0] ?? null,
      platform,
      rom,
      question,
      stateHash,
      frames: trace.length,
      watch,
      changedOffsets,
      changes: changes.slice(0, 8),
      writers: writers.slice(0, 6),
      writerOffset,
      limits,
    };
    if (comparison)
      Object.assign(summary, {
        agrees: !comparison.length,
        first: comparison[0] ?? null,
        differences: comparison.slice(0, 6),
      });
    return storeEvidence(
      dir,
      { ...record, recipe, observation, comparison, curves, failures, limits },
      summary,
    );
  } finally {
    busy = false;
  }
}

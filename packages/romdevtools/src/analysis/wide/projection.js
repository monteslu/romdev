// Projection hints are hypotheses. Only the frame verifier can measure a view.
// For a fixed vertical FOV, multiply X by source/target and leave Y alone.
import { createHash } from "node:crypto";
import { z } from "zod";
import { mipsLoad, mipsValue, mipsEncoding } from "./mips.js";
import { mappedAddress } from "./mapping.js";

const wide = 16 / 9;
const hash = (b) => createHash("sha256").update(b).digest("hex");
const slot = z.number().int().min(0).max(0x7fffffff);
const base = z.object({
  platform: z.enum(["n64", "ps1", "dreamcast", "ps2", "psp"]),
  endian: z.enum(["be", "le", "v64"]).optional(),
  sourceAspect: z.number().min(1).max(wide).optional(),
});
const scan = base.extend({
  start: slot.default(0),
  length: slot.min(1).optional(),
  limit: slot.min(1).max(64).default(16),
});
const patch = base.extend({
  sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
  targets: z
    .array(
      z.object({
        offset: slot,
        format: z.enum([
          "f32",
          "q12",
          "q16",
          "n64",
          "i32",
          "i16",
          "mipsPair",
          "mipsUpper",
        ]),
        kind: z.enum([
          "aspect",
          "inverseAspect",
          "xScale",
          "hudX",
          "hudWidth",
          "cullXLimit",
          "hfovDegrees",
          "hfovRadians",
          "matrix",
        ]),
        value: z.number(),
        center: z.number().optional(),
      }),
    )
    .min(1)
    .max(32),
  eeBase: slot.optional(),
  eeElf: z.boolean().optional(),
});

function context(bytes, options) {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length < 4 ||
    bytes.length > 0x8000000
  )
    throw Error("Use a binary or RAM slice from 4 bytes to 128 MiB.");
  const raw = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { platform } = options;
  const header =
    platform === "n64"
      ? {
          80371240: "be",
          40123780: "le",
          37804012: "v64",
        }[raw.subarray(0, 4).toString("hex")]
      : undefined;
  const endian = options.endian ?? header ?? (platform === "n64" ? "be" : "le");
  if (endian === "v64" && platform !== "n64")
    throw Error("v64 order only applies to N64");
  if (header && endian !== header)
    throw Error("N64 header disagrees with selected byte order");
  let cartridge;
  if (header && raw.length >= 64) {
    const h = Buffer.from(raw.subarray(0, 64));
    if (header === "le") h.swap32();
    if (header === "v64") h.swap16();
    const text = (start, end) =>
      h
        .toString("latin1", start, end)
        .replace(/[^ -~]/g, " ")
        .trim();
    cartridge = { title: text(32, 52), code: text(59, 63), revision: h[63] };
  }
  const sourceAspect =
    options.sourceAspect ?? (platform === "psp" ? 480 / 272 : 4 / 3);
  const alreadyWide = sourceAspect >= 480 / 272;
  const info = {
    platform,
    endian,
    sourceAspect,
    targetAspect: wide,
    alreadyWide,
    sourceHash: hash(raw),
    ...(cartridge ? { cartridge } : {}),
  };
  // N64 stores the high halves of 16 signed 16.16 coefficients first,
  // then the low halves. A dword-swapped dump also swaps adjacent halves.
  const le = endian !== "be";
  const half = (offset) => raw[le ? "readUInt16LE" : "readUInt16BE"](offset);
  const part = (offset) => (endian === "le" ? offset ^ 2 : offset);
  const word =
    endian === "be"
      ? (p) => raw.readUInt32BE(p)
      : endian === "le"
        ? (p) => raw.readUInt32LE(p)
        : (p) => ((half(p) << 16) | half(p + 2)) >>> 0;
  const tmp = Buffer.alloc(4);
  function read(offset, format, i = 0) {
    if (format === "mipsPair") return mipsValue(word, offset);
    if (format === "mipsUpper") {
      const instruction = word(offset);
      if (
        instruction >>> 21 !== 0x1e0 ||
        !(instruction & 0x1f0000) ||
        (offset + 8 <= raw.length && mipsLoad(word, offset))
      )
        throw Error(
          "Expected a standalone MIPS LUI float, outside a paired load",
        );
      tmp.writeUInt32BE((instruction << 16) >>> 0);
      return tmp.readFloatBE();
    }
    if (format === "n64") {
      const p = part(offset + i * 2);
      return ((half(p) << 16) | half(p + 32)) / 65536;
    }
    if (format === "i16") return (half(offset) << 16) >> 16;
    const n = word(offset + i * 4);
    if (format !== "f32") return (n | 0) / scale(format);
    tmp.writeUInt32BE(n);
    return tmp.readFloatBE();
  }
  return { info, raw, read, word, part, le };
}
const scale = (format) =>
  format === "i32" ? 1 : format === "q12" ? 4096 : 65536;
function encode(value, format) {
  if (format === "i16") {
    const b = Buffer.alloc(2);
    b.writeInt16BE(Math.round(value));
    return b;
  }
  const b = Buffer.alloc(4);
  if (format === "f32" || format === "mipsPair" || format === "mipsUpper")
    b.writeFloatBE(value);
  else b.writeInt32BE(Math.round(value * scale(format)));
  return b;
}
function matrix(ctx, p, format) {
  const x = ctx.read(p, format),
    y = ctx.read(p, format, 5);
  if (
    !(
      x > 0.01 &&
      x < 50 &&
      y > 0 &&
      y < 100 &&
      Math.abs(y / x - ctx.info.sourceAspect) < 0.002
    )
  )
    return false;
  // Axis-aligned perspective projection, including transposed matrices.
  for (const i of [1, 2, 3, 4, 6, 7, 8, 9, 12, 13, 15])
    if (ctx.read(p, format, i) !== 0) return false;
  const z = ctx.read(p, format, 10);
  const a = Math.abs(ctx.read(p, format, 11)),
    b = Math.abs(ctx.read(p, format, 14));
  return (
    Number.isFinite(z) &&
    a > 0 &&
    b > 0 &&
    Number.isFinite(a + b) &&
    (a === 1 || b === 1)
  );
}
function candidate(ctx, { offset, kind, format, value, center }) {
  const { raw, info, le, part, read } = ctx;
  const size =
    format === "mipsPair"
      ? 8
      : kind === "matrix"
        ? 64
        : format === "i16"
          ? 2
          : 4;
  if (
    (format === "mipsPair" || format === "mipsUpper") &&
    (info.platform === "dreamcast" ||
      ![
        "aspect",
        "inverseAspect",
        "hfovDegrees",
        "hfovRadians",
        "xScale",
        "hudX",
        "hudWidth",
        "cullXLimit",
      ].includes(kind))
  )
    throw Error("Invalid MIPS immediate target");
  if (offset % Math.min(4, size) || offset + size > raw.length)
    throw Error("Expected aligned in-range target");
  if (
    ["i32", "i16"].includes(format) &&
    !["xScale", "hudX", "hudWidth", "cullXLimit"].includes(kind)
  )
    throw Error(
      "Integer fields require explicit X scale, HUD or culling targets",
    );
  if ((kind === "hudX") !== (center !== undefined))
    throw Error("Only hudX requires an explicit center");
  if (format === "n64" && (info.platform !== "n64" || kind !== "matrix"))
    throw Error("n64 format requires a split N64 matrix");
  if (kind === "matrix" && !matrix(ctx, offset, format))
    throw Error("Invalid projection matrix");
  const current = read(offset, format);
  if (
    !((kind === "hudX" || current > 0) && Number.isFinite(current)) ||
    !encode(current, format).equals(encode(value, format))
  )
    throw Error("Unexpected projection value at offset " + offset);
  let desired = (current * info.sourceAspect) / wide;
  if (kind === "hudX")
    desired = center + ((current - center) * info.sourceAspect) / wide;
  else if (kind === "cullXLimit")
    desired = (current * wide) / info.sourceAspect;
  else if (kind === "aspect" || kind === "inverseAspect") {
    const direct = kind === "aspect";
    if (
      Math.abs(current - (direct ? info.sourceAspect : 1 / info.sourceAspect)) >
      0.001
    )
      throw Error("Aspect constant disagrees with sourceAspect");
    desired = direct ? wide : 1 / wide;
  } else if (kind === "hfovDegrees" || kind === "hfovRadians") {
    const unit = kind === "hfovDegrees" ? Math.PI / 180 : 1;
    const angle = current * unit;
    if (angle >= Math.PI)
      throw Error("Expected horizontal FOV under 180 degrees");
    desired =
      (2 * Math.atan((Math.tan(angle / 2) * wide) / info.sourceAspect)) / unit;
  }
  let b = encode(desired, format);
  const next =
    format === "f32" || format === "mipsPair" || format === "mipsUpper"
      ? b.readFloatBE()
      : format === "i16"
        ? b.readInt16BE()
        : b.readInt32BE() / scale(format);
  if (
    !((kind === "hudX" || next > 0) && Number.isFinite(next)) ||
    next === current
  )
    throw Error("Projection loses precision");
  const updates = new Map();
  if (format === "n64") {
    if (le) b.swap16();
    for (let i = 0; i < 4; i++)
      updates.set(part(offset + (i < 2 ? 0 : 32)) + (i % 2), b[i]);
  } else {
    if (format === "mipsUpper") {
      if (b.readUInt16BE(2) !== 0)
        throw Error(
          "Standalone LUI cannot represent the requested float exactly",
        );
      b.writeUInt32BE(
        ((ctx.word(offset) & 0xffff0000) | b.readUInt16BE(0)) >>> 0,
      );
    }
    if (format === "mipsPair")
      b = mipsEncoding(ctx.word, offset, b.readUInt32BE());
    if (info.endian === "v64" || (le && format === "i16")) b.swap16();
    else if (le) b.swap32();
    b.forEach((v, i) => updates.set(offset + i, v));
  }
  const guards = [],
    edits = [];
  for (let i = offset; i < offset + size; i++) {
    const before = raw[i];
    guards.push({ offset: i, before });
    if (updates.has(i) && before !== updates.get(i))
      edits.push({ offset: i, before, after: updates.get(i) });
  }
  return { offset, kind, format, value: current, next, guards, edits };
}

export function scanProjection(bytes, options) {
  const opts = scan.parse(options);
  const ctx = context(bytes, opts);
  const { info, word, read } = ctx;
  const end = opts.start + (opts.length ?? bytes.length - opts.start);
  if (end > bytes.length || opts.start >= end)
    throw Error("Invalid scan range");
  const matrices = [],
    pairs = [],
    aspectFloats = [],
    inverseFloats = [],
    constants = [],
    fovs = [];
  const hints = new Map();
  for (const format of ["f32", "q12", "q16"]) {
    for (const [kind, value] of [
      ["aspect", info.sourceAspect],
      ["inverseAspect", 1 / info.sourceAspect],
    ])
      hints.set(encode(value, format).readUInt32BE(), { format, kind });
  }
  for (const deg of [45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 100, 110]) {
    for (const [kind, value] of [
      ["hfovDegrees", deg],
      ["hfovRadians", (deg * Math.PI) / 180],
    ])
      hints.set(encode(value, "f32").readUInt32BE(), { format: "f32", kind });
  }
  if (!info.alreadyWide)
    for (let p = Math.ceil(opts.start / 4) * 4; p + 4 <= end; p += 4) {
      const n = word(p);
      if (
        info.platform !== "dreamcast" &&
        n >>> 21 === 0x1e0 &&
        pairs.length < opts.limit &&
        p + 8 <= end
      ) {
        const pair = mipsLoad(word, p);
        const hint = pair && hints.get(pair.bits);
        if (hint?.format === "f32") {
          const hit = { offset: p, kind: hint.kind, format: "mipsPair" };
          if (hint.kind.startsWith("hfov")) {
            if (fovs.length < opts.limit) fovs.push(hit);
          } else pairs.push(hit);
        }
      }
      if (
        aspectFloats.length < opts.limit ||
        inverseFloats.length < opts.limit ||
        constants.length < opts.limit ||
        fovs.length < opts.limit
      ) {
        const hit = hints.get(n);
        if (hit) {
          const list = hit.kind.startsWith("hfov")
            ? fovs
            : hit.format !== "f32"
              ? constants
              : hit.kind === "aspect"
                ? aspectFloats
                : inverseFloats;
          if (list.length < opts.limit) list.push({ ...hit, offset: p });
        }
      }
      if (p + 64 > end || word(p + 4) !== 0) continue;
      if (n && !word(p + 60) && word(p + 8) === 0) {
        for (const format of ["f32", "q16", "q12"]) {
          if (matrix(ctx, p, format)) {
            matrices.push({ offset: p, format, kind: "matrix" });
            break;
          }
        }
      }
      if (
        info.platform === "n64" &&
        (n || word(p + 32)) &&
        matrix(ctx, p, "n64")
      )
        matrices.push({ offset: p, format: "n64", kind: "matrix" });
      if (matrices.length >= opts.limit) break;
    }
  // A coefficient like 0.75 can also look like an independent inverse
  // aspect. Never recommend a second write inside an identified matrix.
  const candidates = [
    ...matrices,
    ...pairs,
    ...aspectFloats,
    ...inverseFloats,
    ...constants,
    ...fovs,
  ]
    .filter(
      (hit) =>
        hit.kind === "matrix" ||
        !matrices.some(
          (m) => hit.offset >= m.offset && hit.offset < m.offset + 64,
        ),
    )
    .slice(0, opts.limit)
    .map((hit) =>
      candidate(ctx, { ...hit, value: read(hit.offset, hit.format) }),
    );
  return { ...info, candidates, verified: false };
}

export function patchProjection(bytes, options) {
  const opts = patch.parse(options);
  const ctx = context(bytes, opts);
  const { info, raw } = ctx;
  if (info.sourceHash !== opts.sourceHash) throw Error("Source hash mismatch");
  if (info.alreadyWide)
    throw Error(
      "Already wide. Supply sourceAspect only for a confirmed narrow camera.",
    );
  const used = new Set(),
    edits = [],
    guards = [],
    targets = [];
  for (const target of opts.targets) {
    const row = candidate(ctx, target);
    for (const guard of row.guards) {
      if (used.has(guard.offset)) throw Error("Overlapping projection targets");
      used.add(guard.offset);
      guards.push(guard);
    }
    edits.push(...row.edits);
    targets.push({ ...target, value: row.value, next: row.next });
  }
  const variant = Buffer.from(raw);
  for (const { offset, after } of edits) variant[offset] = after;
  const manifest = {
    ...info,
    variantHash: hash(variant),
    targets,
    guards,
    edits,
    verified: false,
  };
  let pnach;
  if (opts.eeBase !== undefined || opts.eeElf) {
    if (
      info.platform !== "ps2" ||
      info.endian !== "le" ||
      (opts.eeElf && opts.eeBase !== undefined) ||
      (!opts.eeElf &&
        (opts.eeBase % 4 ||
          opts.eeBase + raw.length > 0x2000000 ||
          raw.readUInt32BE(0) === 0x7f454c46))
    )
      throw Error(
        "PNACH needs either eeElf:true with a PS2 ELF or eeBase for a little-endian PS2 EE RAM slice",
      );
    const eeAddress = (target) => {
      const length =
        target.format === "mipsPair"
          ? 8
          : target.kind === "matrix"
            ? 64
            : target.format === "i16"
              ? 2
              : 4;
      const address = opts.eeElf
        ? mappedAddress(raw, "ps2", target.offset, length)
        : opts.eeBase + target.offset;
      if (
        address === null ||
        address % Math.min(length, 4) ||
        address + length > 0x2000000
      )
        throw Error("Target outside aligned PS2 EE RAM or file-backed segment");
      target.eeAddress = address;
      return address;
    };
    if (opts.eeElf) manifest.eeElf = true;
    else manifest.eeBase = opts.eeBase;
    const hex = (n) => n.toString(16).toUpperCase().padStart(8, "0");
    // PCSX2 uses EE addresses, never on-disc offsets. Emit only selected words.
    pnach = [
      "[Romdev Hor+ 16:9]",
      "gsaspectratio=16:9",
      ...targets.flatMap((t) => {
        const addr = eeAddress(t);
        return (t.format === "mipsPair" ? [0, 4] : [0]).map(
          (delta) =>
            "patch=1,EE," +
            hex(addr + delta) +
            (t.format === "i16"
              ? ",short," + hex(variant.readUInt16LE(t.offset)).slice(-4)
              : ",word," + hex(variant.readUInt32LE(t.offset + delta))),
        );
      }),
      "",
    ].join("\n");
  }
  return { bytes: variant, manifest, pnach };
}

// Re-read the same locations after a controlled zoom. A second generic scan
// would lose FOV fields as soon as they moved off a round angle.
export function trackProjection(bytes, options) {
  const ctx = context(bytes, base.parse(options));
  const targets = patch.shape.targets.max(64).parse(options.targets);
  const candidates = [],
    rejected = [];
  for (const t of targets) {
    try {
      if (
        t.offset +
          (t.format === "mipsPair"
            ? 8
            : t.kind === "matrix"
              ? 64
              : t.format === "i16"
                ? 2
                : 4) >
        bytes.length
      )
        throw Error("Out of range");
      const value = ctx.read(t.offset, t.format);
      const { offset, kind, format, next } = candidate(ctx, { ...t, value });
      const direction = Math.sign(value - t.value);
      const response = kind.startsWith("hfov")
        ? -direction
        : ["matrix", "xScale"].includes(kind)
          ? direction
          : 0;
      const zoom = response > 0 ? "in" : response < 0 ? "out" : null;
      candidates.push({
        offset,
        kind,
        format,
        value,
        next,
        ...(t.center === undefined ? {} : { center: t.center }),
        previous: t.value,
        changed: direction !== 0,
        zoom,
      });
    } catch (e) {
      rejected.push({ offset: t.offset, reason: e.message });
    }
  }
  const rank = (t) => (t.zoom === options.zoom ? 0 : t.zoom ? 2 : 1);
  candidates.sort((a, b) => rank(a) - rank(b));
  return {
    ...ctx.info,
    candidates,
    rejected,
    verified: false,
    note: "Repeat with the reverse zoom. Constant aspect ratios can remain valid. Recheck individual candidates with apply and status.",
  };
}

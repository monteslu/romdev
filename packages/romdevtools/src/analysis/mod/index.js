import { createHash, randomUUID } from "node:crypto";
import { open, link, unlink, stat } from "node:fs/promises";
import { isAbsolute, dirname, join } from "node:path";
import { z } from "zod";
import { readDiscExecutable } from "../wide/iso.js";
import { mappedOffset, ranges } from "../wide/mapping.js";
import {
  assemble,
  executable,
  hook,
  inspect,
  query,
  remap,
  remapped,
  word,
} from "./mips.js";
import { compare } from "./performance.js";

const member = z.string().min(1).max(512);
const encoding = z.enum(["utf8", "utf16le", "latin1"]).default("utf8");
const text = z.string().min(1).max(16384);
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const edit = z.union([
  z.strictObject({
    kind: z.literal("word").optional(),
    address: word.multipleOf(4),
    before: word,
    after: word,
  }),
  remap,
  hook,
  z.strictObject({
    kind: z.literal("text"),
    member,
    offset: word,
    encoding,
    before: text,
    after: z.string().max(16384),
    pad: z.enum(["space", "zero"]).optional(),
  }),
  z.strictObject({
    kind: z.literal("bytes"),
    member,
    offset: word,
    before: text,
    after: text,
  }),
]);
const feature = z.strictObject({
  id,
  requires: z.array(id).max(64).default([]),
  edits: z.array(edit).min(1).max(8192),
});
const scan = z.strictObject({
  action: z.literal("scan"),
  ...query,
  directory: z.string().max(512).default(""),
  skip: word.default(0),
  find: z.strictObject({ member, text, encoding }).optional(),
});
const recipe = z.strictObject({
  action: z.enum(["preview", "build"]),
  sourceHash: z.string().regex(/^[0-9a-f]{64}$/),
  features: z.array(feature).min(1).max(64),
  select: z.array(id).min(1).max(64).optional(),
});
function check(ok, msg) {
  if (!ok) throw Error(msg);
}
function pack(words) {
  const b = Buffer.alloc(words.length * 4);
  words.forEach((w, i) => b.writeUInt32LE(w, 4 * i));
  return b;
}
function encode(s, codec) {
  const b = Buffer.from(s, codec);
  check(
    codec === "hex"
      ? b.toString("hex") === s.toLowerCase()
      : b.toString(codec) === s,
    "Invalid " + codec + " data",
  );
  return b;
}
function asset(e) {
  const codec = e.kind === "bytes" ? "hex" : e.encoding;
  const before = encode(e.before, codec);
  let after = encode(e.after, codec);
  if (after.length < before.length && e.pad) {
    const n = before.length - after.length;
    after = Buffer.concat([
      after,
      e.pad === "zero"
        ? Buffer.alloc(n)
        : encode(" ".repeat(n / (codec === "utf16le" ? 2 : 1)), codec),
    ]);
  }
  check(
    before.length === after.length,
    "Fixed-size edits require equal bytes or explicit text padding",
  );
  return { before, after };
}
function selection(p) {
  const all = new Map(p.features.map((f) => [f.id, f]));
  check(all.size === p.features.length, "Duplicate feature ID");
  const ids = p.select ?? [...all.keys()];
  check(new Set(ids).size === ids.length, "Duplicate selection");
  return ids.map((id) => {
    const f = all.get(id);
    check(f, "Unknown feature " + id);
    for (const dep of f.requires)
      check(ids.includes(dep), id + " requires " + dep);
    return f;
  });
}
async function compose(game, features, getMember) {
  const spans = [];
  let total = 0;
  function add(file, id, offset, before, after, extra = {}) {
    total += before.length;
    check(total <= 8 << 20 && spans.length < 8192, "Edit budget exceeded");
    check(
      file.bytes.subarray(offset, offset + before.length).equals(before),
      "Stale or out-of-bounds edit in " +
        id +
        " at " +
        file.name +
        "+" +
        offset,
    );
    spans.push({
      id,
      member: file.name,
      offset: file.offset + offset,
      before,
      after,
      ...extra,
    });
  }
  for (const { id, edits } of features)
    for (const e of edits) {
      if (e.member) {
        const file = await getMember(e.member);
        const { before, after } = asset(e);
        add(file, id, e.offset, before, after);
        continue;
      }
      const address = e.address;
      const pos = mappedOffset(game.bytes, game.platform, address);
      check(pos !== null, "Unmapped or ambiguous address " + address);
      if (e.kind === "hook") {
        const { body, after, original } = assemble(game, e);
        add(game, id, pos, pack([e.before, e.delay]), pack([after, e.delay]), {
          address,
          original,
        });
        add(
          game,
          id,
          executable(game, e.cave, body.length * 4),
          Buffer.alloc(body.length * 4),
          pack(body),
          { address: e.cave },
        );
      } else {
        if (e.kind === "remap") executable(game, address, 4);
        add(
          game,
          id,
          pos,
          pack([e.before]),
          pack([e.kind === "remap" ? remapped(e) : e.after]),
          { address, context: e.context },
        );
      }
    }
  spans.sort((a, b) => a.offset - b.offset);
  for (let i = 1; i < spans.length; i++) {
    const a = spans[i - 1],
      b = spans[i];
    check(
      a.offset + a.after.length <= b.offset,
      "Conflict between " +
        a.id +
        " and " +
        b.id +
        " at disc offset " +
        b.offset,
    );
  }
  return spans;
}
// Stream one disc at a time. Recheck the original spans in the actual copy,
// including edits split across chunk boundaries.
async function stream(file, size, spans = [], out) {
  const hash = createHash("sha256"),
    result = spans.length ? createHash("sha256") : null;
  const buffer = Buffer.alloc(4 << 20);
  let i = 0;
  for (let p = 0; p < size; ) {
    const { bytesRead: n } = await file.read(
      buffer,
      0,
      Math.min(buffer.length, size - p),
      p,
    );
    check(n, "Short disc read");
    const b = buffer.subarray(0, n);
    hash.update(b);
    while (i < spans.length && spans[i].offset < p + n) {
      const s = spans[i],
        start = Math.max(0, p - s.offset),
        end = Math.min(s.before.length, p + n - s.offset),
        local = s.offset + start - p;
      check(
        b
          .subarray(local, local + end - start)
          .equals(s.before.subarray(start, end)),
        "Disc changed during copy",
      );
      s.after.copy(b, local, start, end);
      if (end < s.before.length) break;
      i++;
    }
    result?.update(b);
    if (out) await out.writeFile(b);
    p += n;
  }
  check(
    i === spans.length && (await file.stat()).size === size,
    "Invalid disc extent or size changed",
  );
  return { sourceHash: hash.digest("hex"), outputHash: result?.digest("hex") };
}
async function emit(file, size, spans, sourceHash, output) {
  const temp = output && join(dirname(output), ".romdev-" + randomUUID());
  const dest = temp && (await open(temp, "wx+", 0o600));
  try {
    const report = await stream(file, size, spans, dest);
    check(report.sourceHash === sourceHash, "Source SHA-256 mismatch");
    if (dest) {
      await dest.sync();
      check(
        (await stream(dest, size)).sourceHash === report.outputHash,
        "Output verification failed",
      );
      await link(temp, output);
    }
    return report;
  } finally {
    if (dest) {
      try {
        await dest.close();
      } finally {
        await unlink(temp);
      }
    }
  }
}
export async function mod({ platform, path, plan, output }) {
  if (plan?.action === "compare") {
    check(!output, "Only build accepts output");
    return compare(plan);
  }
  check(
    ["ps1", "ps2", "psp"].includes(platform) && path && isAbsolute(path),
    "Specify ps1, ps2 or psp and an absolute plain ISO path",
  );
  const p = plan?.action === "scan" ? scan.parse(plan) : recipe.parse(plan);
  if (p.action === "build") {
    check(
      output && isAbsolute(output) && /\.iso$/i.test(output),
      "Use a fresh absolute output ending in .iso",
    );
    try {
      await stat(output);
      throw Error("Output already exists");
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
  } else check(!output, "Only build accepts output");
  const info = await stat(path);
  check(info.isFile(), "Expected regular ISO file");
  const handle = await open(path, "r");
  try {
    const { size } = await handle.stat();
    check(size <= 9 * 1024 ** 3, "Disc exceeds 9 GiB");
    const read = (options) =>
      readDiscExecutable(path, platform, { handle, ...options });
    const game = { ...(await read()), platform };
    check(
      ranges(game.bytes, platform).length,
      "Expected fixed-address game executable",
    );
    const members = new Map([[game.name, game]]);
    let budget = 128 << 20;
    async function getMember(name) {
      const key = name.toUpperCase();
      if (!members.has(key)) {
        check(members.size <= 64, "Too many members");
        const f = await read({ member: key });
        budget -= f.bytes.length;
        check(budget >= 0, "Asset read budget exceeded");
        members.set(key, f);
      }
      return members.get(key);
    }
    if (p.action === "scan") {
      const entries = await read({ directory: p.directory });
      const matches = [];
      if (p.find) {
        const f = await getMember(p.find.member),
          b = encode(p.find.text, p.find.encoding);
        for (
          let i = f.bytes.indexOf(b);
          i >= 0 && matches.length < 128;
          i = f.bytes.indexOf(b, i + 1)
        )
          matches.push(i);
      }
      return {
        ...(await stream(handle, size)),
        boot: game.name,
        size,
        ...inspect(game, p),
        entries: entries.slice(p.skip, p.skip + 100),
        entryCount: entries.length,
        matches,
      };
    }
    const features = selection(p),
      spans = await compose(game, features, getMember);
    const report = await emit(handle, size, spans, p.sourceHash, output);
    return {
      ...report,
      output,
      size,
      selected: features.map((f) => f.id),
      count: spans.length,
      changes: spans
        .slice(0, 128)
        .map(({ before, after, ...rest }) => ({
          ...rest,
          length: after.length,
          ...(after.length === 4
            ? { before: before.readUInt32LE(), after: after.readUInt32LE() }
            : {}),
        })),
    };
  } finally {
    await handle.close();
  }
}

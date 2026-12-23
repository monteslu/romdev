import { z } from "zod";
import { ranges, mappedOffset } from "../wide/mapping.js";

export const word = z.number().int().min(0).max(0xffffffff);
const pc = word.multipleOf(4);
const displacement = z.number().int().min(-32768).max(32767);
export const query = {
  padOffsets: z.array(displacement).min(1).max(32).optional(),
  baseRegister: word.max(31).optional(),
  callsTo: pc.optional(),
  caveBytes: word.min(8).max(65536).multipleOf(4).default(128),
  from: pc.default(0),
  until: pc.optional(),
};
export const remap = z.strictObject({
  kind: z.literal("remap"),
  context: z.string().trim().min(1).max(80),
  address: pc,
  before: word,
  to: displacement,
});
const target = z.union([pc, z.literal("original")]);
export const hook = z.strictObject({
  kind: z.literal("hook"),
  address: pc,
  before: word,
  delay: word,
  cave: pc,
  body: z
    .array(
      z.union([
        word,
        z.strictObject({ jump: target, link: z.boolean().default(false) }),
        z.strictObject({ branch: word, index: word }),
        z.strictObject({ loadAddress: word, register: word.min(1).max(31) }),
      ]),
    )
    .min(2)
    .max(4096),
});
const loads = new Map([
  [32, "lb"],
  [33, "lh"],
  [35, "lw"],
  [36, "lbu"],
  [37, "lhu"],
]);
function destination(addr, w) {
  return (((addr + 4) & 0xf0000000) | ((w & 0x3ffffff) << 2)) >>> 0;
}
function jump(addr, to, link) {
  if ((addr + 4) >>> 28 !== to >>> 28) throw Error("Jump crosses MIPS region");
  return ((link ? 3 : 2) << 26) | ((to >>> 2) & 0x3ffffff);
}
function load(w) {
  const op = loads.get(w >>> 26);
  if (!op) throw Error("Expected a MIPS button load");
  return {
    op,
    baseRegister: (w >>> 21) & 31,
    register: (w >>> 16) & 31,
    displacement: (w << 16) >> 16,
  };
}
export function executable(game, address, length) {
  const offset = mappedOffset(game.bytes, game.platform, address, length);
  if (
    offset === null ||
    !ranges(game.bytes, game.platform).some(
      (r) =>
        r.executable &&
        address >= r.addr &&
        address + length <= r.addr + r.size,
    )
  )
    throw Error("Expected unambiguous executable span at " + address);
  return offset;
}
export function remapped(e) {
  const { op } = load(e.before);
  const alignment = { lb: 1, lbu: 1, lh: 2, lhu: 2, lw: 4 }[op];
  if (e.to % alignment) throw Error("Unaligned controller displacement");
  return ((e.before & 0xffff0000) | (e.to & 65535)) >>> 0;
}
export function assemble(game, e) {
  if (e.before >>> 26 !== 3) throw Error("Hook requires an existing JAL");
  const original = destination(e.address, e.before);
  executable(game, original, 4);
  const offset = executable(game, e.address, 8);
  if (game.bytes.readUInt32LE(offset + 4) !== e.delay)
    throw Error("Stale delay slot");
  const body = [];
  for (const item of e.body) {
    const here = e.cave + 4 * body.length;
    if (typeof item === "number") body.push(item);
    else if ("loadAddress" in item) {
      const r = item.register;
      body.push(
        0x3c000000 | (r << 16) | (item.loadAddress >>> 16),
        0x34000000 | (r << 21) | (r << 16) | (item.loadAddress & 65535),
      );
    } else if ("jump" in item) {
      const to = item.jump === "original" ? original : item.jump;
      executable(game, to, 4);
      body.push(jump(here, to, item.link));
    } else {
      const delta = item.index - body.length - 1;
      if (
        ![4, 5, 6, 7].includes(item.branch >>> 26) ||
        item.branch & 65535 ||
        delta < -32768 ||
        delta > 32767
      )
        throw Error("Invalid branch template or displacement");
      body.push(item.branch | (delta & 65535));
    }
  }
  for (const item of e.body)
    if (item.index >= body.length) throw Error("Branch outside body");
  let delay = false;
  for (const w of body) {
    const op = w >>> 26;
    const transfer =
      (op >= 1 && op <= 7) ||
      (op >= 20 && op <= 23) ||
      (!op && [8, 9].includes(w & 63));
    if (transfer && delay) throw Error("Control transfer in delay slot");
    delay = transfer;
  }
  if (delay) throw Error("Missing delay slot");
  executable(game, e.cave, 4 * body.length);
  return { body, after: jump(e.address, e.cave, true), original };
}
export function inspect(game, q) {
  if (q.until !== undefined && q.until <= q.from)
    throw Error("Expected from < until");
  const caves = [],
    loadsFound = [],
    calls = [],
    offsets = new Set(q.padOffsets);
  let truncated = false,
    budget = game.bytes.length;
  for (const r of ranges(game.bytes, game.platform)) {
    if (!r.executable) continue;
    budget -= r.size;
    if (budget < 0) throw Error("Excessive overlapping executable ranges");
    let start = null,
      prologue = null;
    const end = Math.min(q.until ?? 2 ** 32, r.addr + r.size);
    function flush(addr) {
      if (
        start !== null &&
        addr - start >= q.caveBytes &&
        mappedOffset(game.bytes, game.platform, start, addr - start) !== null
      ) {
        if (caves.length < 32)
          caves.push({ address: start, bytes: addr - start });
        else truncated = true;
      }
      start = null;
    }
    for (
      let a = Math.ceil(Math.max(q.from, r.addr) / 4) * 4;
      a + 4 <= end;
      a += 4
    ) {
      const w = game.bytes.readUInt32LE(r.offset + a - r.addr);
      // A negative addiu sp,sp,imm often opens a stack frame. Leaf functions
      // can omit it, so never use this hint as an automatic edit boundary.
      if (w >>> 16 === 0x27bd && w & 0x8000) prologue = a;
      if (w === 0x03e00008) prologue = null;
      if (!w) {
        start ??= a;
        continue;
      }
      if (start !== null) flush(a);
      if (w >>> 26 === 3 && destination(a, w) === q.callsTo && a + 8 <= end) {
        if (calls.length < 64)
          calls.push({
            address: a,
            before: w,
            delay: game.bytes.readUInt32LE(r.offset + a - r.addr + 4),
          });
        else truncated = true;
      }
      if (offsets.has((w << 16) >> 16) && loads.has(w >>> 26)) {
        const l = load(w);
        if (q.baseRegister !== undefined && q.baseRegister !== l.baseRegister)
          continue;
        if (loadsFound.length < 128)
          loadsFound.push({
            address: a,
            before: w,
            ...l,
            nearbyPrologue:
              prologue !== null && a - prologue < 4096 ? prologue : undefined,
          });
        else truncated = true;
      }
    }
    if (start !== null) flush(end - (end % 4));
  }
  return {
    caves,
    loads: loadsFound,
    calls,
    truncated,
    warning:
      "Candidates only. Verify unused space, input context and delay slots in gameplay.",
  };
}

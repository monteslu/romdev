import { checkPspInput } from "./psp.js";
import { open } from "node:fs/promises";

// One plain ISO9660 volume. Paths stay inside the image and are never
// passed to the host filesystem. Members are read from contiguous extents.
const sector = 2048;
function check(ok, message) {
  if (!ok) throw Error(message);
}

function both32(b, p) {
  const n = b.readUInt32LE(p);
  check(n === b.readUInt32BE(p + 4), "Inconsistent ISO9660 extent or size");
  return n;
}

function record(b, p) {
  const n = b[p];
  check(
    n >= 34 &&
      p + n <= b.length &&
      (p % sector) + n <= sector &&
      b[p + 32] > 0 &&
      33 + b[p + 32] <= n,
    "Invalid ISO9660 directory record",
  );
  const name = b
    .toString("latin1", p + 33, p + 33 + b[p + 32])
    .toUpperCase()
    .replace(/;1$/, "");
  return {
    n,
    name,
    flags: b[p + 25],
    offset: both32(b, p + 2) * sector,
    length: both32(b, p + 10),
    special: b[p + 1] || b[p + 26] || b[p + 27] || b[p + 25] & 0x84,
  };
}

async function primary(read) {
  for (let i = 16; i < 48; i++) {
    const b = await read(i * sector, sector);
    check(
      b.toString("latin1", 1, 6) === "CD001" && b[6] === 1,
      "Expected plain ISO9660 with 2048-byte sectors",
    );
    if (b[0] === 255) break;
    if (b[0] !== 1) continue;
    check(
      b.readUInt16LE(128) === sector && b.readUInt16BE(130) === sector,
      "Expected 2048-byte logical blocks",
    );
    return { root: record(b, 156), length: both32(b, 80) * sector };
  }
  throw Error("Missing ISO9660 primary volume descriptor");
}

function bootPath(bytes, platform) {
  const key = platform === "ps2" ? "BOOT2" : "BOOT";
  const lines = bytes
    .toString("latin1")
    .replace(/\0+$/, "")
    .split(/[\r\n]/)
    .filter((line) => line.split("=")[0].trim().toUpperCase() === key);
  check(lines.length === 1, "Expected one " + key + " entry in SYSTEM.CNF");
  const match = lines[0]
    .replaceAll("\\", "/")
    .match(/^\s*BOOT2?\s*=\s*cdrom0?:\/*([A-Za-z0-9_./-]+)(?:;1)?\s*$/i);
  check(match, "Unsupported SYSTEM.CNF boot path. Expected a plain cdrom path");
  const parts = match[1].toUpperCase().split("/");
  check(
    parts.length <= 8 &&
      parts.every((p) => p && p !== "." && p !== ".." && p.length <= 128),
    "Invalid ISO9660 boot path",
  );
  return parts;
}

function validate(bytes, platform) {
  if (platform === "ps1") {
    check(
      bytes.length > 2048 &&
        bytes.toString("latin1", 0, 8) === "PS-X EXE" &&
        bytes.readUInt32LE(28) > 0 &&
        bytes.readUInt32LE(28) <= bytes.length - 2048,
      "Expected a complete PS-X EXE",
    );
    return;
  }
  check(
    bytes.length >= 52 &&
      bytes.toString("hex", 0, 7) === "7f454c46010101" &&
      bytes.readUInt16LE(18) === 8 &&
      bytes.readUInt32LE(20) === 1 &&
      bytes.readUInt16LE(40) === 52 &&
      (bytes.readUInt16LE(16) === 2 ||
        (platform === "psp" && bytes.readUInt16LE(16) === 0xffa0)),
    "Expected plain MIPS ELF32. Encrypted or compressed boot files are unsupported",
  );
}

export function ps1Payload(raw, length, mode) {
  const out = Buffer.alloc(length);
  for (let i = 0; i < Math.ceil(length / sector); i++) {
    const p = i * 2448;
    check(raw[p + 15] === mode, "Unexpected PS1 CD sector mode");
    if (mode === 2)
      check(
        !(raw[p + 18] & 32) &&
          raw.readUInt32LE(p + 16) === raw.readUInt32LE(p + 20),
        "Expected PS1 MODE2 Form 1 sectors",
      );
    const start = p + (mode === 2 ? 24 : 16);
    raw.copy(out, i * sector, start, start + sector);
  }
  return out;
}

async function ps1Chd(path) {
  const { openChd } = await import("./chd.js");
  const { info, readRaw } = await openChd(path);
  const first = info.match(
    /TRACK:1 TYPE:MODE([12])_RAW SUBTYPE:\w+ FRAMES:(\d+) PREGAP:0\b/,
  );
  check(
    first && /Tag='CHT2'/.test(info) && Number(first[2]) <= 550000,
    "PS1 CHD requires a MODE1_RAW or MODE2_RAW first track without pregap",
  );
  let calls = 0;
  return {
    size: Number(first[2]) * sector,
    async read(offset, length) {
      check(
        ++calls <= 12 && offset % sector === 0,
        "Invalid PS1 CHD extent or too many lookups",
      );
      const raw = await readRaw(offset / sector, Math.ceil(length / sector));
      return ps1Payload(raw, length, Number(first[1]));
    },
  };
}

export async function readDiscExecutable(
  path,
  platform,
  { chd = false, member, directory, handle } = {},
) {
  check(!chd || platform === "ps1", "ISO CHD lookup supports PS1 only");
  check(
    ["ps1", "ps2", "psp"].includes(platform),
    "ISO9660 boot lookup supports ps1, ps2 and psp",
  );
  const file = handle ?? (await open(path, "r"));
  try {
    const stat = await file.stat();
    check(
      stat.isFile() && stat.size >= sector * 17,
      "Expected a regular ISO9660 image",
    );
    const cd = chd ? await ps1Chd(path) : null;
    let bound = cd?.size ?? stat.size;
    async function read(offset, length) {
      check(
        length > 0 && offset + length <= bound,
        "Truncated ISO9660 image or invalid extent",
      );
      if (cd) return cd.read(offset, length);
      const b = Buffer.alloc(length);
      let pos = 0;
      while (pos < length) {
        const { bytesRead } = await file.read(
          b,
          pos,
          length - pos,
          offset + pos,
        );
        check(bytesRead, "Short ISO9660 read");
        pos += bytesRead;
      }
      return b;
    }
    const volume = await primary(read);
    check(
      volume.length <= bound && volume.length >= 17 * sector,
      "Invalid ISO9660 volume size",
    );
    bound = volume.length;
    async function lookup(parts, max) {
      let entry = volume.root;
      const listing = directory !== undefined;
      for (const name of listing ? [...parts, null] : parts) {
        check(
          entry.flags & 2 && !entry.special && entry.length <= 1024 * 1024,
          "Invalid or oversized ISO9660 directory",
        );
        const dir = await read(entry.offset, entry.length);
        let found;
        const entries = [];
        for (let p = 0; p < dir.length; ) {
          if (!dir[p]) {
            p += sector - (p % sector);
            continue;
          }
          const item = record(dir, p);
          if (listing && name === null && !["\0", "\x01"].includes(item.name)) {
            entries.push({
              name: item.name,
              directory: Boolean(item.flags & 2),
              size: item.length,
              contiguous: !item.special,
            });
          }
          if (item.name === name) {
            check(!found, "Ambiguous ISO9660 path component " + name);
            found = item;
          }
          p += item.n;
        }
        if (name === null) return entries;
        check(found, "Missing ISO9660 path component " + name);
        entry = found;
      }
      check(
        !(entry.flags & 2) && !entry.special && entry.length <= max,
        "Expected a bounded contiguous ISO9660 file",
      );
      if (platform === "psp" && member === undefined && entry.length >= 4)
        checkPspInput(await read(entry.offset, 4));
      return {
        bytes: await read(entry.offset, entry.length),
        name: parts.join("/"),
        offset: entry.offset,
      };
    }
    if (member !== undefined || directory !== undefined) {
      check(!chd, "Use a plain ISO for member lookup");
      const key = directory ?? member;
      const parts = key === "" ? [] : key.toUpperCase().split("/");
      check(
        parts.length <= 8 &&
          parts.every((p) => p && p !== "." && p !== ".." && p.length <= 128),
        "Invalid ISO member",
      );
      return await lookup(parts, 64 << 20);
    }
    const parts =
      platform === "psp"
        ? ["PSP_GAME", "SYSDIR", "EBOOT.BIN"]
        : bootPath((await lookup(["SYSTEM.CNF"], 65536)).bytes, platform);
    const result = await lookup(parts, (chd ? 16 : 64) * 1024 * 1024);
    validate(result.bytes, platform);
    return result;
  } finally {
    if (!handle) await file.close();
  }
}

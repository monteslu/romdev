// GD-ROM track 3 starts at logical block 45000. CHD rounds the storage
// allocated to each track up to four units, even for earlier audio tracks.
import { open } from "node:fs/promises";
import { openChd } from "./chd.js";
const base = 45000,
  sector = 2048;

function check(ok, msg) {
  if (!ok) throw Error(msg);
}

async function slice(file, offset, length) {
  const out = Buffer.alloc(length);
  for (let i = 0; i < length; ) {
    const { bytesRead } = await file.read(out, i, length - i, offset + i);
    check(bytesRead, "Truncated Dreamcast data track");
    i += bytesRead;
  }
  return out;
}

async function chdReader(path) {
  const { info, readRaw } = await openChd(path);
  check(
    /Tag='CHGD'/.test(info) && /Unit Size:\s*2,?448 bytes/.test(info),
    "Expected a GD-ROM CHD with 2448-byte sectors",
  );
  let lba = 0,
    unit = 0;
  const tracks = [];
  for (const m of info.matchAll(
    /TRACK:(\d+) TYPE:(\w+) SUBTYPE:\w+ FRAMES:(\d+) PAD:(\d+)/g,
  )) {
    const count = Number(m[3]),
      pad = Number(m[4]);
    check(
      Number(m[1]) === tracks.length + 1 &&
        count > 0 &&
        pad <= count &&
        lba + count <= 550000,
      "Invalid CHD track layout",
    );
    tracks.push({ type: m[2], lba, unit, end: lba + count - pad });
    unit += Math.ceil(count / 4) * 4;
    lba += count;
  }
  check(tracks[2]?.lba === base, "Missing Dreamcast high density data track");
  return async (at, n) => {
    const track = tracks.find((t) => at >= t.lba && at + n <= t.end);
    check(
      track?.type === "MODE1_RAW",
      "Requested extent outside a contiguous MODE1_RAW CHD track",
    );
    return readRaw(track.unit + at - track.lba, n);
  };
}

function both(b, i) {
  const value = b.readUInt32LE(i);
  check(
    value === b.readUInt32BE(i + 4),
    "Inconsistent Dreamcast ISO9660 extent",
  );
  return value;
}

export async function readDreamcastExecutable(path, { chd = false } = {}) {
  const file = await open(path, "r");
  try {
    check(
      (await file.stat()).isFile(),
      "Expected a regular Dreamcast data track",
    );
    const head = await slice(file, 0, 32);
    const compressed = head.toString("ascii", 0, 8) === "MComprHD";
    check(
      compressed === chd,
      compressed
        ? "Set chd:true with disc:true for optional chdman reads"
        : "Expected CHD header",
    );
    const sectorSize = compressed
      ? 2448
      : head.toString("latin1", 0, 16) === "SEGA SEGAKATANA "
        ? 2048
        : head.toString("latin1", 16, 32) === "SEGA SEGAKATANA "
          ? (await slice(file, 2352, 12)).equals(head.subarray(0, 12))
            ? 2352
            : 2448
          : 0;
    check(
      sectorSize,
      "Expected Dreamcast track 3 (2048/2352/2448 bytes per sector)",
    );
    const raw = compressed
      ? await chdReader(path)
      : (at, n) => slice(file, (at - base) * sectorSize, n * sectorSize);
    async function read(at, length, max) {
      const n = Math.ceil(length / sector);
      check(
        at >= base && at + n <= 550000 && length > 0 && length <= max,
        "Invalid or oversized Dreamcast extent",
      );
      const b = await raw(at, n);
      if (sectorSize === sector) return b.subarray(0, length);
      const result = Buffer.alloc(length);
      for (let i = 0; i < n; i++) {
        const p = i * sectorSize;
        check(b[p + 15] === 1, "Expected raw MODE1 sectors");
        b.copy(result, i * sector, p + 16, p + 16 + sector);
      }
      return result;
    }
    const header = await read(base, 17 * sector, 17 * sector);
    check(
      header.toString("latin1", 0, 16) === "SEGA SEGAKATANA ",
      "Invalid Dreamcast IP.BIN",
    );
    const name = header
      .toString("latin1", 96, 112)
      .replace(/[\0 ]+$/, "")
      .toUpperCase();
    check(/^[A-Z0-9_-]+\.[A-Z0-9]+$/.test(name), "Invalid Dreamcast boot name");
    const pvd = header.subarray(16 * sector);
    check(
      pvd[0] === 1 &&
        pvd.toString("latin1", 1, 6) === "CD001" &&
        pvd[6] === 1 &&
        pvd.readUInt16LE(128) === sector &&
        pvd[156] === 34 &&
        pvd[181] === 2,
      "Invalid Dreamcast ISO9660 volume",
    );
    const dir = await read(both(pvd, 158), both(pvd, 166), 1024 * 1024);
    let match;
    for (let i = 0; i < dir.length; ) {
      const size = dir[i];
      if (!size) {
        i += sector - (i % sector);
        continue;
      }
      check(
        size >= 34 &&
          i + size <= dir.length &&
          (i % sector) + size <= sector &&
          33 + dir[i + 32] <= size,
        "Invalid Dreamcast directory record",
      );
      const key = dir
        .toString("latin1", i + 33, i + 33 + dir[i + 32])
        .toUpperCase()
        .replace(/;1$/, "");
      if (key === name) {
        check(
          !match &&
            !dir[i + 1] &&
            !(dir[i + 25] & 0x86) &&
            !dir[i + 26] &&
            !dir[i + 27],
          "Ambiguous or fragmented Dreamcast boot program",
        );
        match = { lba: both(dir, i + 2), length: both(dir, i + 10) };
      }
      i += size;
    }
    check(match, "Missing Dreamcast boot program " + name);
    const { lba, length } = match;
    return {
      bytes: await read(lba, length, 16 * 1024 * 1024),
      name,
      lba,
      sectorSize,
      offset: (lba - base) * sector,
    };
  } finally {
    await file.close();
  }
}

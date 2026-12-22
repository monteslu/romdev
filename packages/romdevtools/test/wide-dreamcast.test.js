import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readDreamcastExecutable } from "../src/analysis/wide/dreamcast.js";

function track(stride) {
  const data = Buffer.alloc(22 * stride);
  const frame = (n) => data.subarray(n * stride + (stride === 2048 ? 0 : 16));
  for (let i = 0; i < 22 && stride !== 2048; i++) {
    const p = i * stride;
    data.fill(255, p + 1, p + 11);
    data[p + 15] = 1;
  }
  frame(0).write("SEGA SEGAKATANA ");
  frame(0).write("BOOT.BIN", 96);
  const pvd = frame(16);
  pvd.write("\x01CD001\x01");
  pvd.writeUInt16LE(2048, 128);
  const both = (b, i, n) => {
    b.writeUInt32LE(n, i);
    b.writeUInt32BE(n, i + 4);
  };
  pvd[156] = 34;
  pvd[181] = 2;
  both(pvd, 158, 45018);
  both(pvd, 166, 2048);
  const dir = frame(18);
  dir[0] = 44;
  both(dir, 2, 45020);
  both(dir, 10, 2052);
  dir[32] = 10;
  dir.write("BOOT.BIN;1", 33);
  frame(20).writeFloatLE(4 / 3, 0);
  frame(21).write("done");
  return data;
}

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "gd-track-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return join(dir, "track.bin");
}

for (const stride of [2048, 2352, 2448])
  test(
    "Dreamcast high-density boot lookup at " + stride + " bytes per sector",
    async (t) => {
      const path = await fixture(t);
      await writeFile(path, track(stride));
      const { bytes, name, lba, offset, sectorSize } =
        await readDreamcastExecutable(path);
      assert.equal(name, "BOOT.BIN");
      assert.equal(lba, 45020);
      assert.equal(offset, 20 * 2048);
      assert.equal(sectorSize, stride);
      assert.equal(bytes.length, 2052);
      assert.equal(bytes.readFloatLE(), Math.fround(4 / 3));
      assert.equal(bytes.toString("ascii", 2048), "done");
    },
  );

test("Dreamcast lookup rejects inconsistent, oversized, short and ambiguous extents", async (t) => {
  const path = await fixture(t);
  const data = track(2048);
  const dir = data.subarray(18 * 2048);
  await writeFile(path, data.subarray(0, -1));
  await assert.rejects(readDreamcastExecutable(path), /Truncated/);
  dir.copy(dir, 44, 0, 44);
  await writeFile(path, data);
  await assert.rejects(readDreamcastExecutable(path), /Ambiguous/);
  dir[44] = 0;
  dir.writeUInt32BE(0x2000000, 14);
  await writeFile(path, data);
  await assert.rejects(readDreamcastExecutable(path), /Inconsistent/);
  dir.writeUInt32LE(0x2000000, 10);
  await writeFile(path, data);
  await assert.rejects(readDreamcastExecutable(path), /oversized/);
});
test("CHD lookup requires explicit opt-in and a matching header", async (t) => {
  const path = await fixture(t);
  const bytes = track(2048);
  await writeFile(path, bytes);
  await assert.rejects(
    readDreamcastExecutable(path, { chd: true }),
    /CHD header/,
  );
  bytes.write("MComprHD");
  await writeFile(path, bytes);
  await assert.rejects(readDreamcastExecutable(path), /chd:true/);
});

test("CHD raw PS1 units skip subcode and accept only the expected data payload", async () => {
  const { ps1Payload } = await import("../src/analysis/wide/iso.js");
  const raw = Buffer.alloc(2448 * 2);
  raw[15] = 2;
  raw[2448 + 15] = 2;
  raw.write("start", 24);
  raw.write("end", 2448 + 24);
  const out = ps1Payload(raw, 2051, 2);
  assert.equal(out.toString("ascii", 0, 5), "start");
  assert.equal(out.toString("ascii", 2048), "end");
  assert.throws(() => ps1Payload(raw, 2048, 1), /mode/);
  raw[18] = 1;
  assert.throws(() => ps1Payload(raw, 2048, 2), /Form 1/);
  raw[18] = raw[22] = 32;
  assert.throws(() => ps1Payload(raw, 2048, 2), /Form 1/);
  raw[15] = 1;
  raw.write("MODE1", 16);
  assert.equal(ps1Payload(raw, 5, 1).toString(), "MODE1");
});

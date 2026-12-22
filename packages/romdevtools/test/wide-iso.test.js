import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readDiscExecutable } from "../src/analysis/wide/iso.js";

const block = 2048;
function image(platform) {
  const disc = Buffer.alloc(32 * block);
  const pvd = 16 * block,
    root = 20 * block,
    boot = 25 * block;
  function number(p, n) {
    disc.writeUInt32LE(n, p);
    disc.writeUInt32BE(n, p + 4);
  }
  function entry(p, id, sector, dir, size = block) {
    const n = 33 + id.length + (id.length % 2 === 0 ? 1 : 0);
    disc[p] = n;
    number(p + 2, sector);
    number(p + 10, size);
    disc[p + 25] = dir ? 2 : 0;
    disc[p + 28] = disc[p + 31] = 1;
    disc[p + 32] = id.length;
    disc.write(id, p + 33);
    return n;
  }
  disc.write("01434430303101", pvd, "hex");
  disc.write("ff434430303101", pvd + block, "hex");
  disc.writeUInt16LE(block, pvd + 128);
  disc.writeUInt16BE(block, pvd + 130);
  number(pvd + 80, 32);
  entry(pvd + 156, "\0", 20, true, block * 2);
  entry(root, "\0", 20, true, block * 2);
  if (platform === "psp") {
    entry(root + block, "PSP_GAME", 22, true);
    entry(22 * block, "SYSDIR", 23, true);
    entry(23 * block, "EBOOT.BIN;1", 25, false, 4096);
  } else {
    const line =
      (platform === "ps1" ? "BOOT = cdrom:" : "BOOT2 = cdrom0:") +
      "\\dir\\game.EXE;1\r\n";
    const n = entry(root + block, "SYSTEM.CNF;1", 22, false, line.length);
    disc.write(line, 22 * block);
    entry(root + block + n, "DIR", 23, true);
    entry(23 * block, "GAME.EXE;1", 25, false, 4096);
  }
  if (platform === "ps1") {
    disc.write("PS-X EXE", boot);
    disc.writeUInt32LE(2048, boot + 28);
  } else {
    disc.write("7f454c46010101", boot, "hex");
    disc.writeUInt16LE(2, boot + 16);
    disc.writeUInt16LE(8, boot + 18);
    disc.writeUInt32LE(1, boot + 20);
    disc.writeUInt16LE(52, boot + 40);
  }
  return disc;
}
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "rd-wide-iso-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return join(dir, "demo.iso");
}
for (const platform of ["ps1", "ps2", "psp"]) {
  test(
    platform +
      " plain ISO9660 locates only boot bytes and leaves source intact",
    async (t) => {
      const path = await fixture(t),
        raw = image(platform);
      await writeFile(path, raw);
      const result = await readDiscExecutable(path, platform);
      assert.equal(
        result.name,
        platform === "psp" ? "PSP_GAME/SYSDIR/EBOOT.BIN" : "DIR/GAME.EXE",
      );
      assert.equal(result.offset, 25 * block);
      assert.deepEqual(result.bytes, raw.subarray(25 * block, 27 * block));
      assert.deepEqual(await readFile(path), raw);
    },
  );
}
test("reject protected PSP containers, bad directory records, truncated images and unsupported paths", async (t) => {
  const path = await fixture(t);
  const reject = async (platform, edit, re) => {
    const raw = image(platform);
    edit(raw);
    await writeFile(path, raw);
    await assert.rejects(readDiscExecutable(path, platform), re);
  };
  await reject("psp", (b) => b.write("~PSP", 25 * block), /Encrypted/);
  await reject("ps2", (b) => b.write("..\\", 22 * block + 16), /boot path/);
  await reject("ps1", (b) => (b[25 * block] = 0), /PS-X EXE/);
  await reject("ps2", (b) => (b[21 * block] = 1), /directory record/);
  await reject("psp", (b) => (b[23 * block + 25] = 128), /contiguous/);
  await reject("psp", (b) => (b[23 * block + 2] = 55), /Inconsistent/);
  await reject(
    "ps1",
    (b) => {
      b.writeUInt32LE(31, 23 * block + 2);
      b.writeUInt32BE(31, 23 * block + 6);
    },
    /extent/,
  );
  await reject("psp", (b) => (b[16 * block] = 255), /primary/);
  await assert.rejects(readDiscExecutable(path, "n64"), /supports/);
});

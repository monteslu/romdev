// C64 disk save: the host-side disk read/write/inject primitives that back
// state({op:'exportDisk'/'importDisk'/'putDiskFile'}). The VICE WASM core exposes
// dedicated exports (romdev_disk_export/import/putfile) that operate on the LIVE
// mounted 1541 disk image; this is the C64 analogue of SRAM exportSram/importSram
// (the C64 save medium is a floppy, not battery RAM). Requires the patched core.

import { test, before } from "node:test";
import assert from "node:assert/strict";
import { resolveCore } from "../src/cores/registry.js";
import { LibretroHost } from "romdev-core-host/LibretroHost.js";
import { prgToD64, readDirectory, extractFile } from "../src/platforms/c64/d64.js";
import { buildExampleRom } from "./build-fixture-rom.js";

let PRG;
before(async () => { PRG = await buildExampleRom("c64"); });

async function bootDisk(t) {
  const { readFileSync } = await import("node:fs");
  const prg = new Uint8Array(readFileSync(PRG));
  const core = resolveCore("c64");
  const host = new LibretroHost();
  t.after(() => host.dispose());
  await host.loadCore(core.jsPath, core.wasmPath);
  await host.loadMedia({ platform: "c64", bytes: prgToD64(prg, { name: "GAME" }), virtualName: "/g.d64" });
  for (let i = 0; i < 200; i++) host.stepFrames(1);
  return host;
}

test("core exposes the disk read/write exports", { timeout: 60000 }, async (t) => {
  const host = await bootDisk(t);
  assert.equal(host.diskImageSupported(), true, "patched VICE core should expose disk export/import");
});

test("exportDiskImage reads the live .d64 (174848 bytes, GAME present)", { timeout: 60000 }, async (t) => {
  const host = await bootDisk(t);
  const d64 = host.exportDiskImage(8);
  assert.equal(d64.length, 174848);
  const dir = readDirectory(d64);
  assert.ok(dir.find((e) => e.name === "GAME"), "the packed program should be on the disk");
});

test("putDiskFile injects a PRG file that exportDiskImage reads back", { timeout: 60000 }, async (t) => {
  const host = await bootDisk(t);
  // a save file: 2-byte load address ($C000) + body
  const body = "DISK-SAVE-ROUNDTRIP";
  const save = new Uint8Array([0x00, 0xc0, ...Buffer.from(body, "latin1")]);
  host.putDiskFile("PROGRESS", save, 8);

  const d64 = host.exportDiskImage(8);
  const dir = readDirectory(d64);
  assert.ok(dir.find((e) => e.name === "PROGRESS"), "injected file should appear in the directory");
  const back = extractFile(d64, "PROGRESS");
  assert.ok(back, "should extract the injected file");
  // back = 2-byte load addr + body
  assert.equal(Buffer.from(back.subarray(2)).toString("latin1"), body, "save body round-trips byte-exact");
});

test("importDiskImage swaps the whole disk", { timeout: 60000 }, async (t) => {
  const { readFileSync } = await import("node:fs");
  const host = await bootDisk(t);
  const prg = new Uint8Array(readFileSync(PRG));
  const fresh = prgToD64(prg, { name: "FRESH" });
  const n = host.importDiskImage(fresh, 8);
  assert.equal(n, 174848);
  const dir = readDirectory(host.exportDiskImage(8));
  assert.deepEqual(dir.map((e) => e.name), ["FRESH"], "imported disk replaces the contents");
});

test("a partial or oversized disk import leaves the mounted disk intact", async (t) => {
  const host = await bootDisk(t);
  const before = host.exportDiskImage(8);
  for (const size of [before.length - 1, before.length + 1]) {
    assert.throws(() => host.importDiskImage(new Uint8Array(size), 8), /disk import failed/);
    assert.deepEqual(host.exportDiskImage(8), before);
  }
});

// Drive 8 must actually answer LOAD before this can exercise KERNAL SAVE.
// A second boot verifies persistence independently of the JS disk decoder.
test("a game saves to drive 8 and loads its score after a fresh boot", { timeout: 60000 }, async () => {
  const { buildC } = await import("../src/toolchains/cc65/cc65.js");
  const source = `#include <cbm.h>
#define status ((volatile unsigned char *)0xc100)
void main(void) {
  static const unsigned char score[5] = {11,22,33,44,55};
  unsigned char *saved = (unsigned char *)0xc110;
  status[1] = 0;
  status[0] = 42;
  if (cbm_load("SCORE", 8, saved) == sizeof(score)) {
    status[1] = 2;
  } else {
    status[2] = cbm_save("SCORE", 8, score, sizeof(score));
    status[1] = 1;
  }
  for (;;) {}
}`;
  const built = await buildC({ target: "c64", source });
  assert.ok(built.binary, built.log);
  const core = resolveCore("c64");
  const expected = [11, 22, 33, 44, 55];

  async function run(bytes, phase) {
    const host = new LibretroHost();
    try {
      await host.loadCore(core.jsPath, core.wasmPath);
      await host.loadMedia({ platform: "c64", bytes, virtualName: "/game.d64" });
      for (let frames = 0; frames < 2000; frames += 20) {
        host.stepFrames(20);
        const [started, done] = host.readMemory("system_ram", 0xc100, 2);
        if (started === 42 && (done === 1 || done === 2)) break;
      }
      const [started, done, error] = host.readMemory("system_ram", 0xc100, 3);
      assert.equal(started, 42, "disk autostart must reach main");
      assert.equal(done, phase, "expected SAVE on first boot and LOAD on second");
      if (phase === 1) {
        assert.equal(error, 0, "cbm_save returned a KERNAL error");
        return host.exportDiskImage(8);
      }
      assert.deepEqual([...host.readMemory("system_ram", 0xc110, 5)], expected);
    } finally {
      host.dispose();
    }
  }

  const disk = await run(prgToD64(built.binary, { name: "SAVER" }), 1);
  assert.deepEqual(readDirectory(disk).map(e => e.name), ["SAVER", "SCORE"]);
  assert.deepEqual([...extractFile(disk, "SCORE").subarray(2)], expected);
  await run(disk, 2);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeCode } from "romdev-core-host/gamegenie.js";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { layout, lookupSite, redirect } from "../src/cheats/redirect.js";
import { searchTasks } from "../src/mcp/discovery.js";
import { resetHost, clearHost } from "../src/mcp/state.js";
import { resolveCore } from "../src/cores/registry.js";

const key = "redirect-test";
const tool = buildToolRegistry(key).get("cheats");
const step = (frames) => ({ frames, input: { ports: [{}] } });
function fixture(platform) {
  // Synthetic games repeatedly read one byte into observable work RAM.
  if (platform.startsWith("gb")) {
    const b = Buffer.alloc(16 * 16384);
    b[0x147] = 1;
    b[0x148] = 3;
    b.set([0xc3, 0x50, 1], 0x100);
    b.set([0x3e, 14, 0xea, 0, 0x20, 0x3e, 85, 0xea, 0x39, 0xd5, 0xc3, 0x6d, 0x6f], 0x150);
    // HL points at a ROM pointer. The replacement directly loads HL.
    b.set([0x21, 0, 2, 0x2a, 0x66, 0x6f, 0x7e, 0xea, 1, 0xc0, 0xc3, 0x6d, 0x6f], 14 * 16384 + 0x2f6d);
    b.writeUInt16LE(0x220, 0x200);
    b[0x220] = 7;
    return b;
  }
  if (platform === "snes") {
    const b = Buffer.alloc(131072);
    b.write("REDIRECT TEST        ", 0x7fc0);
    b[0x7fd5] = 0x20;
    b[0x7fd7] = 7;
    b.writeUInt16LE(0xffff, 0x7fdc);
    b.writeUInt16LE(0x8000, 0x7ffc);
    // DBR=2, Y=1; read $02:88a4. The patched operand reads $02:0dbf.
    b.set([0x78, 0xa9, 85, 0x8d, 0xbf, 0x0d, 0xa0, 1, 0x5c, 0x38, 0x89, 2], 0);
    b.set([0x4b, 0xab, 0xb9, 0xa3, 0x88, 0x8d, 1, 0, 0x80, 0xf8], 0x10938);
    b[0x108a4] = 7;
    return b;
  }
  const b = Buffer.alloc(16 + 32768 + 8192);
  b.set([78, 69, 83, 26, 2, 1]);
  b.set([0xa9, 85, 0x85, 0x20, 0xa2, 1, 0xbd, 0, 0x90, 0x85, 1, 0x4c, 6, 0x80], 16);
  b[16 + 0x1001] = 7;
  b.writeUInt16LE(0x8000, 16 + 0x7ffc);
  return b;
}

const cases = [
  ["gb", 0x6f70, 0xd539, ["21F-709-4C2", "39F-719-7F3", "D5F-729-5D7"]],
  ["gbc", 0x6f70, 0xd539, ["21F-709-4C2", "39F-719-7F3", "D5F-729-5D7"]],
  ["snes", 0x02893a, 0x0dbe, ["8367-04AC", "D267-07DC"]],
  ["nes", 0x8006, 0x1f],
];
for (const [platform, address, target, codes] of cases) {
  test(
    "discover: " + platform + " traced redirect from a common checkpoint",
    { timeout: 60000 },
    async (t) => {
      const root = await mkdtemp(join(tmpdir(), "rd-discover-"));
      t.after(() => rm(root, { recursive: true, force: true }));
      const bytes = fixture(platform),
        path = join(root, "fixture." + platform);
      await writeFile(path, bytes);
      const outputDir = join(root, "run");
      const args = {
        op: "discover",
        strategy: "redirect",
        platform,
        path,
        targets: [target],
        watchOffsets: [1],
        warmup: [step(10)],
        steps: [step(3)],
        outputDir,
        ...(platform.startsWith("gb") ? { bank: 14 } : {}),
      };
      const r = await runTool(tool, args, key);
      assert.ok(r.ok, r.error);
      const hit = r.result.results.find((v) => v.site.address === address);
      assert.ok(hit, JSON.stringify(r.result));
      assert.deepEqual(hit.witnesses, [{ offset: 1, frame: 1, before: 7, after: 85 }]);
      if (codes) assert.deepEqual(hit.codes, codes);
      if (codes)
        assert.deepEqual(
          hit.codes.map((c) => decodeCode(c, platform)),
          codes.map((c) => decodeCode(c, platform)),
        );
      assert.deepEqual(await readFile(path), bytes);
      assert.equal(JSON.parse(await readFile(join(outputDir, "report.json"))).platform, platform);
      for (const name of ["control", "patched"])
        assert.equal((await readFile(join(outputDir, name + ".png"))).readUInt32BE(), 0x89504e47);
    },
  );
}

test("redirect rejects wrong maps, invalid targets and incomplete code groups", () => {
  const bytes = fixture("gb"),
    map = layout("gb", bytes),
    site = lookupSite("gb", bytes, map, 0x6f70, 14);
  assert.equal(lookupSite("gb", bytes, map, 0x6f70, 13), undefined);
  assert.equal(redirect("gb", map, site, 0xd539, 2), undefined);
  assert.throws(() => redirect("gb", map, site, 0xff00, 3), /work RAM/);
  assert.throws(() => layout("nes", bytes), /mapper 0/);
  assert.match(JSON.stringify(searchTasks("game genie redirect", "snes")), /discover/);
});

test("live discover finds changing target RAM, records witness and leaves session intact", async (t) => {
  const host = resetHost(key);
  t.after(() => clearHost(key));
  const core = resolveCore("nes");
  const bytes = fixture("nes");
  // Vary the target value during each frame and leave another table unreachable.
  bytes.set([0xe6, 0x20, 0x4c, 6, 0x80], 16 + 11);
  bytes.set([0xb9, 0, 0x90], 16 + 32);
  await host.loadCore(core.jsPath, core.wasmPath, { io: false });
  await host.loadMedia({ platform: "nes", bytes });
  host.stepFrames(10);
  const frame = host.status.frameCount;
  const ram = host.readMemory("system_ram", 0, 2048);
  const args = { op: "discover", steps: [step(5)], watchOffsets: [1], trials: 1 };
  const auto = await runTool(tool, args, key);
  assert.ok(auto.ok, auto.error);
  assert.equal(auto.result.source, "live");
  assert.equal(auto.result.results[0].target, 0x1f);
  assert.equal(auto.result.results[0].witnesses[0].before, 7);
  const quiet = await runTool(tool, { ...args, address: 0x8020, targets: [0x1f, 0x21] }, key);
  assert.ok(quiet.ok, quiet.error);
  assert.equal(quiet.result.nextCursor, 1);
  assert.equal(quiet.result.noChange[0].reason, "lookup-not-observed");
  assert.equal(host.status.frameCount, frame);
  assert.deepEqual(host.listActiveCheats(), []);
  assert.deepEqual(host.readMemory("system_ram", 0, 2048), ram);
});

test("discover rejects ambiguous banks and invalid controller sequences", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "rd-discover-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, "fixture.gb");
  await writeFile(path, fixture("gb"));
  const args = { op: "discover", platform: "gb", path };
  for (const invalid of [
    {},
    { bank: 16 },
    { bank: 14, steps: [step(3600)] },
    { bank: 14, steps: [{ frames: 1, input: { ports: [{ typo: true }] } }] },
    { bank: 14, trials: 1001 },
  ]) {
    const r = await runTool(tool, { ...args, ...invalid }, key);
    assert.equal(r.ok, false, JSON.stringify(invalid));
  }
});

test("discover rejects a mismatched checkpoint and the following request succeeds", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "rd-redirect-state-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, "fixture.nes"),
    statePath = join(root, "start.state");
  const bytes = fixture("nes");
  await writeFile(path, bytes);
  await writeFile(statePath, Buffer.alloc(17));
  const args = {
    op: "discover",
    platform: "nes",
    path,
    statePath,
    steps: [step(3)],
    address: 0x8006,
    watchOffsets: [1],
    targets: [31],
  };
  const fail = await runTool(tool, args, key);
  assert.equal(fail.ok, false);
  assert.match(fail.error, /size mismatch/);
  const host = resetHost(key);
  t.after(() => clearHost(key));
  const core = resolveCore("nes");
  await host.loadCore(core.jsPath, core.wasmPath, { io: false });
  await host.loadMedia({ platform: "nes", bytes });
  host.stepFrames(10);
  await writeFile(statePath, host.serializeState());
  const ok = await runTool(tool, args, key);
  assert.ok(ok.ok, ok.error);
  assert.equal(ok.result.source, "state");
  assert.equal(ok.result.results[0].witnesses[0].after, 85);
});

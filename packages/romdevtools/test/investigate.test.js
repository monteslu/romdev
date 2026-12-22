import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { investigate } from "../src/analysis/investigate.js";

async function fixture(t) {
  const outputDir = await mkdtemp(join(tmpdir(), "romdev-study-"));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  const path = join(outputDir, "input.nes");
  const rom = Buffer.alloc(16 + 32768 + 8192);
  rom.set([78, 69, 83, 26, 2, 1]);
  // Strobe pad 1 and copy bit zero to $20.
  rom.set(
    [
      0xa9, 1, 0x8d, 0x16, 0x40, 0xa9, 0, 0x8d, 0x16, 0x40, 0xad, 0x16, 0x40,
      0x29, 1, 0x85, 32, 0x4c, 0, 0x80,
    ],
    16,
  );
  rom.writeUInt16LE(0x8000, 16 + 0x7ffc);
  await writeFile(path, rom);
  return { rom, args: { path, outputDir, platform: "nes" } };
}
const variant = [{ frames: 4, input: { ports: [{ a: true }] } }, { frames: 4 }];
test("disasm retains RAM evidence, input releases, names, callers, and first failure on an edit", async (t) => {
  const { args, rom } = await fixture(t);
  const key = "investigation",
    tool = buildToolRegistry(key).get("disasm");
  const exec = async (call) => {
    const res = await runTool(tool, call, key);
    assert.ok(res.ok, JSON.stringify(res));
    return res.result;
  };
  const call = (study, extra) =>
    exec({ ...args, target: "investigate", study, ...extra });
  const a = await call({
    op: "observe",
    variant,
    watch: [32],
    registers: ["pc"],
    expect: [
      { frame: 5, offset: 32, value: 1 },
      { frame: 1, offset: 32, value: 1 },
    ],
  });
  const { rows } = await call({ op: "samples", parent: a.id, frames: [4, 5] });
  assert.deepEqual(
    rows.map((r) => r.delta[0]),
    [0, -1],
  );
  assert.deepEqual(
    rows.map((r) => r.stepFrame),
    [4, 1],
  );
  assert.deepEqual(rows[0].buttons, [["a"]]);
  assert.ok(rows[0].registers.pc >= 0x8000);
  assert.equal(a.firstFailure.frame, 5);
  assert.equal(a.firstFailure.actual, 0);
  assert.equal(a.curves[0].firstReturn, 5);
  assert.equal(a.writers[0].pc, 0x800f);
  const page = await exec({
    ...a.page,
    study: { ...a.page.study, limit: 256 },
  });
  assert.equal((await exec(page.next)).offset, 256);
  const named = await call({
    op: "label",
    parent: a.id,
    labels: [
      {
        name: "pressed",
        kind: "ram",
        address: 32,
        reason: "Tracks button press and release",
      },
    ],
  });
  const c = await call(
    { op: "context", parent: named.id },
    { address: 0x8000 },
  );
  assert.ok(c.pseudocode.length);
  assert.equal(c.labels[0].name, "pressed");
  const graph = await call({ op: "graph", parent: c.id, address: 32 });
  assert.equal(graph.links[0].to.label, "pressed");
  assert.equal(graph.links[0].from.address, 0x800f);
  const same = await call({ op: "compare", parent: c.id });
  assert.equal(same.agrees, true);
  rom[16 + 14] = 0;
  await writeFile(args.path, rom);
  const diff = await call({ op: "compare", parent: a.id });
  assert.deepEqual(diff.first, {
    frame: 1,
    field: "variant.32",
    expected: 1,
    actual: 0,
  });
  await assert.rejects(
    investigate({ ...args, study: { op: "observe", parent: a.id, variant } }),
    /Different ROM/,
  );
  await writeFile(join(args.outputDir, a.id + ".json"), "{}");
  await assert.rejects(
    investigate({ ...args, study: { op: "compare", parent: a.id } }),
    /content changed/,
  );
});
test("reject invalid observations before starting a worker", async (t) => {
  const { args } = await fixture(t);
  for (const extra of [
    { variant: [{ frames: 601 }] },
    { control: [{ frames: 3 }] },
    { expect: [{ frame: 1, offset: 32, value: 0 }] },
    { parent: "../untrusted" },
    { variant: [{ frames: 1, input: { ports: [{ typo: true }] } }] },
  ]) {
    await assert.rejects(
      investigate({ ...args, study: { op: "observe", variant, ...extra } }),
    );
  }
});
test("SH2 and ARM candidate runs resume by digest and stop at exact matches", async (t) => {
  const { args } = await fixture(t);
  const key = "rawmatch",
    tool = buildToolRegistry(key).get("disasm");
  for (const [platform, hex] of [
    ["gba", "2a0080e21eff2fe1"],
    ["saturn", "6043000b702a0009"],
  ]) {
    if (platform === "saturn") {
      const { installed } = await import("../src/plugins/install.js");
      const { sharedPackage } = await import("../src/plugins/catalog.js");
      if (!installed(sharedPackage("romdev-toolchain-sh-gcc"))) continue;
    }
    await writeFile(args.path, Buffer.from(hex, "hex"));
    const call = async (candidates, parent) => {
      const r = await runTool(
        tool,
        {
          ...args,
          platform,
          target: "investigate",
          study: { op: "match", offset: 0, length: 8, candidates, parent },
        },
        key,
      );
      assert.ok(r.ok, JSON.stringify(r));
      return r.result;
    };
    const bad = "int f(int x){return x+41;}";
    const a = await call([bad]);
    assert.ok(a.best.firstDifference);
    const b = await call([bad, "int f(int x){return x+42;}", "broken"], a.id);
    assert.equal(b.total, 2);
    assert.equal(b.attempted, 1);
    assert.ok(b.best.exact);
  }
});

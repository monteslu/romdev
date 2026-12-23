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

import { mod } from "../src/analysis/mod/index.js";
import { createHash } from "node:crypto";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
const boot = 25 * block;
const address = 0x100000;
const jump = 0x0c040008;
const button = 0x84820020;
async function sample(t, platform = "ps2") {
  const path = await fixture(t),
    disc = image(platform);
  const data = platform === "ps1" ? 2048 : 256;
  if (platform === "ps1") disc.writeUInt32LE(address, boot + 24);
  else {
    disc.writeUInt32LE(52, boot + 28);
    disc.writeUInt16LE(32, boot + 42);
    disc.writeUInt16LE(1, boot + 44);
    [1, data, address, address, 2048, 2048, 5, 4].forEach((w, i) =>
      disc.writeUInt32LE(w, boot + 52 + 4 * i),
    );
  }
  const pos = boot + data;
  disc.writeUInt32LE(jump, pos);
  disc.writeUInt32LE(button, pos + 8);
  disc.write("ABCD", pos + 100, "utf16le");
  await writeFile(path, disc);
  const sourceHash = createHash("sha256").update(disc).digest("hex");
  const req = { platform, path },
    output = path + ".new.iso";
  const run = (plan) =>
    mod({ ...req, plan, ...(plan.action === "build" ? { output } : {}) });
  return { disc, pos, req, output, run, sourceHash };
}
const hook = {
  kind: "hook",
  address,
  before: jump,
  delay: 0,
  cave: address + 128,
  body: [
    { loadAddress: 0x1234fedc, register: 8 },
    { branch: 0x11000000, index: 4 },
    0,
    { jump: "original" },
    0,
  ],
};
const control = {
  kind: "remap",
  before: button,
  address: address + 8,
  context: "driving",
  to: 14,
};
const label = {
  kind: "text",
  member: "DIR/GAME.EXE",
  offset: 356,
  encoding: "utf16le",
  before: "ABCD",
  after: "RT",
  pad: "space",
};
test("mod scan through tool registry finds calls, button reads, caves and named text", async (t) => {
  const { req, sourceHash } = await sample(t);
  const key = "disc-test",
    tools = buildToolRegistry(key);
  const r = await runTool(
    tools.get("cheats"),
    {
      ...req,
      op: "mod",
      plan: {
        action: "scan",
        directory: "DIR",
        callsTo: address + 32,
        padOffsets: [32],
        baseRegister: 4,
        find: { member: label.member, text: "ABCD", encoding: label.encoding },
      },
    },
    key,
  );
  assert.ok(r.ok, r.error);
  const scan = r.result;
  assert.equal(scan.sourceHash, sourceHash);
  assert.equal(scan.entries[0].name, "GAME.EXE");
  assert.deepEqual(scan.matches, [356]);
  assert.equal(scan.loads[0].address, address + 8);
  assert.equal(scan.calls[0].before, jump);
  assert.ok(
    scan.caves.some(
      (c) => c.address <= hook.cave && c.address + c.bytes >= hook.cave + 24,
    ),
  );
});
test("standalone builds preserve the source, guard delay slots, relocate and compose", async (t) => {
  const { run, req, sourceHash, disc, output, pos } = await sample(t);
  const features = [
    { id: "hud", edits: [hook] },
    { id: "pad", edits: [control, label], requires: ["hud"] },
  ];
  const preview = await run({ action: "preview", sourceHash, features });
  const plan = { action: "build", sourceHash, features };
  const made = await run(plan);
  assert.equal(preview.outputHash, made.outputHash);
  assert.deepEqual(await readFile(req.path), disc);
  const b = await readFile(output);
  assert.equal(b.readUInt32LE(pos), 0x0c040020);
  assert.equal(b.readUInt32LE(pos + 8), 0x8482000e);
  assert.equal(b.toString("utf16le", pos + 100, pos + 108), "RT  ");
  assert.deepEqual(
    Array.from({ length: 6 }, (_, i) => b.readUInt32LE(pos + 128 + i * 4)),
    [0x3c081234, 0x3508fedc, 0x11000001, 0, 0x08040008, 0],
  );
  assert.equal(createHash("sha256").update(b).digest("hex"), made.outputHash);
  await assert.rejects(run(plan), /already exists/);
  await assert.rejects(
    run({ ...plan, action: "preview", select: ["pad"] }),
    /requires/,
  );
  assert.equal(
    (await run({ ...plan, action: "preview", select: ["hud"] })).count,
    2,
  );
});
test("mod rejects mismatched revisions, overlapping spans, stale guards and unsupported instructions", async (t) => {
  const { run, sourceHash, output } = await sample(t);
  const build = (edits, hash = sourceHash) =>
    run({ action: "build", sourceHash: hash, features: [{ id: "a", edits }] });
  await assert.rejects(build([hook], "0".repeat(64)), /SHA-256/);
  for (const [edits, reason] of [
    [[hook, { address: address + 4, before: 0, after: 2 }], /Conflict/],
    [
      [
        control,
        {
          kind: "bytes",
          member: label.member,
          offset: 264,
          before: "20008284",
          after: "00000000",
        },
      ],
      /Conflict/,
    ],
    [[{ ...hook, cave: address + 8 }], /Stale/],
    [[{ ...hook, delay: 4 }], /delay/],
    [[{ ...hook, body: [0, { jump: "original" }] }], /delay/],
    [[{ ...hook, body: [{ branch: 0x10000000, index: 4 }, 0] }], /outside/],
    [[{ ...control, to: 7 }], /Unaligned/],
    [[{ ...control, before: 0 }], /button/],
    [[{ ...label, after: "exceeds" }], /Fixed-size/],
    [[{ ...label, member: "../secret" }], /Invalid ISO/],
    [[{ address: address + 2048, before: 0, after: 1 }], /Unmapped/],
  ])
    await assert.rejects(build(edits), reason);
  await assert.rejects(readFile(output), { code: "ENOENT" });
});
for (const platform of ["ps1", "psp"])
  test("mod maps guarded " + platform + " words", async (t) => {
    const { run, sourceHash, pos, output } = await sample(t, platform);
    await run({
      action: "build",
      sourceHash,
      features: [
        { id: "camera", edits: [{ address, before: jump, after: 0 }] },
      ],
    });
    assert.equal((await readFile(output)).readUInt32LE(pos), 0);
  });

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";
import { compileScene } from "../src/scene/index.js";
import { fitPatterns } from "../src/scene/patterns.js";
import { covered } from "../src/scene/ridge/coverage.js";

test("NES tile budget preserves exact patterns or weights the most used tiles", () => {
  const rows = [0, 255].map((v, i) => ({ bytes: Buffer.alloc(16, v), count: i ? 1 : 10 }));
  assert.deepEqual(fitPatterns(rows, 2), rows.map(r => r.bytes));
  assert.deepEqual(fitPatterns(rows, 1), [Buffer.alloc(16)]);
  assert.deepEqual(rows.map(r => r.id), [0, 0]);
  assert.throws(() => fitPatterns(rows, 0), /tileBudget/);
});

test("NES depth masks reject isolated foreground pixels and row wrapping", () => {
  const depth = new Uint8Array(9).fill(1);
  assert.equal(covered(depth, 3, 0, 0, 0), false);
  depth.fill(0, 4);
  assert.equal(covered(depth, 3, 1, 1, 0), false);
  depth[4] = 1;
  assert.equal(covered(depth, 3, 1, 1, 0), true);
});

test("NES scene options reject incompatible targets", async () => {
  const options = { outputDir: tmpdir(), sceneMode: "sprint", platform: "nes" };
  await assert.rejects(compileScene({ ...options, platform: "psp" }), /Sprint/);
  await assert.rejects(compileScene({ ...options, views: 12 }), /Sprint/);
  await assert.rejects(compileScene({ ...options, tileBudget: 64 }), /tileBudget/);
});

test("NES Sprint exports a reproducible race with chase and airborne views", { timeout: 120000 }, async t => {
  const key = "nes-sprint-test";
  const registry = buildToolRegistry(key);
  const root = await mkdtemp(join(tmpdir(), "nes-sprint-"));
  t.after(async () => {
    await clearHost(key);
    await rm(root, { recursive: true, force: true });
  });
  async function call(name, args) {
    const r = await runTool(registry.get(name), args, key);
    assert.ok(r.ok, r.error);
    return r.result;
  }
  const d = await call("encodeArt", {
    stage: "scene3d", sceneMode: "sprint", intent: "homebrew", platform: "nes", outputDir: join(root,"game"),
  });
  assert.deepEqual([d.views, d.elevations, d.waterPhases], [72, 3, 12]);
  const cart = await readFile(d.loadMedia.path);
  assert.ok((await readFile(d.inspector, "utf8")).includes(cart.toString("base64")));
  const path = join(root, "rebaked");
  await promisify(execFile)(process.execPath, [join(d.build.path, d.generator), path]);
  const rebuilt = await call("build", { ...d.build, path });
  assert.ok(rebuilt.ok, rebuilt.log);
  assert.ok(cart.equals(await readFile(rebuilt.outputPath)));
  await call("loadMedia", d.loadMedia);
  const step = (frames, pad = {}) => ({ frames, input: { ports: [pad] } });
  async function check(height, ...steps) {
    await call("input", { op: "sequence", steps });
    const { hex } = await call("memory", { op: "read", region: "system_ram", offset: 0xc0, length: 1 });
    assert.equal(Math.floor(parseInt(hex, 16) / 72), height);
  }
  await check(1, step(150), step(14, { select: true }));
  await check(0, step(6), step(5, { select: true }), step(8));
  await check(0, step(95, { a: true }));
  const approach = await call("memory", { op: "read", region: "system_ram", offset: 0xaa, length: 3 });
  const [distance, flight, gate] = Buffer.from(approach.hex, "hex");
  assert.ok(distance >= 220 && distance < 240 && !flight && !gate);
  await check(2, step(24, { a: true }));
  await check(0, step(33, { a: true }));
});

test("Sprint covers every Ridge target with a local generator and discoverable controls", async () => {
  const { templates } = await import("../src/scene/sprint/templates.js");
  const { raceInfo } = await import("../src/scene/sprint/export.js");
  const { ridgeTargets } = await import("../src/scene/ridge/targets.js");
  const { searchTasks } = await import("../src/mcp/discovery.js");
  assert.deepEqual(Object.keys(templates).sort(), Object.keys(ridgeTargets).sort());
  for (const [id, files] of Object.entries(templates)) {
    assert.ok(files.includes(id + ".js"));
    const game = raceInfo(id);
    assert.ok(game.controls && game.goal);
    assert.equal(game.course, ["gba", "mac", "maccolor", "amiga"].includes(id) ? "Crater Atoll" : "Breakwater Bay");
    for (const f of files) {
      const src = await readFile(new URL("../src/scene/sprint/" + f, import.meta.url), "utf8");
      if (f.endsWith(".js")) for (const match of src.matchAll(/from ["']\.\/([^"']+)["']/g))
        assert.ok(files.includes(match[1]), id + " missing " + match[1]);
    }
  }
  assert.match(JSON.stringify(searchTasks("reef rush jetski", "genesis")), /"sceneMode":"sprint"/);
  await assert.rejects(compileScene({platform:"msx", ridgeVariant:"maccolor", sceneMode:"sprint", outputDir:tmpdir()}), /Sprint/);
});

test("Sprint GameTank preserves the flash banks when rebuilding an offline project", {timeout: 120000}, async t => {
  const root = await mkdtemp(join(tmpdir(), "sprint-flash-"));
  t.after(() => rm(root, {recursive:true, force:true}));
  const d = await compileScene({platform:"gametank", sceneMode:"sprint", outputDir:join(root, "game")});
  const path = join(root, "rebaked");
  await promisify(execFile)(process.execPath, [join(d.build.path, d.generator), path]);
  const {compileProject} = await import("../src/mcp/tools/toolchain.js");
  const {result} = await compileProject({...d.build, path});
  assert.ok(result.ok, result.log);
  assert.equal(result.binary.length, 2 * 1024 * 1024);
  assert.ok((await readFile(d.loadMedia.path)).equals(result.binary));
});

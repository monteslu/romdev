import { PNG } from "pngjs";
import { frameRichness } from "./frame-richness.js";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";
import { loadGlb } from "../src/scene/glb.js";
import { bake } from "../src/scene/bake.js";
import { island } from "../src/scene/island.js";

function square(index = 3) {
  const data = Buffer.alloc(60);
  [-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1].forEach((n, i) => data.writeFloatLE(n, 4 * i));
  [0, 1, 2, 2, index, 0].forEach((n, i) => data.writeUInt16LE(n, 48 + 2 * i));
  let json = JSON.stringify({
    asset: { version: "2.0" },
    scenes: [{ nodes: [0] }],
    nodes: [
      { translation: [4, 5, 6], children: [1] },
      { mesh: 0, scale: [2, 1, 2] },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } }],
    buffers: [{ byteLength: 60 }],
    bufferViews: [
      { buffer: 0, byteLength: 48 },
      { buffer: 0, byteOffset: 48, byteLength: 12 },
    ],
    accessors: [
      { bufferView: 0, count: 4, type: "VEC3", componentType: 5126 },
      { bufferView: 1, count: 6, type: "SCALAR", componentType: 5123 },
    ],
  });
  json = json.padEnd(Math.ceil(json.length / 4) * 4);
  const file = Buffer.alloc(28 + json.length + 60);
  [0x46546c67, 2, file.length, json.length, 0x4e4f534a].forEach((v, i) => file.writeUInt32LE(v, 4 * i));
  file.write(json, 20);
  file.writeUInt32LE(60, 20 + json.length);
  file.write("BIN", 24 + json.length);
  data.copy(file, 28 + json.length);
  return file;
}

test("scene3d transforms indexed GLB geometry and rejects invalid indices", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "rd-glb-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "test.glb");
  await writeFile(path, square());
  const mesh = await loadGlb(path);
  assert.deepEqual(mesh[0][0], [2, 5, 4]);
  assert.deepEqual(mesh[0][3], [1, 0, 0, 1]);
  assert.equal(bake(mesh, 8).frames.length, 8);
  await writeFile(path, square(4));
  await assert.rejects(loadGlb(path), /bad vertex index/);
});

// Return a route of legal cardinal moves from the compiled collision field.
function route(walk, start, goal) {
  const paths = new Map([[start, []]]);
  for (const [k, path] of paths) {
    if (k === goal) return path;
    for (const [delta, button] of [
      [1, "right"],
      [-1, "left"],
      [32, "down"],
      [-32, "up"],
    ]) {
      const j = k + delta;
      if (!paths.has(j) && Math.abs(walk[k] - walk[j]) <= 12 && Math.abs((k % 32) - (j % 32)) <= 1)
        paths.set(j, [...path, button]);
    }
  }
  throw Error("unreachable light");
}

test(
  "scene3d rebuilds, moves, rotates and collects all three lights in FCEUmm",
  { timeout: 30000 },
  async (t) => {
    const key = "scene-test",
      reg = buildToolRegistry(key);
    const dir = await mkdtemp(join(tmpdir(), "rd-scene-"));
    t.after(async () => {
      clearHost(key);
      await rm(dir, { recursive: true, force: true });
    });
    async function call(name, args) {
      const r = await runTool(reg.get(name), args, key);
      assert.equal(r.ok, true, r.error);
      return r.result;
    }
    const create = { stage: "scene3d", platform: "nes", intent: "homebrew", outputDir: join(dir, "island") };
    const scene = await call("encodeArt", create);
    const build = await call("build", scene.build);
    assert.equal(build.ok, true, build.log);
    assert.deepEqual(await readFile(build.outputPath), await readFile(scene.loadMedia.path));
    assert.equal(scene.views, 32);
    const { walk, frames } = bake(island(), 32);
    assert.ok(frames.some((f) => f.clip.some((v, i) => v >= f.size[i] + 9)));
    const step = (button, frames) => ({ frames, input: { ports: [button ? { [button]: true } : {}] } });
    async function run(...steps) {
      await call("input", { op: "sequence", steps });
      const ram = await call("memory", { op: "read", region: "system_ram", offset: 0, length: 16 });
      return Buffer.from(ram.hex, "hex");
    }
    await call("loadMedia", scene.loadMedia);
    async function screenshot() {
      const path = join(dir, "check.png");
      await call("frame", { op: "screenshot", path });
      const { width, height, data } = PNG.sync.read(await readFile(path));
      const check = frameRichness({ width, height, rgba: data }, { minColours: 8, maxDominant: 0.85 });
      assert.ok(check.ok, check.why);
      return data;
    }
    const start = await run(step(null, 60));
    assert.equal(start.readUInt16LE(2), scene.spots[0]);
    const initial = await screenshot();
    const turn = await run(step("a", 3), step(null, 6));
    assert.ok([1, 31].includes(turn[4]));
    assert.equal(turn.readUInt16LE(2), scene.spots[0]);
    assert.ok(!initial.equals(await screenshot()));
    const reverse = await run(step("b", 3), step(null, 6));
    assert.equal(reverse[4], 0);
    assert.ok(initial.equals(await screenshot()));
    const reset = await run(step("start", 3), step(null, 5));
    assert.equal(reset[4], 0);
    for (let i = 1; i < 4; i++) {
      const steps = route(walk, scene.spots[i - 1], scene.spots[i]).map((button) => step(button, 6));
      const ram = await run(...steps);
      assert.equal(ram.readUInt16LE(2), scene.spots[i]);
      assert.equal(ram[8] & (1 << (i - 1)), 1 << (i - 1));
    }
    const path = join(dir, "square.glb");
    await writeFile(path, square());
    const custom = await call("encodeArt", { ...create, path, outputDir: join(dir, "square"), views: 8 });
    assert.equal(custom.triangles, 2);
    assert.equal((await readFile(custom.loadMedia.path))[4], 8);
  },
);

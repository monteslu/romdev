import { PNG } from "pngjs";
import { frameRichness } from "./frame-richness.js";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";
import { compileScene } from "../src/scene/index.js";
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
  const spin = await compileScene({
    platform: "nes", sceneMode: "turntable", path, outputDir: join(dir, "turntable"), views: 8,
  });
  assert.equal(spin.triangles, mesh.length);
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

for (const platform of ["nes", "gbc", "snes", "c64", "atari7800"])
  test(
    platform + " scene3d rebuilds, moves, rotates and collects all three lights",
    { timeout: 30000 },
    async (t) => {
      const key = "scene-test-" + platform,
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
      const atari = platform === "atari7800",
        nes = platform === "nes",
        c64 = platform === "c64";
      const position = nes ? 2 : 0,
        angle = nes ? 4 : 2,
        found = nes ? 8 : 3;
      const create = { stage: "scene3d", platform, intent: "homebrew", outputDir: join(dir, "island") };
      const scene = await call("encodeArt", create);
      const build = await call("build", scene.build);
      assert.equal(build.ok, true, build.log);
      assert.deepEqual(await readFile(build.outputPath), await readFile(scene.loadMedia.path));
      assert.equal(scene.views, atari ? 8 : 32);
      if (c64) assert.ok(build.outputPath.endsWith(".crt"));
      const preview = await call("build", { ...scene.build, output: "run", frames: c64 ? 200 : 60 });
      assert.equal(preview.ok, true, preview.log);
      const { walk, frames } = bake(island(), 32);
      assert.ok(frames.some((f) => f.clip.some((v, i) => v >= f.size[i] + 9)));
      function step(button, frames) {
        if (atari && button === "start") return { frames, input: { ports: [{ a: true, b: true }] } };
        const chord = c64 ? { a: "right", b: "left", start: "down" }[button] : null;
        return {
          frames,
          input: { ports: [chord ? { b: true, [chord]: true } : button ? { [button]: true } : {}] },
        };
      }
      async function run(...steps) {
        await call("input", { op: "sequence", steps });
        const ram = await call("memory", {
          op: "read",
          region: "system_ram",
          offset: atari ? 80 : nes ? 0 : 16,
          length: 16,
        });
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
      const start = await run(step(null, c64 ? 200 : 60));
      assert.equal(start.readUInt16LE(position), scene.spots[0]);
      const initial = await screenshot();
      // Sample the whole first turn. Double-buffered targets should show
      // exactly two complete compositions, with no intervening blank or stale OBJ.
      const turnFrames = new Set([initial.toString("base64")]);
      let turn;
      for (let frame = 0; frame < 16; frame++) {
        turn = await run(step(frame < 3 ? "a" : null, 1));
        if (!nes) turnFrames.add((await screenshot()).toString("base64"));
      }
      if (!nes) assert.equal(turnFrames.size, 2);
      assert.ok([1, scene.views - 1].includes(turn[angle]));
      assert.equal(turn.readUInt16LE(position), scene.spots[0]);
      assert.ok(!initial.equals(await screenshot()));
      const reverse = await run(step("b", 3), step(null, 14));
      assert.equal(reverse[angle], 0);
      assert.ok(initial.equals(await screenshot()));
      if (atari) {
        const views = new Set();
        for (let i = 1; i <= 8; i++) {
          const rotated = await run(step("a", 2), step(null, 9));
          assert.equal(rotated[angle], i % 8);
          views.add((await screenshot()).toString("base64"));
          const dl = await call("memory", {
            op: "read",
            region: "system_ram",
            offset: 0x1800,
            length: 26 * 64,
          });
          const bytes = Buffer.from(dl.hex, "hex");
          for (let zone = 0; zone < 26; zone++) {
            let objects = 0;
            for (let p = zone * 64 + 1; bytes[p] & 0x5f; p += 4) {
              assert.ok(++objects <= 9, "unterminated or overfull MARIA display list");
              assert.equal(bytes[p] & 31, objects <= 5 ? 24 : 28);
            }
            assert.ok(objects >= 5);
          }
        }
        assert.equal(views.size, 8);
        assert.ok(initial.equals(await screenshot()));
      }
      const walking = new Set();
      for (let i = 0; i < 6; i++) {
        await run(step("right", 1));
        walking.add((await screenshot()).toString("base64"));
      }
      assert.ok(walking.size >= 3, "expected intermediate on-screen positions");
      const reset = await run(step("start", 3), step(null, 14));
      assert.equal(reset[angle], 0);
      for (let i = 1; i < 4; i++) {
        const steps = route(walk, scene.spots[i - 1], scene.spots[i]).map((button) => step(button, 6));
        const ram = await run(...steps);
        assert.equal(ram.readUInt16LE(position), scene.spots[i]);
        assert.equal(ram[found] & (1 << (i - 1)), 1 << (i - 1));
      }
      const path = join(dir, "square.glb");
      await writeFile(path, square());
      const custom = await call("encodeArt", { ...create, path, outputDir: join(dir, "square"), views: 8 });
      assert.equal(custom.triangles, 2);
      const cart = await readFile(custom.loadMedia.path);
      if (nes) assert.equal(cart[4], 8);
      if (c64) assert.equal(cart.readUInt16BE(22), 32);
      if (platform === "gbc") assert.equal(cart[0x147], 0x19);
      if (platform === "snes") assert.equal(cart[0x7fd6], 0x15);
    },
  );

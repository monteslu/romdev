import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";
import { compileScene } from "../src/scene/index.js";
test("turntable rejects unsupported combinations", async () => {
  const a = { sceneMode: "turntable", outputDir: join(tmpdir(), "invalid-tea") };
  await assert.rejects(compileScene({ ...a, platform: "gb" }), /turntable supports/);
  await assert.rejects(compileScene({ ...a, platform: "c64", path: "model.glb" }), /require NES/);
  await assert.rejects(compileScene({ ...a, platform: "nes", views: 19 }), /192 views/);
});
for (const platform of ["nes", "pce", "genesis", "gbc", "atari7800", "snes", "c64"]) {
  test("turntable " + platform + " builds, rebuilds and spins", { timeout: 120000 }, async (t) => {
    const key = "turntable-test-" + platform,
      reg = buildToolRegistry(key);
    const root = await mkdtemp(join(tmpdir(), "rd-teapot-"));
    t.after(async () => {
      clearHost(key);
      await rm(root, { recursive: true, force: true });
    });
    async function call(name, args) {
      const r = await runTool(reg.get(name), args, key);
      assert.equal(r.ok, true, r.error);
      return r.result;
    }
    const dir = join(root, "project");
    const demo = await call("encodeArt", {
      intent: "homebrew",
      stage: "scene3d",
      sceneMode: "turntable",
      platform,
      outputDir: dir,
      ...(platform === "nes" ? { views: 16 } : {}),
    });
    assert.ok(demo.views > 1 && demo.tilts >= 1 && demo.controls);
    const built = await call("build", demo.build);
    assert.equal(built.ok, true, built.log);
    const expected = await readFile(demo.loadMedia.path);
    const actual = await readFile(built.outputPath);
    assert.ok(expected.equals(actual), "rebuild differs from original");
    await call("loadMedia", demo.loadMedia);
    const shot = async (frames) => {
      await call("input", { op: "sequence", steps: [{ frames, input: { ports: [{}] } }] });
      const path = join(root, "frame.png");
      await call("frame", { op: "screenshot", path });
      return readFile(path);
    };
    const one = await shot(platform === "c64" ? 300 : 100);
    assert.ok(one.length > 500, "empty capture");
    assert.ok(!one.equals(await shot(11)), "stalled view");
  });
}

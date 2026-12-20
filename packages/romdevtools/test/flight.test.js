import { execFile } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";
import { flightCourse } from "../src/scene/flight/course.mjs";
import flights from "./fixtures/flight.json" with { type: "json" };
test("Custom flight camera wraps and validates", () => {
  const { course } = flightCourse(168, { cameraPath: [-30, 12, 40, -25] });
  assert.equal(course(-42), -25);
  assert.equal(course(168), -30);
  assert.throws(() => flightCourse(168, { cameraPath: [0, 1, 2, 90] }), /cameraPath/);
});
for (const [platform, route] of Object.entries(flights))
  test("Sky Estuary complete flight on " + platform, { timeout: 120000 }, async (t) => {
    const key = "sky-test-" + platform,
      tools = buildToolRegistry(key);
    const root = await mkdtemp(join(tmpdir(), "rd-flight-"));
    t.after(async () => {
      await clearHost(key);
      await rm(root, { recursive: true, force: true });
    });
    const call = async (name, args) => {
      const reply = await runTool(tools.get(name), args, key);
      assert.ok(reply.ok, reply.error);
      return reply.result;
    };
    const generate = (dir, args) =>
      call("encodeArt", {
        stage: "scene3d",
        sceneMode: "flight",
        platform,
        outputDir: join(root, dir),
        intent: "homebrew",
        ...args,
      });
    const project = await generate("first");
    const before = await readFile(project.loadMedia.path);
    if (platform === "atari2600") assert.equal(before.length, 128 * 1024);
    const rebuilt = await call("build", project.build);
    assert.ok(before.equals(await readFile(rebuilt.outputPath)));
    await call("loadMedia", project.loadMedia);
    const steps = route.map(([frames, ...keys]) => ({
      frames,
      input: { ports: [Object.fromEntries(keys.map((k) => [k, true]))] },
    }));
    await call("input", { op: "sequence", steps });
    const { hex } = await call("memory", {
      op: "read",
      region: "system_ram",
      offset: 0,
      length: 8,
      inline: true,
    });
    const ram = Buffer.from(hex, "hex");
    assert.equal(ram[platform === "nes" ? 0 : 2], 3);
    assert.equal(ram[5], 3);
    assert.equal(ram[7], 3);
    const custom = await generate("other", {
      terrain: { seed: 17, channel: 0.97, relief: 1.2 },
      cameraPath: [-30, 22, -15, 30],
    });
    assert.ok(!before.equals(await readFile(custom.loadMedia.path)));
    const path = join(root, "rebaked");
    await promisify(execFile)(process.execPath, [join(custom.build.path, custom.generator), path]);
    const rebaked = await call("build", { ...custom.build, path });
    assert.ok((await readFile(custom.loadMedia.path)).equals(await readFile(rebaked.outputPath)));
  });

// Slower cross-platform release gate. Includes on-demand plugin installs.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";
import { route } from "../src/scene/ridge/world.js";
import { ridgeTargets } from "../src/scene/ridge/targets.js";
import { searchTasks } from "../src/mcp/discovery.js";

const offsets = {
  gametank: 33,
  lynx: 129,
  gb: 19,
  atari5200: 67,
  mac: 0x20009,
  maccolor: 0x20009,
  msx: 0xc001,
  msx2: 1,
  sms: 257,
  gg: 257,
  gba: 0x3f001,
  amiga: 0x30003,
};
test("BX3D discovery reaches all Ridge platforms", () => {
  for (const platform of Object.keys(ridgeTargets).filter((k) => !["maccolor", "msx2"].includes(k)))
    assert.match(JSON.stringify(searchTasks("benj bx3d ridge", platform)), /"sceneMode":"ridge"/, platform);
});
for (const [id, offset] of Object.entries(offsets)) {
  test(
    "Ridge seven crystals on " + id,
    { skip: !process.env.ROMDEV_RIDGE_ALL, timeout: 240000 },
    async (t) => {
      const platform = { maccolor: "mac", msx2: "msx" }[id] ?? id;
      const key = "ridge-check-" + id,
        tools = buildToolRegistry(key);
      const root = await mkdtemp(join(tmpdir(), "rd-ridge-"));
      t.after(async () => {
        await clearHost(key);
        await rm(root, { recursive: true, force: true });
      });
      const call = async (name, args) => {
        const reply = await runTool(tools.get(name), args, key);
        assert.ok(reply.ok, reply.error);
        return reply.result;
      };
      const project = await call("encodeArt", {
        stage: "scene3d",
        sceneMode: "ridge",
        platform,
        ...(id !== platform ? { ridgeVariant: id } : {}),
        outputDir: join(root, "course"),
        intent: "homebrew",
      });
      const before = await readFile(project.loadMedia.path);
      const rebuilt = await call("build", project.build);
      assert.ok(rebuilt.ok, rebuilt.logTail);
      assert.ok(before.equals(await readFile(rebuilt.outputPath)));
      await call("loadMedia", project.loadMedia);
      const step = (frames, pad = {}) => ({ frames, input: { ports: [pad] } });
      const boot = { gametank: 200, amiga: 1600, msx: 300 }[platform] ?? 150;
      await call("input", {
        op: "sequence",
        steps: [
          step(boot),
          ...route().flatMap((dir) =>
            platform === "amiga"
              ? [step(5, { [dir]: true }), step(15)]
              : [step(project.stepFrames, { [dir]: true })],
          ),
          step(platform === "mac" ? 48 : 24),
        ],
      });
      const { hex } = await call("memory", {
        op: "read",
        region: "system_ram",
        offset,
        length: 1,
        inline: true,
      });
      assert.equal(parseInt(hex, 16), 127);
    },
  );
}

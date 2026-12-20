import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";
import { route } from "../src/scene/ridge/world.js";
import { compileScene } from "../src/scene/index.js";
import { searchTasks } from "../src/mcp/discovery.js";
test("Ridge offers a discoverable preset and rejects unused arguments", async () => {
  const args = { sceneMode: "ridge", outputDir: join(tmpdir(), "invalid-ridge"), platform: "nes" };
  await assert.rejects(compileScene({ ...args, views: 8 }), /Omit path and views/);
  await assert.rejects(compileScene({ ...args, path: "unknown.glb" }), /Omit path and views/);
  await assert.rejects(compileScene({ ...args, platform: "n64" }), /Ridge supports/);
  assert.match(JSON.stringify(searchTasks("ridge fox", "genesis")), /"sceneMode":"ridge"/);
});
for (const platform of ["atari2600", "nes", "atari7800", "snes", "gbc", "pce", "c64", "genesis"]) {
  test("Ridge " + platform + " exports, rebuilds and rotates", { timeout: 120000 }, async (t) => {
    const key = "ridge-test-" + platform,
      reg = buildToolRegistry(key);
    const root = await mkdtemp(join(tmpdir(), "rd-ridge-"));
    t.after(async () => {
      await clearHost(key);
      await rm(root, { recursive: true, force: true });
    });
    async function call(name, args) {
      const r = await runTool(reg.get(name), args, key);
      assert.equal(r.ok, true, r.error);
      return r.result;
    }
    const d = await call("encodeArt", {
      stage: "scene3d",
      sceneMode: "ridge",
      intent: "homebrew",
      platform,
      outputDir: join(root, "project"),
    });
    assert.ok(d.views >= 16 && d.controls && d.stepFrames && d.framesPerView);
    assert.equal(d.generator, ".ridge/bake.js");
    assert.match(await readFile(join(d.build.path, d.generator), "utf8"), /makeProject/);
    if (platform === "nes") {
      assert.equal(d.aerialViews, 3);
      assert.equal(d.inspector, join(d.build.path, "inspector.html"));
    }
    if (["nes", "snes", "genesis"].includes(platform)) {
      // Re-bake offline using only the exported generator and its local imports.
      const out = join(root, "rebaked");
      await promisify(execFile)(process.execPath, [join(d.build.path, d.generator), out]);
      const asset = platform === "nes" ? "maps.bin" : platform === "snes" ? "main.asm" : "world.bin";
      assert.ok((await readFile(join(out, asset))).equals(await readFile(join(d.build.path, asset))));
    }
    const expected = await readFile(d.loadMedia.path);
    if (platform === "atari2600") assert.equal(expected.length, 128 * 1024);
    const rebuilt = await call("build", d.build);
    assert.ok(rebuilt.ok, rebuilt.log);
    assert.ok(expected.equals(await readFile(rebuilt.outputPath)), "rebuild differs");
    await call("loadMedia", d.loadMedia);
    async function shot(frames, pad = {}) {
      await call("input", { op: "sequence", steps: [{ frames, input: { ports: [pad] } }] });
      const path = join(root, "frame.png");
      await call("frame", { op: "screenshot", path });
      return readFile(path);
    }
    const start = await shot(platform === "c64" ? 250 : 150);
    assert.ok(start.length > 500);
    const moved = await shot(2 * d.stepFrames, { down: true });
    assert.ok(!start.equals(moved));
    const spin = await shot(
      5 * d.framesPerView,
      platform === "atari2600"
        ? { right: true, b: true }
        : platform === "c64"
          ? { down: true, b: true }
          : platform === "genesis"
            ? { a: true }
            : { b: true },
    );
    assert.ok(!moved.equals(spin));

    // Exercise the entire adventure with physical controller inputs at the exported pace.
    await call("loadMedia", d.loadMedia);
    const steps = [
      { frames: platform === "c64" ? 250 : 150, input: { ports: [{}] } },
      ...route().map((dir) => ({ frames: d.stepFrames, input: { ports: [{ [dir]: true }] } })),
      { frames: 24, input: { ports: [{}] } },
    ];
    await call("input", { op: "sequence", steps });
    if (platform === "genesis") {
      // The final seven SAT entries are the HUD. Each collected gem uses pattern 1167.
      const { hex } = await call("memory", { op: "read", region: "video_ram", offset: 0xf800, length: 640 });
      const vram = Buffer.from(hex, "hex");
      const patterns = [];
      for (let i = 0; i < vram.length; i += 8) {
        patterns.push(vram.readUInt16LE(i + 4) & 2047);
        if (!(vram.readUInt16LE(i + 2) & 127)) break;
      }
      assert.deepEqual(patterns.slice(-7), Array(7).fill(1167), hex.slice(0, 300));
    } else {
      const offset = { nes: 4, snes: 12, gbc: 19, atari7800: 150, atari2600: 6, c64: 67, pce: 67 }[platform];
      const { hex } = await call("memory", { op: "read", region: "system_ram", offset, length: 1 });
      assert.equal(parseInt(hex, 16), 127, "all seven collectibles");
    }
  });
}

test("Ridge custom elevation survives an offline rebake", {timeout:60000}, async t=>{
 const root=await mkdtemp(join(tmpdir(),"rd-height-"));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const terrain={heightMap:[[1,2,3],[3,1,2],[2,2,1]],relief:1,channel:1};
 const args={platform:"atari2600",sceneMode:"ridge",terrain,outputDir:join(root,"game")};
 await assert.rejects(compileScene({...args,terrain:{heightMap:[[1,2],[3,4,5]]}}),/rectangular/);
 const game=await compileScene(args);
 const rebake=join(root,"rebake");
 await promisify(execFile)(process.execPath,[join(game.build.path,game.generator),rebake]);
 assert.ok((await readFile(join(rebake,"main.asm"))).equals(await readFile(join(game.build.path,"main.asm"))));
});

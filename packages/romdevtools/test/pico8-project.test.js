import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createProjectImpl } from "../src/mcp/tools/project.js";
import { buildProjectCore } from "../src/mcp/tools/toolchain.js";
import { buildForPlatform } from "../src/toolchains/index.js";
import { resolveCore } from "../src/cores/registry.js";
import { LibretroHost } from "romdev-core-host/LibretroHost.js";

for (const template of ["shmup","racing","sports","puzzle","platformer"]) {
  test("PICO-8 fork and package " + template, async t => {
    const dir = await mkdtemp(path.join(tmpdir(), "cart-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const platform = "pico8";
    await createProjectImpl({platform, template, path:dir, name:"Pilot"});
    const text = name => readFile(path.join(dir,name),"utf8");
    assert.match(await text(".gitignore"), /^!main\.p8$/m);
    assert.match(await text("MENTAL_MODEL.md"), /FAKE-08/);
    const cart = await text("main.p8");
    await writeFile(path.join(dir,"old.p8"), "ignore this");
    const outputPath = path.join(dir,"Pilot.p8");
    await buildProjectCore({platform, path:dir, outputPath});
    assert.equal(await text("Pilot.p8"), cart);
    const built = await buildForPlatform({platform, sources:{"main.p8":cart}});
    assert.equal(built.listing, cart);
    assert.equal(cart.split("__lua__").length,2);
  });
}
test("PICO-8 still wraps bare Lua", async () => {
  const built = await buildForPlatform({platform:"pico8", source:"print(42)"});
  assert.match(built.listing, /__lua__\nprint\(42\)/);
});

test("FAKE-08 can collect all five coins and reach the flag using only pad input", async t => {
  const core = resolveCore("pico8");
  if (!core) return t.skip("FAKE-08 package unavailable");
  const host = new LibretroHost();
  t.after(() => host.dispose());
  await host.loadCore(core.jsPath, core.wasmPath, {platform:"pico8"});
  const cart = await readFile(new URL("../examples/pico8/templates/platformer.p8", import.meta.url), "utf8");
  // Observe the cartridge state without touching its physics or controls.
  const source = cart.replace("function _draw()", `function _draw()
 poke(0x4300,collected,state=="win" and 1 or 0)`);
  const built = await buildForPlatform({platform:"pico8",source});
  await host.loadMedia({platform:"pico8", bytes:built.binary, virtualName:"/hop.p8"});
  function hold(frames, pad={}) {
    host.setInput({ports:[pad]});
    host.stepFrames(frames);
  }
  hold(76);
  hold(10,{b:true});
  hold(24);
  for (const [frames, direction] of [[36,"right"],[48,"right"],[44,"right"],[40,"left"],[38,"left"]]) {
    hold(frames,{[direction]:true,b:true});
    hold(24,{b:true});
    hold(6);
  }
  hold(16,{left:true});
  assert.deepEqual([...host.readMemory("system_ram",0x4300,2)], [5,1]);
});

test("PICO-8 rejects a path in literal source before it reaches the emulator", async () => {
  for (const source of ["/tmp/Space Courier/main.p8", "./main.lua", "C:\\demo\\game.p8"]) {
    const built = await buildForPlatform({ platform: "pico8", source });
    assert.equal(built.ok, false);
    assert.match(built.log, /sourcePath/);
  }
  const valid = await buildForPlatform({ platform: "pico8", source: 'print("/tmp/main.p8")' });
  assert.equal(valid.ok, true);
});

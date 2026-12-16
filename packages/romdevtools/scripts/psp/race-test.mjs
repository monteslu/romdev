import assert from "node:assert/strict";
import path from "node:path";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { LibretroHost } from "romdev-core-host/LibretroHost.js";

const out = process.argv[2] && path.resolve(process.argv[2]);
if (out) await mkdir(out, { recursive:true });
const host = new LibretroHost();
const cache = await mkdtemp(path.join(tmpdir(), "romdev-psp-racing-"));
process.env.ROMDEV_PLUGIN_DIR = cache;
process.env.ROMDEV_PLUGIN_OFFLINE = "1";
process.env.ROM_DEV_WASM_POOL_SIZE = "1";
try {
  const { ensureCore } = await import("../../src/cores/registry.js");
  const { pluginBuilder } = await import("../../src/plugins/install.js");
  const { build, readProject } = await pluginBuilder("psp");
  const core = await ensureCore("psp");
  const source = await readFile(path.join(path.dirname(core.systemDir), "examples/psp/ridge.c"), "utf8");
  await writeFile(path.join(cache, "main.c"), source);
  const result = await build(await readProject(cache));
  assert.ok(result.ok,result.log);
  if (out) await writeFile(path.join(out, "ridge.elf"), result.binary);
  await host.loadCore(core.jsPath, core.wasmPath, core);
  await host.loadMedia({ platform:"psp", bytes:result.binary, virtualName:"ridge.elf", systemDir:core.systemDir, coreOptions:core.coreOptions });
  const start = performance.now();
  const captures = { 12:"grid", 50:"accelerate", 70:"race", 150:"passes", 830:"finish", 1650:"timeout" };
  const mint = [72,255,215], navy = [18,24,56], gold = [255,205,62];
  for (let frame = 1; frame <= 1670; frame++) {
    // Steer through traffic with a boost. Let the second run time out, then retry.
    host.setInput({ ports:[{
      b: (frame > 16 && frame < 835) || (frame >= 846 && frame < 850) || frame >= 1656,
      left: frame >= 30 && frame < 43,
      a: frame >= 32 && frame < 308,
    }] });
    host.stepFrames(1);
    if (!captures[frame] && ![860,1670].includes(frame)) continue;
    const { rgba, width, height } = host.screenshotRgba();
    assert.deepEqual([width,height], [480,272]);
    const pixel = (x,y) => Array.from(rgba.slice(4*(width*y+x),4*(width*y+x)+3));
    if (out && captures[frame]) {
      await writeFile(path.join(out, captures[frame]+".png"), Buffer.from(host.screenshot().pngBase64,"base64"));
    }
    if (frame === 12) {
      assert.deepEqual(pixel(125,60), navy);
      assert.deepEqual(pixel(240,219), [95,192,227]); // License plate.
      assert.deepEqual(pixel(298,22), mint);
      // These stripes only exist in the 64x64 texture.
      assert.deepEqual(pixel(111,215), [249,34,59]);
      assert.deepEqual(pixel(127,215), [255,255,255]);
    }
    if (frame === 50) assert.deepEqual(pixel(218,22), gold); // Boost active.
    if (frame === 70) {
      assert.deepEqual(pixel(201,219), [95,192,227]); // Steered left.
      assert.deepEqual(pixel(298,22), mint); // Clean pass refilled NOS.
      assert.deepEqual(pixel(192,46), gold); // BOOST RECHARGED.
      assert.deepEqual(pixel(23,257), mint);
    }
    if (frame === 150) {
      // Without an overtake the initial 180-frame tank is down to 62.
      assert.deepEqual(pixel(256,22), gold, "clean passes restore boost");
    }
    if (frame === 830) {
      assert.deepEqual(pixel(151,63), mint); // FINISH.
      assert.deepEqual(pixel(463,257), mint);
    }
    if (frame === 1650) {
      assert.deepEqual(pixel(177,63), [249,34,59]); // TIME OUT.
      assert.deepEqual(pixel(463,257), navy);
      assert.deepEqual(pixel(161,94), gold);
    }
    if (frame === 860 || frame === 1670) {
      assert.notDeepEqual(pixel(125,60), navy);
      assert.deepEqual(pixel(298,22), mint);
      assert.deepEqual(pixel(463,257), navy);
    }
  }
  const audible = host.state.audioRing.some(chunk => chunk.some(x => x !== 0));
  assert.ok(audible);
  console.log(JSON.stringify({ frames:1670, totalMs:performance.now()-start, audible, finish:true, timeout:true, retry:true }));
} finally {
  host.dispose();
  await rm(cache,{recursive:true,force:true});
}

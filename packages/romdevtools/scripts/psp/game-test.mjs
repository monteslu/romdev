import assert from "node:assert/strict";
import path from "node:path";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { LibretroHost } from "romdev-core-host/LibretroHost.js";

const out = process.argv[2] && path.resolve(process.argv[2]);
if (out) await mkdir(out, { recursive:true });
const host = new LibretroHost();
const cache = await mkdtemp(path.join(tmpdir(), "romdev-psp-game-"));
process.env.ROMDEV_PLUGIN_DIR = cache;
process.env.ROMDEV_PLUGIN_OFFLINE = "1";
process.env.ROM_DEV_WASM_POOL_SIZE = "1";
try {
  const { ensureCore } = await import("../../src/cores/registry.js");
  const { pluginBuilder } = await import("../../src/plugins/install.js");
  const { build, readProject } = await pluginBuilder("psp");
  const core = await ensureCore("psp");
  const source = await readFile(path.join(path.dirname(core.systemDir), "examples/psp/sunset.c"), "utf8");
  await writeFile(path.join(cache, "main.c"), source);
  const result = await build(await readProject(cache));
  assert.ok(result.ok,result.log);
  if (out) await writeFile(path.join(out, "sunset.elf"), result.binary);
  await host.loadCore(core.jsPath, core.wasmPath, core);
  await host.loadMedia({ platform:"psp", bytes:result.binary, virtualName:"sunset.elf", systemDir:core.systemDir, coreOptions:core.coreOptions });
  const start = performance.now();
  // Serve three times. Move out of the path of the last rebound, then retry.
  const serves = [40, 160, 300, 440];
  const pink = [255,86,139], ink = [16,13,49], cyan = [122,247,255];
  const frames = { 10:"title", 90:"game", 110:"wide", 425:"lost", 460:"retry" };
  let initialScore;
  for (let frame = 1; frame <= 560; frame++) {
    host.setInput({ ports:[{
      a: frame >= 96 && frame < 117,
      b: serves.some(n => frame === n || frame === n+1),
      left: frame >= 20 && frame < 32,
      right: (frame >= 330 && frame < 390) || (frame >= 477 && frame < 507),
    }] });
    host.stepFrames(1);
    if (!frames[frame] && ![36, 148, 280, 560].includes(frame)) continue;
    const { rgba, width, height } = host.screenshotRgba();
    assert.deepEqual([width,height], [480,272]);
    const pixel = (x,y) => Array.from(rgba.slice(4*(width*y+x), 4*(width*y+x)+3));
    const score = Array.from({length:14}, (_,i) => rgba.slice(4*(width*(5+i)+46), 4*(width*(5+i)+106)));
    if (frame === 10) {
      initialScore = score;
      assert.deepEqual(pixel(240,244), cyan);
      assert.deepEqual(pixel(251,95), cyan);
    }
    if (frame === 36) assert.deepEqual(pixel(168,244), cyan);
    if (frame === 90) {
      assert.notDeepEqual(score, initialScore, "first brick should score");
      assert.notDeepEqual(pixel(251,95), cyan, "brick should disappear");
    }
    if (frame === 110) {
      assert.deepEqual(pixel(124,244), [255,217,108], "Circle extends the left wing");
      assert.deepEqual(pixel(230,261), cyan, "energy is being spent");
      assert.notDeepEqual(pixel(320,261), cyan, "charge bar drains");
    }
    const count = [430,443,456].filter(x => pixel(x,260)[0] === pink[0]).length;
    const expected = frame < 148 ? 3 : frame < 280 ? 2 : frame < 425 ? 1 : frame < 440 ? 0 : 3;
    assert.equal(count, expected, "lives at frame " + frame);
    if (frame === 560) {
      // After the retry, a timed move to the right catches the first return.
      assert.deepEqual(pixel(420,244), cyan);
      assert.notDeepEqual(pixel(149,197), cyan);
    }
    if (frame === 425) assert.deepEqual(pixel(149,198), ink);
    if (frame === 460) {
      assert.deepEqual(score, initialScore);
      assert.deepEqual(pixel(251,95), cyan);
    }
    if (frames[frame] && out) {
      await writeFile(path.join(out, frames[frame] + ".png"),Buffer.from(host.screenshot().pngBase64, "base64"));
    }
  }
  const audible = host.state.audioRing.some(chunk => chunk.some(x => x !== 0));
  assert.ok(audible);
  console.log(JSON.stringify({ frames:560, totalMs:performance.now()-start, audible }));
} finally {
  host.dispose();
  await rm(cache,{recursive:true,force:true});
}

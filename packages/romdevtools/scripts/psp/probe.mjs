// Run once per backend in a fresh process with an external deadline.
// Exercise the same synchronous stepping and readback as the tool server.
import assert from "node:assert/strict";
import path from "node:path";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { LibretroHost } from "romdev-core-host/LibretroHost.js";

const mode = process.argv[2];
assert.ok(["plain", "ir", "invalid"].includes(mode), "Pass plain, ir or invalid");
const host = new LibretroHost();
const cache = await mkdtemp(path.join(tmpdir(), "romdev-psp-test-"));
process.env.ROMDEV_PLUGIN_DIR = cache;
process.env.ROMDEV_PLUGIN_OFFLINE = "1";
process.env.ROM_DEV_WASM_POOL_SIZE = "1";
async function probe() {
  const { ensureCore, resolveCore } = await import("../../src/cores/registry.js");
  const { pluginBuilder } = await import("../../src/plugins/install.js");
  assert.equal(resolveCore("psp"), null);
  const { build } = await pluginBuilder("psp");
  const core = await ensureCore("psp");
  const source = await readFile(path.join(path.dirname(core.systemDir), "examples/psp/display.s"), "utf8");
  // GCC's division guard (teq $t0,$zero,7) must fall through when $t0 is
  // nonzero. Exercise both PPSSPP dispatchers on each guest frame.
  const guarded = source.replace("frame:\n", "frame:\n  li $t0, 1\n  .word 0x010001f4\n");
  assert.notEqual(guarded, source);
  const result = await build({ source: guarded });
  assert.ok(result.ok, result.log);
  await host.loadCore(core.jsPath, core.wasmPath, core);
  const m = host.mod;
  if (mode === "invalid") {
    await assert.rejects(host.loadMedia({ platform:"psp", bytes:new Uint8Array(1024),
      virtualName:"empty.iso", systemDir:core.systemDir }), /REFUSED.*romdev:/s);
    console.log("Invalid media rejected at load");
    return;
  }
  const load = m._romdev_proxied_load_game_start;
  m._romdev_proxied_load_game_start = ptr => {
    assert.equal(m.getValue(ptr + 4, "i32"), 0, "unexpected disc copy in wasm");
    assert.equal(m.getValue(ptr + 8, "i32"), 0);
    assert.equal(m.FS.stat("/rom.elf").size, result.binary.length);
    load(ptr);
  };
  await host.loadMedia({ platform:"psp", bytes:result.binary, virtualName:"display.elf", systemDir:core.systemDir,
    coreOptions:{ ...core.coreOptions, ppsspp_cpu_core: mode === "ir" ? "IR Interpreter" : "Interpreter" } });
  assert.equal(m._romdev_using_ir(), Number(mode === "ir"));
  const start = performance.now();
  let warm, lastTicks = 0;
  let audible = false;
  const colors = [];
  for (let frame = 1; frame <= 90; frame++) {
    host.setInput({ ports:[{ b: frame >= 30 && frame < 60 }] });
    assert.equal(host.stepFrames(1), 1);
    const ticks = m._romdev_get_ticks();
    assert.ok(ticks > lastTicks, "guest clock stalled at frame " + frame);
    lastTicks = ticks;
    if (frame === 60 && process.argv[3]) {
      await writeFile(process.argv[3], Buffer.from(host.screenshot().pngBase64, "base64"));
    }
    if (frame === 10) warm = performance.now();
    if (frame % 20 === 0) {
      const { rgba, width, height } = host.screenshotRgba();
      const pixel = x => Array.from(rgba.slice(4 * (width * 120 + x), 4 * (width * 120 + x) + 3));
      colors.push(pixel(frame + 26));
      console.log(JSON.stringify({ mode, frame, ticks, width, height, background:pixel(250), stripe:colors.at(-1) }));
      assert.equal(width, 480);
      assert.equal(height, 272);
      assert.deepEqual(pixel(250), [16,102,136]);
    }
    audible ||= host.state.audioRing.some(chunk => chunk.some(x => x !== 0));
  }
  // 222 MHz guest, ~59.94 Hz. A debugger stop must not consume a host frame.
  assert.ok(lastTicks > 329e6 && lastTicks < 337e6, "expected 90 vblanks, got " + lastTicks + " ticks");
  const end = performance.now();
  console.log(JSON.stringify({ mode, ticks:lastTicks, audible, totalMs:end-start, warmFps:80000/(end-warm) }));
  assert.deepEqual(colors, [[255,102,68], [48,240,96], [48,240,96], [255,102,68]]);
  assert.ok(audible, "missing PCM");
}
try {
  await probe();
} finally {
  host.dispose();
  await rm(cache, { recursive:true, force:true });
}

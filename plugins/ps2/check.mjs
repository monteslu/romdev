// Exercise a fresh install through the same handlers as the shared viewer.
// No server, GPU, registry traffic or global cache.
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import path from "node:path";
import { checkAudio, playPrism } from "./playthrough.mjs";

const work = path.resolve(process.argv[2]);
const game = process.argv[3] ?? "orbit";
assert.ok(["orbit", "prism"].includes(game), "Use orbit or prism");
const width = game === "orbit" ? 128 : 320;
const center = game === "orbit" ? 64 : 32;
const temp = await mkdtemp(path.join(work, "smoke-"));
process.env.ROMDEV_PLUGIN_CATALOG = path.join(work, "ps2-catalog.json");
process.env.ROMDEV_PLUGIN_DIR = path.join(temp, "plugins");
process.env.ROMDEV_PLUGIN_OFFLINE = "1";
const { buildToolRegistry, runTool } = await import("../../packages/romdevtools/src/http/tool-registry.js");
const { clearHost, getHost } = await import("../../packages/romdevtools/src/mcp/state.js");
const key = "ps2-probe";
const registry = buildToolRegistry(key);
async function call(name, args) {
  const r = await runTool(registry.get(name), args, key);
  assert.ok(r.ok, r.error);
  return r.result;
}
try {
  const platform = "ps2";
  const project = path.join(temp, "project");
  const status = () => call("platform", { op: "list", platform, slim: true });
  assert.equal((await status()).plugin.installed, false);
  await call("examples", { op: "fork", example: game === "orbit" ? "ps2/default" : "ps2/prism", name: game, path: project });
  assert.equal((await status()).plugin.installed, true);
  await call("build", { output: "run", platform, path: project, frames: 4 });
  assert.equal(getHost(key).screenshotRgba().width, width);
  clearHost(key);
  const outputPath = path.join(work, game + ".elf");
  const built = await call("build", { output: "rom", platform, path: project, outputPath });
  assert.ok(built.ok, built.log);
  const elf = await readFile(outputPath);
  assert.equal(elf.readUInt16LE(18), 8);
  assert.equal(elf.readUInt32LE(24), 0x100000);
  assert.ok((await call("loadMedia", { platform, path: outputPath })).loaded);
  const host = getHost(key);
  const word = offset => Buffer.from(host.readMemory("system_ram", 0x200000 + offset, 4)).readUInt32LE();
  const tick = word(0);
  assert.ok(tick > 0);
  assert.equal(word(4), center);
  const before = host.screenshotRgba();
  assert.equal(before.width, width);
  assert.equal(before.height, width * 3 / 4);
  assert.deepEqual([...before.rgba.slice(0, 4)], game === "orbit" ? [19, 12, 48, 255] : [18, 14, 52, 255]);
  const start = performance.now();
  await call("input", { op: "press", button: "left", frames: 6 });
  assert.ok(word(4) < center);
  const left = word(4);
  await call("input", { op: "press", button: "right", frames: 6 });
  const right = word(4);
  assert.ok(right > left);
  const t = word(0);
  host.stepFrames(30);
  assert.equal(word(0), t + 30);
  assert.equal(word(4), center);
  const frame = host.screenshotRgba();
  assert.notDeepEqual(frame.rgba, before.rgba);
  await call("frame", { op: "screenshot", path: path.join(work, game + ".png") });
  if (game === "prism") playPrism(host);
  else {
    checkAudio(host);
    assert.equal(word(12), 3);
    // Move to the two opening gems and avoid the rocks at 11 and 35.
    await call("input", { op:"press", button:"left", frames:13 });
    host.stepFrames(150-word(0));
    assert.deepEqual([word(4),word(8),word(16)], [38,10,1]);
    await call("input", { op:"press", button:"right", frames:11 });
    host.stepFrames(237-word(0));
    await call("input", { op:"press", button:"left", frames:26 });
    host.stepFrames(10);
    assert.deepEqual([word(4),word(8),word(12),word(16)], [8,30,3,2]);
    checkAudio(host);
  }
  console.log({ elfBytes: elf.length, tick, left, right, elapsedMs: performance.now() - start,
    lastTick: word(0), peakMiB: process.resourceUsage().maxRSS / 1024 });
} finally {
  clearHost(key);
  await rm(temp, { recursive: true, force: true });
}

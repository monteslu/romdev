// Offline check of an operator-approved catalog on a clean plugin cache.
// Use --play-nds on a test worker to also verify touch through the tool API.
import {previewFrames} from "../packages/romdevtools/src/mcp/starters/replay.js";
import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options:{ "play-nds":{ type:"boolean" } } });
if (!process.env.ROMDEV_PLUGIN_CATALOG) throw Error("Set ROMDEV_PLUGIN_CATALOG to an approved catalog");
const root = await mkdtemp(path.join(tmpdir(), "romdev-previews-"));
process.env.ROMDEV_PLUGIN_DIR = path.join(root, "cache");
process.env.ROMDEV_PLUGIN_OFFLINE = "1";
process.env.ROM_DEV_WASM_POOL_SIZE = "1";
try {
  const { plugins } = await import("../packages/romdevtools/src/plugins/catalog.js");
  const { buildToolRegistry, runTool } = await import("../packages/romdevtools/src/http/tool-registry.js");
  const { getHost, clearHost } = await import("../packages/romdevtools/src/mcp/state.js");
  const key = "check-previews";
  const tools = buildToolRegistry(key);
  async function call(name, args) {
    const res = await runTool(tools.get(name), args, key);
    assert.ok(res.ok, res.result?.log || res.error);
    return res.result;
  }
  const previews = plugins.filter(p => !p.official);
  assert.ok(previews.length, "No operator plugins");
  if (values["play-nds"]) assert.ok(previews.some(p => p.platform === "nds"), "Missing DS preview");
  for (const { platform, extension, templates } of previews) {
    const installed = async () => (await call("platform",{ op:"list", platform, slim:true })).plugin.installed;
    const {plugin} = await call("platform",{ op:"list", platform, slim:true });
    assert.equal(plugin.status,"local",platform);
    const list = await call("examples",plugin.examples);
    assert.equal(await installed(),false, "Discovery installed " + platform);
    for (const id of Object.keys(templates)) {
      const example = platform + "/" + id;
      const starter = plugin.starters.find(t => t.example === example);
      assert.ok(starter, "Undiscoverable starter: " + example);
      assert.equal(list.examples.find(t => t.example === example)?.language,starter.language);
      const project = path.join(root,platform+"-"+id);
      const fork = await call("examples",{ ...list.fork, example, name:"Demo", path:project });
      assert.deepEqual(fork.build,{ output:"run", platform, path:project, frames:previewFrames(platform) });
      assert.equal(await installed(),true);
      const { outputPath } = fork.exportRom;
      assert.equal(path.extname(outputPath), extension);
      const built = await call("build",fork.exportRom);
      assert.ok(built.ok,built.log);
      const { size } = await stat(outputPath);
      assert.ok(size > 0);
      console.log(example, size, "bytes");
      if (values["play-nds"] && example === "nds/default") {
        try {
          await call("loadMedia",{ platform, path:outputPath });
          const host = getHost(key);
          host.stepFrames(125);
          for (const x of [42,200]) {
            await call("input",{ op:"pointer", x, y:100, left:true });
            host.stepFrames(5);
            const { rgba, width, height } = host.screenshotRgba();
            assert.deepEqual([width,height],[256,384]);
            assert.ok(rgba[4*(357*width+x)+1] > 220, "Stylus missed ship at " + x);
          }
          await call("input",{ op:"pointer", x:200, y:100, active:false });
          await call("input",{ op:"press", button:"left", frames:10 });
          const { rgba } = host.screenshotRgba();
          assert.ok(rgba[4*(357*256+200)+1] < 180, "Stylus still held after release");
          console.log("DS stylus and D-pad passed");
        } finally { clearHost(key); }
      }
    }
  }
} finally {
  await rm(root,{ recursive:true, force:true });
}

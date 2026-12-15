// Run on the QA worker with a built Starfall ROM and the matching core.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { LibretroHost } from "../../packages/romdev-core-host/LibretroHost.js";

const [, , rom, wasm, out] = process.argv;
const host = new LibretroHost();
const base = path.resolve(wasm, "melonds_libretro.");
try {
  await host.loadCore(base+"js", base+"wasm", { platform:"nds" });
  await host.loadMedia({ platform:"nds", bytes:readFileSync(rom), virtualName:"star.nds",
    coreOptions:{ melonds_touch_mode:"Touch", melonds_screen_layout:"Top/Bottom" } });
  const check = (name, x) => {
    for (let frame=0; frame<8; frame++) {
      host.stepFrames(1);
      const { width, height, rgba } = host.screenshotRgba();
      assert.deepEqual([width,height],[256,384]);
      const mint = col => rgba[(357*256+col)*4+1] > 220;
      assert.ok(mint(x-20) && mint(x+20), name+" ship missing at frame "+frame);
      if (x>20) assert.equal(mint(x-21),false);
      if (out && !frame) writeFileSync(path.join(out,name+".png"),Buffer.from(host.screenshot().pngBase64,"base64"));
    }
  };
  host.stepFrames(125);
  check("start",128);
  host.setInput({ ports:[{right:true}] });
  host.stepFrames(26);
  host.setInput({ ports:[{}] });
  check("right",235);
  host.setInput({ pointer:{ x:42, y:110, left:true } });
  host.stepFrames(5);
  check("touch",42);
  host.setInput({ pointer:{ x:42, y:110, active:false } });
  host.stepFrames(4);
  host.setInput({ ports:[{left:true}] });
  host.stepFrames(8);
  check("release",20);
  assert.ok(host.state.audioRing.some(chunk=>chunk.some(n=>n)), "missing miss cue");
  console.log("PASS dual displays, D-pad, touch, release, PCM");
} finally {
  host.dispose();
}

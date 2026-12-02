// A wasmcart cart's save survives host({op:'shutdown'}) and a fresh loadMedia: each session's host runs in its own
// runner process (ROMDEV_HOST_RUNNER=1), so a runner spills the save to a directory of its server's (keyed by the
// server pid, never next to the cart) and the next runner reads it back. Two child processes of this test play the
// two runners; the control, the same without ROMDEV_HOST_RUNNER, must start from a zeroed save.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOST = path.join(HERE, "..", "src", "host", "WasmcartHost.js");

function runner(step, env) {
  const src = `
    import { WasmcartHost } from ${JSON.stringify(HOST)};
    import path from "node:path";
    const T = path.join(path.dirname(new URL(import.meta.resolve("wasmcart")).pathname), "testcart", "testcart.wasc");
    const h = new WasmcartHost();
    await h.loadMedia({ platform: "wasmcart", path: T });
    await h.stepFrames(5);
    const out = { restored: h.status.saveRestored, boots: h.readDebugValue("save.boots").value, status: h.readDebugValue("save.status").value };
    h.destroy();
    console.log("RESULT " + JSON.stringify(out));
    process.exit(0);`;
  const outp = execFileSync(process.execPath, ["--input-type=module", "-e", src], { cwd: path.join(HERE, ".."), env: { ...process.env, ...env }, encoding: "utf8" });
  return JSON.parse(outp.split("\n").find((l) => l.startsWith("RESULT ")).slice(7));
}

test("a cart's save survives a runner's end and comes back in the next runner; the control without runners does not", () => {
  const dir = path.join(os.tmpdir(), `romdev-sram-${process.pid}`);
  fs.rmSync(dir, { recursive: true, force: true });
  try {
    // the test cart counts its starts in its save (save.boots) and checks the save byte for byte at each start
    const first = runner("boot", { ROMDEV_HOST_RUNNER: "1" });
    const back = runner("boot", { ROMDEV_HOST_RUNNER: "1" });
    assert.equal(back.restored, true);
    assert.equal(back.boots, first.boots + 1, "the second runner started from the first one's save");
    // control: a process with no runner spill starts from a fresh save
    const ctl = runner("boot", { ROMDEV_HOST_RUNNER: "" });
    assert.equal(ctl.restored, false);
    assert.equal(ctl.boots, first.boots, "no save came back: the boot count starts over");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

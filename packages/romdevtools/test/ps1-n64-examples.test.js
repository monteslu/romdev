// The PS1 and N64 genre examples must be real games: build, boot, draw a rich 3D
// scene (not one flat shape), start on START, move under input and hold 30 fps.
//
// Why this exists: both sets used to render as a single flat shape. On N64 the
// examples drew one square; on PS1 nothing ran at all (the core never started a
// PS-X EXE under OpenBIOS, so every screenshot was the BIOS shell's cube) and no
// test looked at the picture. Each example is now checked for:
//   - richness of the title frame and of two gameplay frames (frame-richness.js)
//   - the picture changing when START is pressed, and again during play
//   - the lib's frame counter advancing 30 times a second (a scene over the
//     polygon budget, or a broken wait for vertical blank, shows up here)
// and a control that MUST fail the richness check: one flat quad on a plain
// background, built with the same lib.
//
// PS1 needs a core that starts a PS-X EXE under OpenBIOS (romdev's
// beetle-psx-exe-openbios-shell-hook.patch). A core package built before that
// patch shows the OpenBIOS shell at 640x478 whatever is loaded; those tests then
// SKIP with a message saying so, they do not pass. ROMDEV_PS1_CORE_DIR points
// the PS1 tests at another build of the core (a directory holding
// beetle_psx_hw_libretro.{js,wasm}).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { LibretroHost } from "romdev-core-host/LibretroHost.js";
import { glStackAvailable } from "romdev-core-host/glOptionalDep.js";
import { resolveCore } from "../src/cores/registry.js";
import { buildForPlatform } from "../src/toolchains/index.js";
import { frameRichness, frameDifference, hasGameAudio } from "./frame-richness.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EX_DIR = path.join(HERE, "..", "examples");
const HAS_MIPS_GCC = existsSync(path.join(HERE, "..", "src", "toolchains", "mips-elf-gcc", "wasm", "cc1.mjs"));

const PLATFORMS = {
  ps1: { ext: "exe", counter: "psx_frame", ramMask: 0x1fffff },
  n64: { ext: "z64", counter: "n64_frame", ramMask: 0x7fffff },
};

// what to hold after START, per genre: [RetroPad buttons, host frames]
const PLAY = {
  racing:     [[{ b: true }, 150], [{ b: true, left: true }, 30], [{ b: true }, 60]],
  platformer: [[{ up: true }, 30], [{ up: true, b: true }, 30], [{ up: true }, 60], [{ left: true }, 40]],
  shmup:      [[{ b: true }, 120], [{ b: true, left: true }, 40], [{ b: true, right: true, up: true }, 60]],
  sports:     [[{ up: true }, 60], [{ up: true, left: true }, 60], [{ down: true, right: true }, 60]],
  puzzle:     [[{ left: true }, 6], [{}, 4], [{ down: true }, 50], [{}, 6], [{ right: true }, 6], [{}, 4], [{ b: true }, 6], [{ down: true }, 50], [{}, 30]],
};

function corePaths(platform) {
  const core = resolveCore(platform);
  if (platform === "ps1" && process.env.ROMDEV_PS1_CORE_DIR) {
    const dir = process.env.ROMDEV_PS1_CORE_DIR;
    return { ...core, jsPath: path.join(dir, "beetle_psx_hw_libretro.js"), wasmPath: path.join(dir, "beetle_psx_hw_libretro.wasm"), hwRender: true };
  }
  return core;
}

async function boot(platform, built) {
  const core = corePaths(platform);
  const host = new LibretroHost();
  await host.loadCore(core.jsPath, core.wasmPath, { hwRender: core.hwRender, platform });
  await host.loadMedia({ platform, bytes: built.binary, virtualName: `/game.${PLATFORMS[platform].ext}` });
  return host;
}

function hold(host, pad, frames) { host.setInput({ ports: [pad] }); host.stepFrames(frames); }

/** Read a global by name through the linker map: [value] or null when the map does not have it. */
function readGlobal(host, built, platform, name) {
  const m = new RegExp("0x([0-9a-f]{8,16})\\s+" + name + "\\b").exec(built.symbols || "");
  if (!m) return null;
  const b = host.readMemory("system_ram", parseInt(m[1].slice(-8), 16) & PLATFORMS[platform].ramMask, 4);
  return (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0;
}

/** PS1 only: a core without the OpenBIOS shell hook shows the BIOS shell (640 wide), never the program (320). */
function isBiosShell(platform, frame) { return platform === "ps1" && frame.width >= 600; }

const ready = async (t, platform) => {
  if (!HAS_MIPS_GCC) { t.skip("mips-elf-gcc WASM not built"); return false; }
  if (!corePaths(platform)) { t.skip(`no ${platform} core`); return false; }
  if (!(await glStackAvailable())) { t.skip("GL stack unusable here"); return false; }
  return true;
};

for (const platform of Object.keys(PLATFORMS)) {
  const lib = platform === "ps1" ? "psx" : "n64";

  test(`${platform} control: one flat quad on a plain background FAILS the richness check`, { timeout: 180000 }, async (t) => {
    if (!(await ready(t, platform))) return;
    const flip = platform === "ps1" ? "psx_vsync" : "n64_flip";
    const source = `#include "${lib}.h"
      int main(void) {
        Vec3 a = { FIX(-1), FIX(1), 0 }, b = { FIX(1), FIX(1), 0 }, c = { FIX(1), FIX(-1), 0 }, d = { FIX(-1), FIX(-1), 0 };
        ${lib}_init(); ${lib}_camera(0, 0, FIX(-5), 0, 0); ${lib}_cull(0);
        for (;;) { ${lib}_clear(RGB(16, 16, 48)); ${lib}_quad3d(a, b, c, d, RGB(220, 40, 40)); ${flip}(); }
      }`;
    const built = await buildForPlatform({ platform, language: "c", source, sourceName: "main.c" });
    assert.equal(built.ok, true, `control builds: ${(built.log || "").slice(-300)}`);
    const host = await boot(platform, built);
    try {
      host.stepFrames(90);
      const frame = host.screenshotRgba();
      if (isBiosShell(platform, frame)) { t.skip("ps1 core predates the OpenBIOS PS-X EXE hook: rebuild it with scripts/build-beetle-psx-hw.sh"); return; }
      const r = frameRichness(frame);
      assert.equal(r.ok, false, `a flat shape must not pass for a scene: ${r.why}`);
      assert.ok(r.colours >= 2, `the control did draw its quad (not a blank screen): ${r.why}`);
    } finally { host.dispose?.(); }
  });

  for (const genre of Object.keys(PLAY)) {
    test(`${platform}/${genre}: builds, draws a rich scene, starts and plays at 30 fps`, { timeout: 240000 }, async (t) => {
      if (!(await ready(t, platform))) return;
      const source = await readFile(path.join(EX_DIR, platform, genre, "main.c"), "utf-8");
      const built = await buildForPlatform({ platform, language: "c", source, sourceName: "main.c" });
      assert.equal(built.ok, true, `${platform}/${genre} builds: ${(built.log || "").slice(-400)}`);
      const warnings = (built.log || "").split("\n").filter((l) => /warning:/.test(l));
      assert.deepEqual(warnings, [], "the example and the helper lib compile without warnings");

      const host = await boot(platform, built);
      try {
        host.stepFrames(90);
        const title = host.screenshotRgba();
        if (isBiosShell(platform, title)) { t.skip("ps1 core predates the OpenBIOS PS-X EXE hook: rebuild it with scripts/build-beetle-psx-hw.sh"); return; }
        let r = frameRichness(title);
        assert.ok(r.ok, `title frame is a rich scene: ${r.why}`);

        hold(host, { start: true }, 4);
        hold(host, {}, 20);
        const f0 = readGlobal(host, built, platform, PLATFORMS[platform].counter);
        host.state.audioRing.length = 0;
        const steps = PLAY[genre];
        let mid = null, hostFrames = 0;
        steps.forEach(([pad, frames], i) => {
          hold(host, pad, frames);
          hostFrames += frames;
          if (i === 0) mid = host.screenshotRgba();
        });
        const end = host.screenshotRgba();
        const f1 = readGlobal(host, built, platform, PLATFORMS[platform].counter);

        assert.ok(hasGameAudio(host.state.audioRing), "audio continues during play");
        r = frameRichness(mid);
        assert.ok(r.ok, `gameplay frame is a rich scene: ${r.why}`);
        r = frameRichness(end);
        assert.ok(r.ok, `later gameplay frame is a rich scene: ${r.why}`);
        const started = frameDifference(title, mid), moved = frameDifference(mid, end);
        assert.ok(started > 0.05, `START changes the picture (title vs play): ${(started * 100).toFixed(1)}% of pixels`);
        assert.ok(moved > 0.02, `the scene moves during play: ${(moved * 100).toFixed(1)}% of pixels`);

        assert.notEqual(f0, null, `the linker map names ${PLATFORMS[platform].counter}`);
        const fps = ((f1 - f0) * 60) / hostFrames;
        assert.ok(fps > 27 && fps < 33, `runs at 30 game frames a second: ${fps.toFixed(1)} (${f1 - f0} frames in ${hostFrames} host frames)`);
      } finally { host.dispose?.(); }
    });
  }
}

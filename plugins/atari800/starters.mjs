// Exercise the packaged Atari 8-bit games with the public tool registry.
import assert from "node:assert/strict";

import { resolve, join } from "node:path";
import { mkdir } from "node:fs/promises";
import {
  buildToolRegistry,
  runTool,
} from "../../packages/romdevtools/src/http/tool-registry.js";
import { clearHost, getHost } from "../../packages/romdevtools/src/mcp/state.js";

const key = "atari800-arcade",
  tools = buildToolRegistry(key);
const out = resolve(process.argv[2]);
await mkdir(out, { recursive: true });
async function call(name, args) {
  const response = await runTool(tools.get(name), args, key);
  assert.ok(
    response.ok && response.result?.ok !== false,
    response.result?.log || response.error,
  );
  return response.result;
}
const step = (frames, ...keys) => ({
  frames,
  input: { ports: [Object.fromEntries(keys.map((k) => [k, true]))] },
});
let replay;
const seq = (steps) => {
  replay?.push(...steps);
  return call("input", { op: "sequence", steps });
};
const shot = (name) =>
  call("frame", { op: "screenshot", path: join(out, name + ".png") });
const close = () => clearHost(key);
async function state() {
  const { hex } = await call("memory", {
    op: "read",
    region: "system_ram",
    offset: 128,
    length: 40,
    inline: true,
  });
  return [...Buffer.from(hex, "hex")];
}
for (const g of ["platformer", "shmup", "sports", "puzzle", "racing"]) {
  try {
    const fork = await call("examples", {
      op: "fork",
      example: "atari800/" + g,
      name: "Arcade",
      path: join(out, g),
    });
    const run = await call("build", {
      ...fork.testGameplay,
      outputPath: join(out, g + ".car"),
    });
    assert.equal(run.review?.passed, true, JSON.stringify(run.review));
    const [, y, score, lives, mode] = await state();
    assert.equal(lives, 3);
    assert.equal(mode, 1);
    if (g === "sports") assert.ok(y < 95);
    else assert.equal(score, 1);
    // The starters drive a single POKEY. With stereo expansion off the
    // core must duplicate that channel, including on the right output.
    let peak = 0;
    for (const pcm of getHost(key).state.audioRing) {
      for (let i = 0; i < pcm.length; i += 2) {
        assert.equal(pcm[i], pcm[i + 1], g + " mono POKEY channels");
        peak = Math.max(peak, Math.abs(pcm[i]));
      }
    }
    assert.ok(peak > 0, g + " POKEY output");
    await shot(g);
    const button = (k) => [step(5, k), step(14)];
    const loss =
      g === "puzzle"
        ? Array.from({ length: 5 }, () => button("b")).flat()
        : [
            step(
              600,
              ...(g === "platformer"
                ? ["right"]
                : g === "sports"
                  ? ["down"]
                  : []),
            ),
          ];
    await seq(loss);
    assert.equal((await state())[4], 2, g + " loss");
    await seq([step(8), ...button("b"), step(160)]);
    assert.deepEqual((await state()).slice(2, 5), [0, 3, 1], g + " restart");
    replay = [];
    if (g === "platformer")
      await seq(
        Array.from({ length: 5 }, (_, i) => [
          step(i === 4 ? 29 : 26, "right", "b"),
          step(14),
        ]).flat(),
      );
    if (g === "sports") await seq([step(34, "up", "b"), step(450, "b")]);
    if (g === "shmup") {
      for (let i = 0; i < 12; i++) {
        const m = await state();
        if (m[4] !== 1) break;
        const delta = m[32] - m[0];
        const frames = Math.round(Math.abs(delta) / 2);
        if (frames) await seq([step(frames, delta > 0 ? "right" : "left")]);
        await seq([step(31, "b")]);
      }
    }
    if (g === "racing") {
      let old = 0;
      for (const lane of [0, -24, 24, 0, 24, -24, 0, -24]) {
        const d = lane - old;
        const f = Math.abs(d);
        if (f) await seq([step(f, d > 0 ? "right" : "left", "b")]);
        if (f < 47) await seq([step(47 - f, "b")]);
        old = lane;
      }
    }
    if (g === "puzzle")
      await seq(["b", "up", "left", "b", "left", "b"].flatMap(button));
    const end = await state();
    assert.equal(end[4], 3, g + " victory");
    await shot(g + "-finish");
    const steps = [...replay, step(36)];
    replay = null;
    await seq([step(8), ...button("b"), step(160)]);
    assert.deepEqual(
      (await state()).slice(2, 5),
      [0, 3, 1],
      g + " victory restart",
    );
    if (process.argv.includes("--video")) {
      const video = await call("frame", {op:"video", steps, frames:steps.reduce((n,s)=>n+s.frames,0),
        path:join(out,g+".mp4"),video:{scale:2,crf:16,preset:"veryfast"}});
      assert.equal(video.audio.silent,false);
      assert.equal((await state())[4],3,g+" recorded victory");
    }
    console.log(g, "passed gameplay, loss, victory and both restarts");
  } finally {
    await close();
  }
}

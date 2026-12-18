// Exercise the packaged Atari 5200 games with the public tool registry.
import assert from "node:assert/strict";

import { resolve, join } from "node:path";
import { mkdir } from "node:fs/promises";
import {
  buildToolRegistry,
  runTool,
} from "../../packages/romdevtools/src/http/tool-registry.js";
import { clearHost } from "../../packages/romdevtools/src/mcp/state.js";

const key = "atari5200-arcade",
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
const seq = (steps) => call("input", { op: "sequence", steps });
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
      example: "atari5200/" + g,
      name: "Arcade",
      path: join(out, g),
    });
    const run = await call("build", {
      ...fork.testGameplay,
      outputPath: join(out, g + ".a52"),
    });
    assert.equal(run.review?.passed, true, JSON.stringify(run.review));
    const [, y, score, lives, mode] = await state();
    assert.equal(lives, 3);
    assert.equal(mode, 1);
    if (g === "sports") assert.ok(y < 95);
    else assert.equal(score, 1);
    await shot(g);
    const button = (k) => [step(5, k), step(14)];
    const loss =
      g === "puzzle"
        ? Array.from({ length: 5 }, () => button("a")).flat()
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
    await seq([step(8), ...button("a"), step(160)]);
    assert.deepEqual((await state()).slice(2, 5), [0, 3, 1], g + " restart");
    if (g === "platformer")
      await seq(
        Array.from({ length: 5 }, (_, i) => [
          step(i === 4 ? 29 : 26, "right", "a"),
          step(14),
        ]).flat(),
      );
    if (g === "sports") await seq([step(34, "up", "a"), step(450, "a")]);
    if (g === "shmup") {
      for (let i = 0; i < 12; i++) {
        const m = await state();
        if (m[4] !== 1) break;
        const delta = m[32] - m[0];
        const frames = Math.round(Math.abs(delta) / 2);
        if (frames) await seq([step(frames, delta > 0 ? "right" : "left")]);
        await seq([step(31, "a")]);
      }
    }
    if (g === "racing") {
      let old = 0;
      for (const lane of [0, -24, 24, 0, 24, -24, 0, -24]) {
        const d = lane - old;
        const f = Math.abs(d);
        if (f) await seq([step(f, d > 0 ? "right" : "left", "a")]);
        if (f < 47) await seq([step(47 - f, "a")]);
        old = lane;
      }
    }
    if (g === "puzzle")
      await seq(["a", "up", "left", "a", "left", "a"].flatMap(button));
    const end = await state();
    assert.equal(end[4], 3, g + " victory");
    await shot(g + "-finish");
    await seq([step(8), ...button("a"), step(160)]);
    assert.deepEqual(
      (await state()).slice(2, 5),
      [0, 3, 1],
      g + " victory restart",
    );
    console.log(g, "passed gameplay, loss, victory and both restarts");
  } finally {
    await close();
  }
}

// Exercise the packaged MacBinary games with the public tool registry.
import assert from "node:assert/strict";

import { resolve, join } from "node:path";
import { mkdir } from "node:fs/promises";
import {
  buildToolRegistry,
  runTool,
} from "../../packages/romdevtools/src/http/tool-registry.js";
import { clearHost } from "../../packages/romdevtools/src/mcp/state.js";

const key = "mac-arcade",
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
    offset: 0x20000,
    length: 16,
    inline: true,
  });
  const [id, tick, x, y, score, lives, mode, fire] = hex
    .match(/.{4}/g)
    .map((v) => parseInt(v, 16));
  assert.equal(id, 0x4d41);
  return { tick, x, y, score, lives, mode, fire };
}
const games = ["platformer", "shmup", "puzzle", "sports", "racing"];
for (const genre of games) {
  try {
    const fork = await call("examples", {
      op: "fork",
      example: "mac/" + genre,
      name: "Arcade",
      path: join(out, genre),
    });
    const result = await call("build", {
      ...fork.testGameplay,
      outputPath: join(out, genre + ".bin"),
    });
    assert.equal(result.review?.passed, true, JSON.stringify(result.review));
    const played = await state();
    console.log(genre, played);
    await shot(genre + "-played");
    assert.equal(played.mode, 1);
    assert.equal(played.lives, 3);
    if (genre === "sports") assert.ok(played.y > 103);
    else assert.equal(played.score, 1);
    const failed =
      genre === "puzzle"
        ? Array.from({ length: 6 }, () => [step(8, "b"), step(50)]).flat()
        : [
            step(
              1300,
              ...(genre === "platformer"
                ? ["right"]
                : genre === "sports"
                  ? ["up"]
                  : []),
            ),
          ];
    await seq(failed);
    assert.equal((await state()).mode, 2, genre + " defeat");
    await seq([step(20), step(8, "b"), step(160)]);
    const reset = await state();
    assert.equal(reset.lives, 3);
    assert.equal(reset.score, 0);
    assert.equal(reset.mode, 1);
    // Play all the way to victory using controller inputs, never RAM writes.
    if (genre === "platformer") {
      await seq(
        Array.from({ length: 5 }, () => [
          step(36, "right", "b"),
          step(18),
        ]).flat(),
      );
    } else if (genre === "puzzle") {
      const press = (k) => [step(6, k), step(8)];
      await seq(
        [
          "b",
          "up",
          "left",
          "b",
          "left",
          "b",
          "up",
          "b",
          "right",
          "right",
          "b",
          "right",
          "right",
          "b",
          "right",
          "right",
          "b",
        ].flatMap(press),
      );
    } else if (genre === "racing") {
      let last = 0;
      const steps = [];
      for (const lane of [0, -1, 1, 0, 1, -1, 0, -1, 1, 0]) {
        const frames = Math.abs(lane - last) * 32;
        if (frames)
          steps.push(step(frames, "b", lane < last ? "left" : "right"));
        steps.push(step(68 - frames, "b"));
        last = lane;
      }
      await seq([...steps, step(30)]);
    } else if (genre === "sports") {
      await seq(
        Array.from({ length: 5 }, (_, i) =>
          step(170, i % 2 ? "up" : "down", "b"),
        ),
      );
    } else {
      for (let i = 0; i < 20; i++) {
        const player = await state();
        if (player.mode !== 1) break;
        const { hex } = await call("memory", {
          op: "read",
          region: "system_ram",
          offset: 0x20200,
          length: 4,
          inline: true,
        });
        const dx = parseInt(hex.slice(0, 4), 16) - player.x;
        const move = 2 * Math.round(Math.abs(dx) / 4);
        if (move) await seq([step(move, dx < 0 ? "left" : "right")]);
        await seq([step(36, "b")]);
      }
    }
    const won = await state();
    console.log(genre, "finish", won);
    assert.equal(won.mode, 3, genre + " victory");
    await seq([step(8), step(8, "b"), step(72)]);
    assert.equal((await state()).mode, 1);
  } finally {
    await close();
  }
}

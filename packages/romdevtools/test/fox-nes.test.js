import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";

// Each string leads to one key. The last string of each season leads home.
const paths = [
  ["rdrdrrrrr", "uuuuullulll", "ddlllldrdr"],
  ["lululuuuuullll", "dddddlldldll", "uuuuurrrrrrrrrdddrdrdr"],
  ["lululuuuldldddddrdrddddlulldl", "urrrdruuuuululuuuuurrdddrdrdrrdrdrdddddddl", "ururrrrr", "lluuuuuuullllll"],
];
const direction = { u: "up", d: "down", l: "left", r: "right" };
const press = (frames, pad = {}) => ({ frames, input: { ports: [pad] } });

test("NES Fox Hollow fork wins by controller, restarts, loses and restarts", { timeout: 120000 }, async (t) => {
  const key = "fox-hollow-nes-test";
  const registry = buildToolRegistry(key);
  const root = await mkdtemp(join(tmpdir(), "fox-nes-"));
  t.after(async () => {
    await clearHost(key);
    await rm(root, { recursive: true, force: true });
  });
  async function call(name, args) {
    const r = await runTool(registry.get(name), args, key);
    assert.ok(r.ok, r.error);
    return r.result;
  }
  async function status() {
    const { hex } = await call("memory", { op: "read", region: "system_ram", offset: 64, length: 8 });
    const [season, lives, ending, ones, tens, , , boss] = Buffer.from(hex, "hex");
    return { season, lives, ending, score: 10 * tens + ones, boss };
  }
  const play = (steps) => call("input", { op: "sequence", steps });
  const fork = await call("examples", { op: "fork", example: "nes/3d", path: join(root, "game"), name: "Fox Hollow" });
  const built = await call("build", { ...fork.build, frames: 60 });
  assert.ok(built.ok, built.log);
  const fresh = { season: 0, lives: 3, ending: 0, score: 0, boss: 1 };
  assert.deepEqual(await status(), fresh);
  for (const [season, routes] of paths.entries()) {
    assert.equal((await status()).season, season);
    for (const [i, route] of routes.entries()) {
      const steps = Array.from(route, (d, j) => press(8, { [direction[d]]: true, a: j % 5 === 0 }));
      await play([...steps, press(i === routes.length - 1 ? 24 : 8)]);
    }
  }
  for (let i = 0; i < 4; i++) await play([press(8, { a: true }), press(36)]);
  const won = await status();
  assert.equal(won.ending, 2);
  assert.equal(won.boss, 0);
  assert.ok(won.score >= 10);
  await play([press(2, { start: true }), press(20)]);
  assert.deepEqual(await status(), fresh);
  await play([press(500)]);
  assert.equal((await status()).ending, 1);
  await play([press(2, { start: true }), press(20)]);
  assert.deepEqual(await status(), fresh);
});

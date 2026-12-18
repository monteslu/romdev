import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";
import { ridgeTargets } from "../src/scene/ridge/targets.js";

// Controller steps between consecutive targets. Only the route to the
// first crystal changes when the previous round ends at the guardian.
const routes = [
  "rdrdrrrrr",
  "uuuuullulll",
  "uullulllllll",
  "dddddlldldll",
  "ddldddrrrrrdr",
  "urrrdruuuuululuuuuurrdddrdrdrrdrdrdddddddl",
  "ururrrrr",
];
const buttons = { u: "up", d: "down", l: "left", r: "right" };
const step = (frames, pad = {}) => ({ frames, input: { ports: [pad] } });
// system_ram offsets of progress, round, lives and the RetroPad jump button.
const systems = {
  atari2600: [6, 120, 121, "b"],
  atari5200: [67, 103, 104, "a"],
  atari7800: [150, 153, 154, "a"],
  c64: [67, 103, 104, "b"],
  pce: [67, 103, 104, "a"],
  gametank: [33, 48, 49, "a"],
  lynx: [129, 192, 193, "a"],
  snes: [12, 112, 114, "a"],
};
for (const [platform, [score, season, lives, jump]] of Object.entries(systems)) {
  const tia = platform === "atari2600";
  test(
    "Fox Hollow clears three rounds on " + platform,
    {
      timeout: 180000,
      skip: !tia && !process.env.ROMDEV_RIDGE_ALL,
    },
    async (t) => {
      const key = "fox-6502-" + platform;
      const reg = buildToolRegistry(key);
      const root = await mkdtemp(join(tmpdir(), "fox-6502-"));
      t.after(async () => {
        await clearHost(key);
        await rm(root, { recursive: true, force: true });
      });
      async function call(name, args) {
        const r = await runTool(reg.get(name), args, key);
        assert.ok(r.ok, r.error);
        return r.result;
      }
      const play = (steps) => call("input", { op: "sequence", steps });
      const check = async (expected) => {
        const { hex } = await call("memory", {
          op: "read",
          region: "system_ram",
          offset: 0,
          length: lives + 1,
          inline: true,
        });
        const m = Buffer.from(hex, "hex");
        assert.deepEqual([m[score], m[season], m[lives]], expected);
      };
      const fork = await call("examples", {
        op: "fork",
        example: platform + "/3d",
        name: "Fox Hollow",
        path: join(root, "game"),
      });
      const frames = { c64: 250, gametank: 200 }[platform] ?? 150;
      const built = await call("build", { ...fork.build, frames });
      assert.ok(built.ok, built.log);
      await check([0, 0, 3]);
      if (platform === "atari5200") {
        // The last guardian uses row 6. Row 7 falls outside the generated atlas.
        const read = async (offset, length) => {
          const { hex } = await call("memory", { op: "read", region: "system_ram", offset, length, inline: true });
          return Buffer.from(hex, "hex");
        };
        const camera = await read(0x71, 4);
        const rows = await read(0x3900, 128);
        const addresses = Array.from({ length: 46 }, (_, i) => rows[i] + 256 * rows[i + 64]);
        const first = camera[0] * 256 + camera[3] + 0x1e00 - 64;
        assert.ok(addresses.includes(first + 6 * 64));
        assert.ok(!addresses.includes(first + 7 * 64));
      }
      const pace = ridgeTargets[platform].stepFrames;
      const move = (letter) => step(pace, { [buttons[letter]]: true });
      const reset = [step(4, { start: true }), step(20)];
      if (tia) {
        // Walk into a guard three times, verify death, then reset.
        await play(Array.from(routes[0] + routes[1] + "rlrl", move));
        await check([1, 0, 0]);
        await play(reset);
        await check([0, 0, 3]);
      }
      for (const round of [0, 1, 2]) {
        const steps = [];
        for (const [i, route] of routes.entries()) {
          const leg = i === 0 && round ? "lluuuuur" : route;
          steps.push(
            ...Array.from(leg.slice(0, -1), move),
            step(40),
            step(pace, { [jump]: true }),
            move(leg.at(-1)),
          );
        }
        await play(steps);
        await check(round === 2 ? [127, 2, 3] : [0, round + 1, 3]);
      }
      if (tia) {
        await play(reset);
        await check([0, 0, 3]);
      }
    },
  );
}

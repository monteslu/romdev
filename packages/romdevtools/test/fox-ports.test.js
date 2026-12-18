// Win all three rounds with real controller input. No state injection.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";
import { bakeInWorker } from "../src/scene/worker.js";
import { compileProject } from "../src/mcp/tools/toolchain.js";
import { heights } from "../src/scene/ridge/world.js";
import { ridgeTargets } from "../src/scene/ridge/targets.js";

function walk(start, goal) {
  const queue = new Map([[start, []]]);
  for (const [at, moves] of queue) {
    if (at === goal) return moves;
    for (const [dir, delta] of Object.entries({ down: 32, up: -32, left: -1, right: 1 })) {
      const next = at + delta;
      if (!queue.has(next) && heights[next] !== 255 && Math.abs(heights[next] - heights[at]) <= 9)
        queue.set(next, [...moves, dir]);
    }
  }
  throw Error("Unreachable Fox Hollow target " + goal);
}

const step = (frames, pad = {}) => ({ frames, input: { ports: [pad] } });
function route(id, last, goal) {
  const keys = walk(last, goal);
  const steps = keys.flatMap((dir, i) => {
    const jump = id === "maccolor" ? i >= keys.length - 3 : keys.length - i === 2;
    if (id === "amiga")
      return [...(jump ? [step(6, { b: true })] : []), step(5, { [dir]: true }), step(15)];
    const button = ["genesis", "sms", "gg"].includes(id) ? "b" : "a";
    return [step(ridgeTargets[id].stepFrames, { [dir]: true, [button]: jump })];
  });
  return [...steps, step(30, ["maccolor", "msx", "msx2"].includes(id) ? { a: true } : {})];
}

const offsets = {
  gbc: 19,
  gb: 19,
  sms: 257,
  gg: 257,
  gba: 0x3f001,
  genesis: null,
  msx: 1,
  msx2: 1,
  mac: 0x20009,
  maccolor: 0x20009,
  amiga: 0x30003,
};
for (const [id, offset] of Object.entries(offsets)) {
  test(
    "Fox Hollow campaign on " + id,
    {
      skip: id !== "gbc" && !process.env.ROMDEV_RIDGE_ALL,
      timeout: 240000,
    },
    async (t) => {
      const platform = { msx2: "msx", maccolor: "mac" }[id] ?? id;
      const key = "fox-ports-" + id,
        tools = buildToolRegistry(key);
      const path = await mkdtemp(join(tmpdir(), "rd-fox-"));
      t.after(async () => {
        await clearHost(key);
        await rm(path, { recursive: true, force: true });
      });
      const call = async (name, args) => {
        const reply = await runTool(tools.get(name), args, key);
        assert.ok(reply.ok, reply.error);
        return reply.result;
      };
      const { sources, files, asm, banks, ext, language } = await bakeInWorker({
        mode: "ridge",
        platform: id,
        options: { foxHollow: true },
      });
      const inputs = {
        ...files,
        ...(sources ?? { "main.asm": asm }),
        ...(banks ? { "ridge.banks": banks } : {}),
      };
      for (const [name, data] of Object.entries(inputs)) await writeFile(join(path, name), data);
      const { result } = await compileProject({ platform, output: "project", language, path });
      assert.ok(result.ok, result.log);
      const rom = join(path, "game." + ext);
      await writeFile(rom, result.binary);
      await call("loadMedia", { platform, path: rom });
      const play = (steps) => call("input", { op: "sequence", steps });
      const byte = async (at) =>
        parseInt(
          (
            await call("memory", {
              op: "read",
              region: "system_ram",
              offset: at,
              length: 1,
              inline: true,
            })
          ).hex,
          16,
        );
      await play([step({ amiga: 1600, msx: 300 }[platform] ?? 150)]);
      let last = 498;
      for (const goal of [569, 372, 267, 498, 486, 683, 788, 498, 730, 267, 683, 498]) {
        await play(route(id, last, goal));
        last = goal;
      }
      if (id === "genesis") {
        // Six portal sprites in the final victory banner.
        const { hex } = await call("memory", {
          op: "read",
          region: "video_ram",
          offset: 0xf800,
          length: 640,
        });
        const sat = Buffer.from(hex, "hex"),
          patterns = [];
        for (let i = 0; i < sat.length; i += 8) {
          patterns.push(sat.readUInt16LE(i + 4) & 2047);
          if (!(sat.readUInt16LE(i + 2) & 127)) break;
        }
        assert.deepEqual(patterns.slice(-6), Array(6).fill(1171));
      } else assert.equal(await byte(offset), 127);
      if (id === "gbc") {
        const restart = () => play([step(4, { start: true }), step(30)]);
        await restart();
        assert.equal(await byte(offset), 0);
        await play([...walk(498, 569).map((dir) => step(8, { [dir]: true })), step(500)]);
        assert.equal(await byte(0x41), 0, "standing on the patrol costs all lives");
        await restart();
        assert.equal(await byte(0x41), 3);
      }
    },
  );
}

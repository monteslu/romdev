import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { resolve, join, basename } from "node:path";
import { buildForPlatform } from "../toolchains/index.js";

const read = (path) => readFile(new URL("../../" + path, import.meta.url), "utf8");

// Fail loudly if an upstream template changes the hook location.
function instrument(source, hooks) {
  for (const [needle, replacement] of hooks) {
    if (source.split(needle).length !== 2) throw Error("Missing or ambiguous relay hook: " + needle);
    source = source.replace(needle, () => replacement);
  }
  return source;
}

async function build(platform, template, hooks) {
  const lib = (file) => read("src/platforms/" + platform + "/lib/c/" + file);
  const main = instrument(await read("examples/" + platform + "/templates/" + template + ".c"), hooks);
  const name = platform + "_runtime";
  const result = await buildForPlatform({
    platform,
    language: "c",
    sources: { "main.c": main, [name + ".c"]: await lib(name + ".c") },
    includes: {
      [name + ".h"]: await lib(name + ".h"),
      ...(platform === "gb" ? { "gb_hardware.h": await lib("gb_hardware.h") } : {}),
    },
    ...(platform === "nes"
      ? { linkerConfig: "chr-ram-runtime" }
      : { crt0: await lib("gb_crt0.s"), codeLoc: 0x150 }),
  });
  if (!result.ok) throw Error(platform + " relay build failed: " + result.log.slice(-600));
  return result.binary;
}

export async function mashupDemo(outputDir) {
  if (typeof outputDir !== "string" || !outputDir.trim()) throw Error("Expected a fresh output directory");
  const dir = resolve(outputDir);
  const planPath = join(dir, "plan.json");
  const court = { id: "court", platform: "nes", path: join(dir, "court.nes"), warmup: 120 };
  const space = { id: "space", platform: "gb", path: join(dir, "space.gb"), warmup: 120 };
  // NES scratch page and GB WRAM ($CF00, above game data and below the stack).
  const win = { game: "court", offset: 0x500 },
    loss = { game: "court", offset: 0x501 };
  const shield = { game: "space", offset: 0xf00 },
    wave = { game: "space", offset: 0xf01 };
  const over = { game: "space", offset: 0xf02 };
  const plan = {
    games: [court, space],
    active: "court",
    pauseInactive: true,
    rules: [
      { from: win, to: shield, set: 180, switchTo: "space" },
      { from: loss, switchTo: "space" },
      { from: wave, switchTo: "court" },
      { from: over, switchTo: "court" },
    ],
    watch: [win, loss, shield, wave, over],
    // A held smash after an upward dash, then sweep the ship between the edges.
    steps: [
      { frames: 160, input: { ports: [{ a: true }] } },
      { frames: 19, input: { ports: [{ a: true, up: true }] } },
      ...Array.from({ length: 18 }, (_, i) => ({
        frames: 80,
        input: { ports: [{ a: true, [i % 2 ? "right" : "left"]: true }] },
      })),
    ],
  };

  await mkdir(dir);
  try {
    const nes = await build("nes", "sports", [
      ['#include "nes_runtime.h"', '#include "nes_runtime.h"\n#define POINTS ((volatile uint8_t*)0x0500)'],
      ["uint8_t pad, prev_pad = 0;", "uint8_t pad, prev_pad = 0; POINTS[0] = POINTS[1] = 0;"],
      ["impact(5, 8, 8);", "++POINTS[for_p1 ? 0 : 1]; impact(5, 8, 8);"],
    ]);
    const gb = await build("gb", "shmup", [
      [
        '#include "gb_runtime.h"',
        '#include "gb_runtime.h"\n#define RELAY ((volatile uint8_t*)0xcf00)\nstatic uint8_t kills;',
      ],
      ["record = hiscore_load();", "RELAY[0] = RELAY[1] = RELAY[2] = 0; record = hiscore_load();"],
      ["lives = START_LIVES;", "kills = 0; lives = START_LIVES;"],
      ["if (grace) --grace;", "if (RELAY[0]) { grace = RELAY[0]; RELAY[0] = 0; } if (grace) --grace;"],
      ["if (streak < 4) ++streak;", "if (++kills == 3) { kills = 0; ++RELAY[1]; } if (streak < 4) ++streak;"],
      ["game_over(); return;", "++RELAY[2]; game_over(); return;"],
    ]);
    await writeFile(court.path, nes, { flag: "wx" });
    await writeFile(space.path, gb, { flag: "wx" });
    const games = plan.games.map((g) => ({ ...g, path: basename(g.path) }));
    await writeFile(planPath, JSON.stringify({ ...plan, games }, null, 2) + "\n", { flag: "wx" });
    return { planPath, plan };
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

import { copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ridgeTargets } from "../../scene/ridge/targets.js";
import { bakeInWorker } from "../../scene/worker.js";
import { exportRidgeSources } from "../../scene/ridge/export.js";
import { deliveryPath } from "../tools/delivery.js";

const systems = Object.keys(ridgeTargets).filter((id) => !["maccolor", "msx2"].includes(id));
const c = new Set(["amiga", "mac", "sms", "gg", "genesis", "gba", "msx"]);
const asm = new Set(["atari2600", "gb", "gbc", "snes"]);
export const foxTemplates = Object.fromEntries(
  systems.map((id) => [
    id,
    {
      main: c.has(id) ? "main.c" : asm.has(id) ? "main.asm" : "main.s",
      lang: c.has(id) ? "C" : "assembly",
      describe:
        "Fox Hollow - rotate a 3D landscape, find treasure and jump on guardians across three rounds.",
      mechanics: ["camera rotation", "exploration", "jump attacks", "lives", "guardians"],
      techniques: ["Benj Edwards’ BX3D-inspired landscape", "precomputed camera views"],
    },
  ]),
);

const variant = (platform) => (platform === "mac" ? "maccolor" : platform);
async function generate(platform) {
  const project = await bakeInWorker({
    platform: variant(platform),
    mode: "ridge",
    options: { foxHollow: true },
  });
  const main = foxTemplates[platform].main;
  project.sources ??= { [main]: project.asm };
  if (!project.sources[main]) throw Error("Missing Fox Hollow source for " + platform);
  return project;
}

export async function foxSource(platform, file) {
  if (file !== foxTemplates[platform].main)
    throw Error("Use " + foxTemplates[platform].main + " for Fox Hollow.");
  return (await generate(platform)).sources[file];
}

export function foxPlay(platform) {
  const turn = {
    atari2600: ["b", "right"],
    amiga: ["b", "right"],
    c64: ["b", "down"],
    sms: ["a"],
    gg: ["a"],
    genesis: ["a"],
  }[platform] ?? ["b"];
  const jump = ["atari2600", "amiga", "c64", "sms", "gg", "genesis"].includes(platform) ? "b" : "a";
  const press = (frames, ...keys) => ({
    frames,
    input: { ports: [Object.fromEntries(keys.map((k) => [k, true]))] },
  });
  return {
    frames: { gametank: 200, amiga: 1600, msx: 300, c64: 250 }[platform] ?? 150,
    play: {
      steps: [press(24, "right"), press(72, ...turn), { frames: 8 }, press(8, jump), { frames: 16 }],
      review: {
        inline: false,
        checks: [{ name: "Fox Hollow camera turn", from: 1, to: 2, expect: "changed" }],
      },
    },
  };
}

export async function forkFox(platform, dir, title, root, verbose) {
  if (!path.isAbsolute(dir)) throw Error("Fox Hollow needs an absolute project path.");
  const { layouts } = await import("../../scene/index.js");
  const id = variant(platform),
    main = foxTemplates[platform].main;
  const guide = ridgeTargets[id];
  const layout = platform === "atari7800" ? "scene-souper.cfg" : layouts[platform];
  await mkdir(path.dirname(dir), { recursive: true });
  // Reserve the folder before spending time on the scene, never merge stale bank files.
  await mkdir(dir);
  const project = await generate(platform);
  const { sources, files, cfg, banks, ext } = project;
  const controls = (project.controls ?? guide.controls)
    .replace(/ Collect seven (gems|crystals)\./, "")
    .replace("After seven crystals", "After victory or defeat")
    .replace("Only the nearest remaining crystal is shown.", "Only the nearest remaining target is shown.");
  const goal =
    platform === "nes"
      ? "Find the keys and return to the blue arch. Stomp the crowned bat three times."
      : c.has(platform) || ["gb", "gbc"].includes(platform)
        ? "Collect three gems, then reach the portal. Jump on the guardian in the final round."
        : "Collect the keys and jump through the sentries and guardian. Clear all three rounds.";
  const build = { platform, path: dir, output: "run" };
  const testGameplay = { ...build, ...foxPlay(platform) };
  const autoExport = platform === "c64" ? path.join(dir, ".romdev", "game.crt") : deliveryPath(dir, platform);
  const readme = `# ${title}

Forked from Fox Hollow for ${platform}. ${goal}

${controls}

## Change the game

Edit \`${main}\` for movement, enemies and scoring. Ask romdev to build the project directory and run the controller replay in \`romdev-test.json\`. The replay checks that the picture changes during a turn. Play through the objectives separately.

The landscape uses ${guide.views} camera views inspired by [Benj Edwards’ BX3D](https://www.bxfoundry.com/bx3d/). The console runs the game logic. Keep the generated data files together with the code. Edit \`.ridge/terrain.json\` and run \`node .ridge/bake.js ../new-landscape\` to regenerate in a fresh folder. Reapply your native edits there before building.

See [the hardware guide](MENTAL_MODEL.md) and [troubleshooting](TROUBLESHOOTING.md).
`;
  await exportRidgeSources(dir, id, layout, {}, true);
  for (const file of ["MENTAL_MODEL.md", "TROUBLESHOOTING.md"])
    await copyFile(path.join(root, "src", "platforms", platform, file), path.join(dir, file));
  const entries = {
    ...files,
    ...sources,
    ...(cfg ? { [layout]: cfg } : {}),
    ...(banks ? { "ridge.banks": banks } : {}),
    "README.md": readme,
    "romdev-test.json": JSON.stringify({ ...testGameplay, path: "." }, null, 2) + "\n",
    ".gitignore": ".romdev/\n",
  };
  for (const [name, data] of Object.entries(entries))
    await writeFile(path.join(dir, name), data, { flag: "wx" });
  const all = (await readdir(dir, { recursive: true })).filter((name) => name !== ".ridge");
  return {
    path: dir,
    platform,
    template: "3d",
    sourceFile: path.join(dir, main),
    controls,
    goal,
    files: all.filter((name) => !name.startsWith(".ridge/")),
    fileCount: all.length,
    ...(verbose ? { allFiles: all } : {}),
    build: { ...build, frames: testGameplay.frames },
    testGameplay,
    autoExport,
    verifyDelivery: { ...build, output: "verifyDelivery", outputPath: autoExport },
    exportRom: { ...build, output: "rom", outputPath: path.join(dir, "romdev-export." + ext) },
    toolchain: project.language ?? "asm",
    nextStep: "Run build(testGameplay), then edit " + main + ". " + goal,
  };
}

import { bakeInWorker } from "./worker.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildForPlatform } from "../toolchains/index.js";
import { loadGlb } from "./glb.js";
import { island } from "./island.js";
import { bake } from "./bake.js";
import { nesAssets, runtime } from "./nes.js";
import { cartridge } from "./cartridges.js";
const targets = {
  atari7800: [160, 208, "a78"],
  nes: [256, 240, "nes"],
  c64: [160, 200, "crt"],
  gbc: [160, 144, "gbc"],
  snes: [256, 224, "sfc"],
};

const layouts = {
  nes: "scene-mmc5.cfg",
  atari7800: "scene-supergame.cfg",
  c64: "scene-easyflash.cfg",
  pce: "scene-hucard.cfg",
};
const sceneTargets = new Set([...Object.keys(targets), "genesis", "pce"]);

async function walking(platform, input, views) {
  if (!Object.hasOwn(targets, platform) || ![8, 16, 32].includes(views))
    throw Error("scene3d walk needs atari7800, nes, c64, gbc or snes and 8, 16 or 32 views");
  if (platform === "atari7800" && views !== 8) throw Error("Atari 7800 SuperGame supports 8 views");
  const mesh = input ? await loadGlb(input) : island();
  const [width, height, ext] = targets[platform];
  const scene = bake(mesh, views, width, height);
  let project;
  if (platform === "nes") {
    const { files, patterns } = nesAssets(scene, !input);
    const { asm, cfg } = runtime(scene, await readFile(new URL("./pilot.s", import.meta.url), "utf8"));
    project = { files, patterns, asm, cfg };
  } else project = await cartridge(platform, scene, !input);
  const controls =
    platform === "atari7800"
      ? "Joystick moves, A/B orbit, press both to reset. Collect all three lights."
      : platform === "c64"
        ? "Joystick moves, fire + left/right orbit, fire + down resets. Collect all three lights."
        : "D-pad moves, A/B orbit, Start resets. Collect all three lights.";
  return { ...project, ext, views, triangles: mesh.length, spots: scene.spots, controls };
}

async function spinning(platform, input, views) {
  if (!sceneTargets.has(platform)) throw Error("scene3d turntable supports " + [...sceneTargets].join(", "));
  if (platform !== "nes" && (input || views != null))
    throw Error(
      "Custom GLB path and views for turntable require NES. Omit both to build the teapot on " + platform,
    );
  if (views != null && ![8, 16, 32, 192].includes(views))
    throw Error("NES turntable takes 8, 16, 32 or 192 views");
  const { turntable } = await import("./turntable.js");
  const project = await turntable(platform, input ? await loadGlb(input) : null, views ?? 192);
  return { ...project, sceneMode: "turntable" };
}

async function ridge(platform, input, views) {
  if (platform !== "atari2600" && !sceneTargets.has(platform))
    throw Error("Ridge supports " + ["atari2600", ...sceneTargets].join(", "));
  if (input || views != null)
    throw Error("Ridge uses its own terrain and platform-specific view count. Omit path and views.");
  const project = await bakeInWorker({ platform, mode: "ridge" });
  return {
    ...project,
    sceneMode: "ridge",
    goal: "Collect all seven amber crystals.",
    stepFrames: ["atari2600", "atari7800", "snes"].includes(platform) ? 16 : 8,
    framesPerView: { atari2600: 15, nes: 4, atari7800: 8, genesis: 5, gbc: 4, snes: 3, c64: 3, pce: 3 }[
      platform
    ],
  };
}
export async function compileScene({ platform, outputDir, path: input, sceneMode = "walk", views }) {
  if (!outputDir || !path.isAbsolute(outputDir)) throw Error("scene3d needs a new absolute outputDir");
  if (!["walk", "turntable", "ridge"].includes(sceneMode)) throw Error("Unknown sceneMode");
  const project =
    sceneMode === "ridge"
      ? await ridge(platform, input, views)
      : sceneMode === "turntable"
        ? await spinning(platform, input, views)
        : await walking(platform, input, views ?? (platform === "atari7800" ? 8 : 32));
  const { files, asm, cfg, ext, sources, language = "asm", ...metadata } = project;
  const result = await buildForPlatform({
    platform,
    language,
    ...(sources ? { sources } : { source: asm }),
    binaryIncludes: files,
    linkerConfig: cfg,
  });
  if (!result.ok) throw Error("scene3d build failed: " + result.log);
  const info = { platform, ...metadata };
  const rom = "scene." + ext;
  await mkdir(path.dirname(outputDir), { recursive: true });
  await mkdir(outputDir);
  const layout = platform === "atari7800" && sceneMode !== "walk" ? "scene-souper.cfg" : layouts[platform];
  if (sceneMode === "ridge") {
    const { exportRidgeSources } = await import("./ridge/export.js");
    await exportRidgeSources(outputDir, platform, layout);
    info.generator = ".ridge/bake.js";
  }
  const exports = {
    ...files,
    ...(sources ?? { [cfg ? "main.s" : "main.asm"]: asm }),
    ...(cfg ? { [layout]: cfg } : {}),
    ...(sceneMode === "turntable" && !input
      ? { "THREE-LICENSE.txt": await readFile(new URL("./THREE-LICENSE.txt", import.meta.url)) }
      : {}),
    [rom]: result.binary,
    "scene.json": JSON.stringify(info, null, 2),
  };
  for (const [name, data] of Object.entries(exports)) {
    await writeFile(path.join(outputDir, name), data, { flag: "wx" });
  }
  return {
    ...info,
    loadMedia: { platform, path: path.join(outputDir, rom) },
    build: { platform, output: "project", path: outputDir, language },
  };
}

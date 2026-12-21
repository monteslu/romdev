import { raceInfo, exportSprint } from "./sprint/export.js";
import { ridgeTargets } from "./ridge/targets.js";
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

export const layouts = {
  atari5200: "scene-supercart.cfg",
  nes: "scene-mmc5.cfg",
  atari7800: "scene-supergame.cfg",
  c64: "scene-easyflash.cfg",
  pce: "scene-hucard.cfg",
};
const sceneTargets = new Set([...Object.keys(targets), "genesis", "pce"]);

async function walking(platform, input, views, tileBudget) {
  if (!Object.hasOwn(targets, platform) || ![8, 16, 32].includes(views))
    throw Error("scene3d walk needs atari7800, nes, c64, gbc or snes and 8, 16 or 32 views");
  if (platform === "atari7800" && views !== 8) throw Error("Atari 7800 SuperGame supports 8 views");
  const mesh = input ? await loadGlb(input) : island();
  const [width, height, ext] = targets[platform];
  const scene = bake(mesh, views, width, height, platform === "nes");
  let project;
  if (platform === "nes") {
    const assets = nesAssets(scene, !input, tileBudget);
    const { asm, cfg } = runtime(scene, await readFile(new URL("./pilot.s", import.meta.url), "utf8"));
    project = { ...assets, asm, cfg };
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

async function ridge(platform, input, views, variant, terrain) {
  const id = variant ?? platform;
  if (!Object.hasOwn(ridgeTargets, id) || platform !== ({ msx2: "msx", maccolor: "mac" }[id] ?? id))
    throw Error(
      "Ridge supports " +
        Object.keys(ridgeTargets).join(", ") +
        " (msx2 and maccolor are ridgeVariant values)",
    );
  if (input || views != null) throw Error("Ridge uses its own terrain. Omit path and views.");
  const project = await bakeInWorker({ platform: id, mode: "ridge", terrain });
  return {
    ...project,
    ...ridgeTargets[id],
    sceneMode: "ridge",
    ...(variant ? { ridgeVariant: variant } : {}),
    goal: "Collect all seven amber crystals.",
  };
}
export async function compileScene({
  platform,
  outputDir,
  path: input,
  sceneMode = "walk",
  views,
  ridgeVariant,
  tileBudget,
  cameraPath,
  terrain,
}) {
  if (!outputDir || !path.isAbsolute(outputDir)) throw Error("scene3d needs a new absolute outputDir");
  if (!["walk", "turntable", "ridge", "flight", "sprint"].includes(sceneMode)) throw Error("Unknown sceneMode");
  if (tileBudget !== undefined && (platform !== "nes" || sceneMode !== "walk" ||
      !Number.isInteger(tileBudget) || tileBudget < 1 || tileBudget > 16128))
    throw Error("tileBudget requires NES walk and an integer in 1..16128");
  if (ridgeVariant && !["ridge", "sprint"].includes(sceneMode)) throw Error("ridgeVariant requires ridge or sprint");
  if (sceneMode !== "flight" && cameraPath !== undefined) throw Error("cameraPath requires flight");
  if (sceneMode !== "ridge" && terrain?.heightMap !== undefined) throw Error("heightMap requires ridge");
  if (!["ridge", "flight"].includes(sceneMode) && terrain !== undefined)
    throw Error("terrain requires flight or ridge");
  if (sceneMode === "flight" && (!["nes", "atari2600"].includes(platform) || input != null || views != null))
    throw Error("Flight supports nes and atari2600. Omit path and views.");
  const raceId = ridgeVariant ?? platform;
  if (sceneMode === "sprint" && (!Object.hasOwn(ridgeTargets, raceId) ||
      platform !== ({ msx2: "msx", maccolor: "mac" }[raceId] ?? raceId) || input != null || views != null))
    throw Error("Sprint uses Ridge targets and variants. Omit path and views.");
  const options = { cameraPath, terrain };
  const project =
    sceneMode === "sprint"
      ? {
          ...(await bakeInWorker({ platform: raceId, mode: "sprint" })),
          ...raceInfo(raceId), sceneMode,
          ...(ridgeVariant ? { ridgeVariant } : {}),
        }
      : sceneMode === "flight"
      ? {
          ...(await bakeInWorker({ platform, mode: "flight", options })),
          sceneMode,
          ...options,
          goal: "Fly three zones, destroy gates and collect fuel.",
        }
      : sceneMode === "ridge"
        ? await ridge(platform, input, views, ridgeVariant, terrain)
        : sceneMode === "turntable"
          ? await spinning(platform, input, views)
          : await walking(platform, input, views ?? (platform === "atari7800" ? 8 : 32), tileBudget);
  const { files, asm, cfg, ext, sources, banks, language = "asm", ...metadata } = project;
  let result;
  if (sceneMode !== "ridge" && sceneMode !== "sprint")
    result = await buildForPlatform({
      platform,
      language,
      ...(sources ? { sources } : { source: asm }),
      binaryIncludes: files,
      linkerConfig: cfg,
    });
  if (result && !result.ok) throw Error("scene3d build failed: " + result.log);
  const info = { platform, ...metadata };
  const rom = "scene." + ext;
  await mkdir(path.dirname(outputDir), { recursive: true });
  await mkdir(outputDir);
  const layout = platform === "atari7800" && sceneMode !== "walk" ? "scene-souper.cfg" : layouts[platform];
  if (sceneMode === "ridge") {
    const { exportRidgeSources } = await import("./ridge/export.js");
    await exportRidgeSources(outputDir, metadata.ridgeVariant ?? platform, layout, terrain);
    info.generator = ".ridge/bake.js";
  }
  if (sceneMode === "flight") {
    const { exportFlight } = await import("./flight/export.js");
    await exportFlight(outputDir, platform, options);
    info.generator = ".flight/bake.mjs";
  }
  if (sceneMode === "sprint") {
    await exportSprint(outputDir, raceId, layout);
    info.generator = ".sprint/bake.js";
  }
  if (platform === "nes" && ["walk", "ridge", "sprint"].includes(sceneMode))
    info.inspector = path.join(outputDir, "inspector.html");
  const exports = {
    ...files,
    ...(sources ?? { [cfg ? "main.s" : "main.asm"]: asm }),
    ...(cfg ? { [layout]: cfg } : {}),
    ...(sceneMode === "turntable" && !input
      ? { "THREE-LICENSE.txt": await readFile(new URL("./THREE-LICENSE.txt", import.meta.url)) }
      : {}),
    ...(banks ? { [sceneMode + ".banks"]: banks } : {}),
    "scene.json": JSON.stringify(info, null, 2),
  };
  for (const [name, data] of Object.entries(exports)) {
    await writeFile(path.join(outputDir, name), data, { flag: "wx" });
  }
  const build = { platform, output: "project", path: outputDir, language };
  if (!result) {
    const { compileProject } = await import("../mcp/tools/toolchain.js");
    ({ result } = await compileProject(build));
    if (!result.ok) throw Error("scene3d build failed: " + result.log?.slice(-1400));
  }
  await writeFile(path.join(outputDir, rom), result.binary, { flag: "wx" });
  if (info.inspector) {
    const { inspectorHTML } = await import("./inspector.js");
    await writeFile(info.inspector, await inspectorHTML(result.binary, sceneMode), { flag: "wx" });
  }
  const model = metadata.ridgeVariant === "msx2" ? "MSX2" : "MSX";
  return {
    ...info,
    loadMedia: {
      platform,
      path: path.join(outputDir, rom),
      ...(platform === "msx" ? { coreOptions: { bluemsx_msxtype: model + " - C-BIOS" } } : {}),
    },
    build,
  };
}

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

export async function compileScene({
  platform,
  outputDir,
  path: input,
  views = platform === "atari7800" ? 8 : 32,
}) {
  if (
    !Object.hasOwn(targets, platform) ||
    !outputDir ||
    !path.isAbsolute(outputDir) ||
    ![8, 16, 32].includes(views)
  )
    throw Error(
      "scene3d needs atari7800, nes, c64, gbc or snes, a new absolute outputDir and 8, 16 or 32 views",
    );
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
  const { files, patterns, asm, cfg } = project;
  const result = await buildForPlatform({
    platform,
    language: "asm",
    source: asm,
    binaryIncludes: files,
    linkerConfig: cfg,
  });
  if (!result.ok) throw Error("scene3d build failed: " + result.log);
  const info = {
    platform,
    views,
    ...(patterns != null ? { patterns } : {}),
    triangles: mesh.length,
    spots: scene.spots,
    controls:
      platform === "atari7800"
        ? "Joystick moves, A/B orbit, press both to reset. Collect all three lights."
        : platform === "c64"
          ? "Joystick moves, fire + left/right orbit, fire + down resets. Collect all three lights."
          : "D-pad moves, A/B orbit, Start resets. Collect all three lights.",
  };
  await mkdir(path.dirname(outputDir), { recursive: true });
  await mkdir(outputDir);
  for (const [name, data] of Object.entries({
    ...files,
    [cfg ? "main.s" : "main.asm"]: asm,
    ...(cfg
      ? {
          [platform === "atari7800"
            ? "scene-supergame.cfg"
            : platform === "nes"
              ? "scene-mmc5.cfg"
              : "scene-easyflash.cfg"]: cfg,
        }
      : {}),
    ["scene." + ext]: result.binary,
    "scene.json": JSON.stringify(info, null, 2),
  })) {
    await writeFile(path.join(outputDir, name), data, { flag: "wx" });
  }
  return {
    ...info,
    loadMedia: { platform, path: path.join(outputDir, "scene." + ext) },
    build: { platform, output: "project", path: outputDir, language: "asm" },
  };
}

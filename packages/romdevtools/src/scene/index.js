import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildForPlatform } from "../toolchains/index.js";
import { loadGlb } from "./glb.js";
import { island } from "./island.js";
import { bake } from "./bake.js";
import { nesAssets, runtime } from "./nes.js";

export async function compileScene({ platform, outputDir, path: input, views = 32 }) {
  if (platform !== "nes" || !outputDir || !path.isAbsolute(outputDir) || ![8, 16, 32].includes(views))
    throw Error("scene3d needs platform nes, a new absolute outputDir and 8, 16 or 32 views");
  const mesh = input ? await loadGlb(input) : island();
  const scene = bake(mesh, views);
  const { files, patterns } = nesAssets(scene, !input);
  const { asm, cfg } = runtime(scene, await readFile(new URL("./pilot.s", import.meta.url), "utf8"));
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
    patterns,
    triangles: mesh.length,
    spots: scene.spots,
    controls: "D-pad moves, A/B orbit, Start resets. Collect all three lights.",
  };
  await mkdir(path.dirname(outputDir), { recursive: true });
  await mkdir(outputDir);
  for (const [name, data] of Object.entries({
    ...files,
    "main.s": asm,
    "scene-mmc5.cfg": cfg,
    "scene.nes": result.binary,
    "scene.json": JSON.stringify(info, null, 2),
  })) {
    await writeFile(path.join(outputDir, name), data, { flag: "wx" });
  }
  return {
    ...info,
    loadMedia: { platform, path: path.join(outputDir, "scene.nes") },
    build: { platform, output: "project", path: outputDir },
  };
}

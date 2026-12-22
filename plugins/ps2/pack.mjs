import { starters } from "./starters.mjs";
import { stageSources } from "./sources.mjs";
import { execFileSync } from "node:child_process";
import { cp, copyFile, readFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

if (process.argv.length !== 3) throw Error("Usage: node plugins/ps2/pack.mjs PLAY_BUILD_DIR");
const work = path.resolve(process.argv[2]);
const here = fileURLToPath(new URL(".", import.meta.url));
const stage = await mkdtemp(path.join(work, "stage-"));
const pkg = { name: "romdev-plugin-ps2", version: "0.4.1", type: "module",
  description: "Experimental PlayStation 2 homebrew for romdev with Play! and seven C games",
  license: "SEE LICENSE IN LICENSE",
  repository: { type: "git", url: "git+https://github.com/monteslu/romdev.git", directory: "plugins/ps2" },
  publishConfig: { access: "public" },
  romdev: { api: 1, platform: "ps2" } };
async function copy(src, dest) {
  const target = path.join(stage, dest);
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(src, target);
}
try {
  await writeFile(path.join(stage, "package.json"), JSON.stringify(pkg));
  await copy(path.join(here, "build.mjs"), "build.mjs");
  await copy(path.join(here, "prism.c"), "examples/ps2/prism.c");
  await copy(path.join(here, "orbit.c"), "examples/ps2/orbit.c");
  await copy(path.join(here, "MENTAL_MODEL.md"), "src/platforms/ps2/MENTAL_MODEL.md");
  await copy(path.join(here, "TROUBLESHOOTING.md"), "src/platforms/ps2/TROUBLESHOOTING.md");
  await copy(path.join(here, "README.md"), "README.md");
  const games = {};
  await copy(path.join(here, "arcade.h"), "src/platforms/ps2/lib/arcade.h");
  for (const [id, describe] of Object.entries(starters)) {
    await copy(path.join(here, id + ".c"), "examples/ps2/" + id + ".c");
    games[id] = { main: id + ".c", describe, runtime: [{ src: "lib/arcade.h", dst: "arcade.h" }] };
  }
  const previous = process.env.PS2_RUNTIME_DIR;
  if (previous) {
    await cp(path.join(previous, "source"), path.join(stage, "source"), { recursive: true });
    await copy(path.join(previous, "LICENSE"), "LICENSE");
  } else {
    await stageSources(work, stage, here, copy);
  }
  for (const ext of ["js", "wasm"]) {
    const f = "playprobe_libretro." + ext;
    await copy(previous ? path.join(previous, "wasm", f) : path.join(work, "build/Source/ui_js", f), "wasm/" + f);
  }
  if (!WebAssembly.validate(await readFile(path.join(stage, "wasm/playprobe_libretro.wasm")))) {
    throw Error("Invalid Play! WebAssembly payload");
  }
  const [out] = JSON.parse(execFileSync("npm", ["pack", "--json", "--ignore-scripts",
    "--pack-destination", work], { cwd: stage, encoding: "utf8" }));
  const entry = { ...pkg.romdev, displayName: "PS2 experimental GS and SPU2",
    pkg: pkg.name, version: pkg.version, archive: path.join(work, out.filename),
    integrity: out.integrity, coreName: "playprobe", language: "c", extension: ".elf",
    toolchain: "ee-probe",
    templates: {
      default: { main: "orbit.c", describe: "Orbit Run. Dodge rocks and chain gold pickups with stereo SPU2 cues." },
      ...games,
      prism: { main: "prism.c", describe: "Prism Relay. Pilot a 3D racer through twelve rotating hoops with GS textures and SPU2 music." },
    },
  };
  await writeFile(path.join(work, "catalog.json"), JSON.stringify([entry], null, 2));
  console.log(out.filename, out.size, out.integrity);
} finally {
  await rm(stage, { recursive: true, force: true });
}

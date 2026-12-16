// Stage the approved local test artifact. No registry or workspace changes.
import { execFileSync } from "node:child_process";
import { copyFile, readFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

if (process.argv.length !== 3) throw Error("Usage: node plugins/ps2/pack.mjs PLAY_BUILD_DIR");
const work = path.resolve(process.argv[2]);
const here = fileURLToPath(new URL(".", import.meta.url));
const packages = path.resolve(here, "../../packages");
const compiler = path.dirname(fileURLToPath(import.meta.resolve("romdev-toolchain-mips-gcc")));
const stage = await mkdtemp(path.join(work, "stage-"));
const pkg = { name: "romdev-ps2-probe", version: "0.3.2", type: "module", private: true,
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
  await copy(path.join(work, "Play/License.txt"), "Play-LICENSE.txt");
  for (const ext of ["js", "wasm"]) {
    const f = "playprobe_libretro." + ext;
    await copy(path.join(work, "build/Source/ui_js", f), "wasm/" + f);
  }
  for (const file of ["common/gcc-toolchain.js", "common/io.js", "common/wasm-tool.js",
    "_worker/pool.js", "_worker/run.js", "_worker/wasm-worker.js"]) {
    await copy(path.join(packages, "romdevtools/src/toolchains", file), "toolchains/" + file);
  }
  for (const tool of ["cc1", "mips-elf-as", "mips-elf-ld"]) {
    for (const ext of ["mjs", "wasm"]) {
      const f = tool + "." + ext;
      await copy(path.join(compiler, "wasm", f), "wasm/" + f);
    }
  }
  for (const tool of ["playprobe_libretro", "cc1", "mips-elf-as", "mips-elf-ld"]) {
    const wasm = path.join(stage, "wasm", tool + ".wasm");
    if (!WebAssembly.validate(await readFile(wasm))) throw Error("Invalid PS2 payload " + tool + ".wasm");
  }
  const [out] = JSON.parse(execFileSync("npm", ["pack", "--json", "--ignore-scripts",
    "--pack-destination", work], { cwd: stage, encoding: "utf8" }));
  const entry = { ...pkg.romdev, displayName: "PS2 experimental GS and SPU2",
    pkg: pkg.name, version: pkg.version, archive: path.join(work, out.filename),
    integrity: out.integrity, coreName: "playprobe", language: "c", extension: ".elf",
    toolchain: "ee-probe",
    templates: {
      default: { main: "orbit.c", describe: "Orbit Run. Dodge rocks and chain gold pickups with stereo SPU2 cues." },
      prism: { main: "prism.c", describe: "Prism Relay. Pilot a 3D racer through twelve rotating hoops with GS textures and SPU2 music." },
    },
  };
  await writeFile(path.join(work, "ps2-catalog.json"), JSON.stringify([entry], null, 2));
  console.log(out.filename, out.size, out.integrity);
} finally {
  await rm(stage, { recursive: true, force: true });
}

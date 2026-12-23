// Build the npm release and its offline verification catalog.
import { cp, stat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { c } from "tar";

if (process.argv.length !== 4) throw new Error("usage: node pack.mjs CORE_OUTPUT_DIR DESTINATION");
const core = path.resolve(process.argv[2]);
const out = path.resolve(process.argv[3]);
const here = import.meta.dirname;
const checkout = path.resolve(process.env.ROMDEV_BUILD_DIR ?? path.join(here,"../../build"),"ppsspp");
const name = "romdev-platform-psp";
const version = "0.3.2";
const archive = path.join(out, name + "-" + version + ".tgz");
// The unpacked preview keeps its core under wasm/. This also lets an
// operator update the examples without rebuilding PPSSPP.
const isFile = file => stat(file).then(info => info.isFile(), () => false);
const coreDir = await isFile(path.join(core, "ppsspp_libretro.js")) ? core : path.join(core, "wasm");
for (const file of ["ppsspp_libretro.js", "ppsspp_libretro.wasm"]) {
  if (!await isFile(path.join(coreDir, file))) throw Error("Missing " + file + ". Supply the PSP core output or an unpacked PSP package directory.");
}
if (!await isFile(path.join(core, "assets/PPSSPP/compat.ini"))) throw Error("Missing assets/PPSSPP/compat.ini in the PSP core directory.");
await mkdir(out, { recursive:true });
const stage = await mkdtemp(path.join(out, ".stage-"));
const pkg = path.join(stage, "package");
const copy = (src, dest) => cp(src, path.join(pkg, dest), { recursive:true });
try {
  await mkdir(pkg);
  await writeFile(path.join(pkg, "package.json"), JSON.stringify({
    name, version, type:"module", license:"GPL-2.0-or-later",
    description:"PSP homebrew for romdev with a PPSSPP WASM core and six C starters",
    repository:{type:"git",url:"git+https://github.com/monteslu/romdev.git",directory:"packages/romdevtools/scripts/psp"}, romdev:{ api:1, platform:"psp" },
  }));
  for (const ext of ["js", "wasm"]) {
    const file = "ppsspp_libretro." + ext;
    await copy(path.join(coreDir, file), "wasm/" + file);
  }
  await copy(path.join(core, "assets/PPSSPP/compat.ini"), "assets/PPSSPP/compat.ini");
  await copy(path.join(here, "../../../../LICENSE"), "LICENSE.romdev");
  for (const file of ["NOTICE", "LICENSE.emscripten"]) await copy(path.join(here,file),file);
  await copy(path.join(here, "../build-ppsspp.sh"), "source/build-ppsspp.sh");
  await copy(path.join(here, "teq.patch"), "source/psp/teq.patch");
  await copy(path.join(here, "../patches/ppsspp"), "source/patches/ppsspp");
  // A refresh of the examples can reuse a verified source/core pair from 0.3.2.
  const sources = "source/ppsspp.tar.gz";
  if (await isFile(path.join(core,sources))) {
    for (const [file,digest] of [
      [sources,"d6d451d27cd4ae1aa26209e13ab6d4b654d8a6a00714d32ce2868be4ef12a0b1"],
      ["wasm/ppsspp_libretro.wasm","2655edcd55990231b9e84eb2bbaaba64083b07b8887123aa52a2e90f5472571c"],
      ["wasm/ppsspp_libretro.js","eaced44354bf29e1d2bdd32d39b6e8c68df2e1f3c664d3117dc7af1c7ff07197"],
    ]) {
      if (createHash("sha256").update(await readFile(path.join(core,file))).digest("hex") !== digest)
        throw Error("Unrecognized source/core pair. Pack a fresh core from the pinned checkout.");
    }
    await copy(path.join(core,sources),sources);
    await copy(path.join(core,"LICENSE.TXT"),"LICENSE.TXT");
  } else {
    await copy(path.join(checkout,"LICENSE.TXT"),"LICENSE.TXT");
    execFileSync("bash",[path.join(here,"source.sh"), checkout, path.join(pkg,sources)],{stdio:"inherit"});
  }
  await copy(path.join(here, "README.md"), "README.md");
  await copy(path.join(here, "build.mjs"), "build.mjs");
  await copy(path.join(here, "imports.s"), "imports.s");
  const arcade = {
    platformer:"Ember Ascent, climb floating platforms and light five lanterns before nightfall",
    shmup:"Abyss Patrol, collect waves of neon jellyfish with sonar, streaks and burst power",
    sports:"Coral Cup, beach volleyball against a computer opponent with jumps and spikes",
    puzzle:"Orbit Lock, solve six cross-toggle constellations with undo",
  };
  await copy(path.join(here,"arcade.h"), "src/platforms/psp/arcade.h");
  const entries = {};
  for (const [id,describe] of Object.entries(arcade)) {
    const main = id + ".c";
    await copy(path.join(here,main), "examples/psp/" + main);
    entries[id] = { main, describe, runtime:[{src:"arcade.h",dst:"arcade.h"}] };
  }
  await copy(path.join(here, "sunset.c"), "examples/psp/sunset.c");
  await copy(path.join(here, "ridge.c"), "examples/psp/ridge.c");
  await copy(path.join(here, "display.s"), "examples/psp/display.s");
  await copy(path.join(here, "MENTAL_MODEL.md"), "src/platforms/psp/MENTAL_MODEL.md");
  await copy(path.join(here, "TROUBLESHOOTING.md"), "src/platforms/psp/TROUBLESHOOTING.md");
  await c({ cwd:stage, file:archive, gzip:true, portable:true, noMtime:true }, ["package"]);
  const integrity = "sha512-" + createHash("sha512").update(await readFile(archive)).digest("base64");
  const catalog = [{
    platform:"psp", displayName:"Sony PSP (experimental)", pkg:name, version, api:1, archive, integrity,
    coreName:"ppsspp", proxied:true, hwRender:true, systemDir:"assets",
    coreOptions:{ ppsspp_cpu_core:"IR Interpreter", ppsspp_cropto16x9:"disabled" },
    extension:".elf", language:"c", toolchain:"psp-allegrex",
    templates:{ ...entries, racing:{ main:"ridge.c", describe:"Azure Ridge, textured PSP GE racing with clean-pass boost refills and time trials" }, default:{ main:"sunset.c", describe:"Sunset Rush, a neon brick breaker with paddle spin, energy wings and combos" } },
  }];
  const file = path.join(out, "catalog.json");
  await writeFile(file, JSON.stringify(catalog, null, 2) + "\n");
  console.log(file);
} finally {
  await rm(stage, { recursive:true, force:true });
}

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
const version = "0.1.0";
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
    description:"PSP homebrew for romdev with a PPSSPP WASM core and two C starters",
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
  await copy(path.join(here, "../patches/ppsspp"), "source/patches/ppsspp");
  await copy(path.join(checkout,"LICENSE.TXT"),"LICENSE.TXT");
  execFileSync("bash",[path.join(here,"source.sh"), checkout, path.join(pkg,"source/ppsspp.tar.gz")],{stdio:"inherit"});
  await copy(path.join(here, "README.md"), "README.md");
  await copy(path.join(here, "build.mjs"), "build.mjs");
  await copy(path.join(here, "imports.s"), "imports.s");
  await copy(path.join(here, "sunset.c"), "examples/psp/sunset.c");
  await copy(path.join(here, "ridge.c"), "examples/psp/ridge.c");
  await copy(path.join(here, "display.s"), "examples/psp/display.s");
  await copy(path.join(here, "MENTAL_MODEL.md"), "src/platforms/psp/MENTAL_MODEL.md");
  await c({ cwd:stage, file:archive, gzip:true, portable:true, noMtime:true }, ["package"]);
  const integrity = "sha512-" + createHash("sha512").update(await readFile(archive)).digest("base64");
  const catalog = [{
    platform:"psp", displayName:"Sony PSP (experimental)", pkg:name, version, api:1, archive, integrity,
    coreName:"ppsspp", proxied:true, hwRender:true, systemDir:"assets",
    coreOptions:{ ppsspp_cpu_core:"IR Interpreter", ppsspp_cropto16x9:"disabled" },
    extension:".elf", language:"c", toolchain:"psp-allegrex",
    templates:{ racing:{ main:"ridge.c", describe:"Azure Ridge, textured PSP GE racing with clean-pass boost refills and time trials" }, default:{ main:"sunset.c", describe:"Sunset Rush, a neon brick breaker with paddle spin, energy wings and combos" } },
  }];
  const file = path.join(out, "catalog.json");
  await writeFile(file, JSON.stringify(catalog, null, 2) + "\n");
  console.log(file);
} finally {
  await rm(stage, { recursive:true, force:true });
}

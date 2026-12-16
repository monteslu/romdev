// Include the actual source files compiled into this build. The recipe also
// pins the full upstream trees, including their CMake configuration.
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export async function stageSources(work, stage, here, copy) {
  const play = path.join(work, "Play");
  for (const file of ["build-core.sh", "prepare.mjs", "Bridge.cpp", "SoftwareGs.h",
    "SpuMailbox.h", "InverseDct.cpp"]) {
    await copy(path.join(here, file), "source/" + file);
  }
  const deps = execFileSync("ninja", ["-t", "deps"], {
    cwd: path.join(work, "build"), encoding: "utf8", maxBuffer: 32 * 1024 * 1024,
  });
  const files = new Set(deps.split("\n").map(line => line.trim()).filter(f => f.startsWith(play + path.sep)));
  for (const required of ["Source/ui_js/Bridge.cpp", "Source/PS2VM.cpp", "deps/Framework/src/idct/IEEE1180.cpp"]) {
    if (!files.has(path.join(play, required))) throw Error("Missing build dependency " + required);
  }
  for (const file of files) {
    const name = path.relative(play, file);
    if (name.startsWith("..")) throw Error("Unexpected dependency " + name);
    await copy(file, "source/Play/" + name);
  }

  const sdk = path.dirname(execFileSync("which", ["emcc"], {encoding: "utf8"}).trim());
  const notices = [
    "romdev PlayStation 2 homebrew plugin",
    "romdev additions and original games (MIT)",
    (await readFile(path.join(here, "../../LICENSE"), "utf8")).split("\n---")[0],
    "Upstream components. See source/build-core.sh for revisions and source/prepare.mjs for changes.",
  ];
  for (const file of [
    "License.txt", "deps/Framework/License.txt", "deps/CodeGen/License.txt",
    "deps/Nuanceur/License.txt", "deps/libchdr/LICENSE.txt",
    "deps/libchdr/deps/lzma-24.05/LICENSE", "deps/Dependencies/xxHash/LICENSE",
    "deps/Dependencies/zstd/LICENSE", "deps/Dependencies/ghc_filesystem/LICENSE",
    "deps/Dependencies/nlohmann_json/LICENSE.MIT",
  ]) notices.push("Play/" + file, await readFile(path.join(play, file), "utf8"));
  for (const file of ["Source/ui_libretro/ext/libretro.h", "deps/libchdr/src/libchdr_chd.c"]) {
    const text = await readFile(path.join(play, file), "utf8");
    notices.push("Play/" + file, text.slice(0, text.indexOf("*/") + 2));
  }
  const flac = await readFile(path.join(play, "deps/libchdr/include/dr_libs/dr_flac.h"), "utf8");
  notices.push("dr_flac", flac.slice(flac.lastIndexOf("ALTERNATIVE 2")));
  for (const file of [
    "LICENSE", "system/lib/libc/musl/COPYRIGHT", "system/lib/libcxx/LICENSE.TXT",
    "system/lib/libcxxabi/LICENSE.TXT", "system/lib/compiler-rt/LICENSE.TXT",
    "system/lib/llvm-libc/LICENSE.TXT", "cache/ports/bzip2/bzip2-1.0.6/LICENSE",
    "cache/ports/zlib/zlib-1.3.1/LICENSE",
  ]) notices.push("Emscripten 4.0.18/" + file, await readFile(path.join(sdk, file), "utf8"));
  await writeFile(path.join(stage, "LICENSE"), notices.map(s => s.trim()).join("\n\n") + "\n");
}

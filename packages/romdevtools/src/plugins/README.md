# Platform plugins

Use `platform({op:"list"})` and `examples({op:"list", platform:"tiny8"})` to discover approved platforms and starters without downloading anything. Here and below, `tiny8` is a test platform.

The first build, media load, guide read or example fork for a plugin installs the pinned release and continues the same request. Use `platform({op:"resolve", platform:"tiny8"})` to prefetch it. The same romdev server and viewer handle play, input and screenshots. CPU-specific debugging support requires separate integration.

Check `plugin.status` from `platform({op:"list",platform:"tiny8"})` before prefetching. The values `ready`, `local` and `registry` indicate a cached release, a local archive or a registry download. For `offline` or `archive-unavailable`, follow the returned remedy and retry. Discovery never downloads an archive.

## From discovery to a game

All 29 game platforms offer `platformer`, `shmup`, `puzzle`, `sports` and `racing`. Combine a platform ID with a genre to fork a starter, such as `dos/racing`, `psp/shmup`, `ps2/puzzle`, `nds/sports` or `saturn/racing`.

romdev includes 19 platforms in the base installation. Dreamcast starters, guides and debugging tools are always visible. Its first build fetches SuperH GCC. Running a game or calling `platform({op:"resolve",platform:"dreamcast"})` caches both the compiler and Flycast for offline use.

DOS (`dos`), PSP (`psp`), PlayStation 2 (`ps2`), Nintendo DS (`nds`), Sega Saturn (`saturn`), Amiga 500 (`amiga`), Macintosh II (`mac`), Atari 5200 (`atari5200`) and Atari 8-bit computers (`atari800`) are on-demand plugins. They appear in discovery immediately. The first fork, build, guide read or media load downloads and verifies the pinned package. Use `platform({op:"resolve",platform:"dos"})` to prefetch for offline work. No separate compiler, emulator or debugger installation is needed.

For Atari 8-bit computers, fork `atari800/platformer` or another genre. Build a 16 KiB `.car` with ca65. Allow 240 frames for boot, then use the D-pad and B for fire. The default machine is an NTSC 800XL. Load `.xex` programs or bootable `.atr` disks with their original extensions.

For Atari 5200, fork `atari5200/platformer` for Sunspire or another genre. The ca65 project builds a 32 KiB `.a52` cartridge. Allow 180 frames for startup. Move with the D-pad and use A for Fire 1. Read `system_ram` at $82–$84 for score, lives and mode (1 playing, 2 lost, 3 won). Release and press A to restart after a win or loss.

A single-platform query gives the starter IDs and languages before downloading anything. Pick the closest starter and use the returned arguments directly. A DOS C project can start with Comet Run.

```js
const {plugin} = await platform({op:"list", platform:"dos", slim:true});
if (!plugin.installOnUse) throw Error(plugin.remedy);
const list = await examples(plugin.examples);
const game = await examples({...list.fork, example:"dos/comet", name:"Orbit", path:"/absolute/path/to/Orbit"});
await build(game.build);      // Compile, run and capture.
await build(game.exportRom);  // Write romdev-export.com in the project.
```

The same calls work with the IDs returned for PSP, PS2, DS, Saturn, Amiga 500, Macintosh II, Atari 5200 and Atari 8-bit computers. For a hardware-rendered game, run on a server with the appropriate GPU resources. Use `exportRom` alone to compile without opening the emulator. The plugin fields returned by `platform({op:"resolve",platform})` include the same starter list after installation.

For an example with rule checks, request `dos/catch_game`. The tools package supplies the catch logic and the DOS plugin supplies the runtime. No separate plugin upgrade is needed. Run `build(game.testGameplay)` on the fork and check `review.passed`. After choosing an explicit export path, pass that same `outputPath` to `build({...game.verifyDelivery,outputPath})`.

## Server configuration

- The server reads `official.json` and an optional absolute `ROMDEV_PLUGIN_CATALOG` JSON file at startup. Restart after changing the catalog. Installing a listed release needs no restart. An explicit local archive can override an official platform for testing. Remove that row to return to the public pin. Duplicate operator entries are rejected.
- The cache defaults to `~/.romdev/plugins`. Set `ROMDEV_PLUGIN_DIR` to an absolute directory to relocate it. Keep the cache and catalog writable only by trusted users.
- Set `ROMDEV_PLUGIN_OFFLINE=1` to disable registry downloads. Cached releases and explicitly configured local archives still work.
- Treat approval as permission to run code with the server's access. Builders and core loaders run as Node modules without sandboxing. Review packages before approving them. Tool arguments cannot supply package names, versions or URLs.

## Package API 1

Ship the platform SDK and any toolchain components that are specific to that platform. Reuse shared packages through a catalog declaration. The following layout describes a standalone plugin. The installer verifies SHA-512 before extracting regular files and directories. It skips symlinks, dependency resolution and npm lifecycle scripts.

```text
package.json
build.mjs
wasm/fake08_libretro.js
wasm/fake08_libretro.wasm
examples/tiny8/start.p8
src/platforms/tiny8/MENTAL_MODEL.md
src/platforms/tiny8/TROUBLESHOOTING.md
```

Include `"romdev":{"api":1,"platform":"tiny8"}` in package.json. The core must support romdev's libretro WASM host. Use named exports in build.mjs. This sample packs a single text cartridge.

```js
import { readFile } from "node:fs/promises";
import path from "node:path";

export async function readProject(dir) {
  const source = await readFile(path.join(dir, "main.p8"), "utf8");
  return { sources: { "main.p8": source }, includes: {}, binaryIncludes: {} };
}

export function build({ source }) {
  if (!source) return { ok: false, log: "Expected a text cartridge" };
  return { ok: true, binary: Buffer.from(source) };
}
```

A plugin can declare `additionalLanguages` alongside its default `language`. A starter may select one with its own `language` field. DOS plugins exposing the register snapshot ABI can declare `cpuState:"dos-x86"`. With `disassembler:"ndisasm"`, build.mjs must also export `disassemble(bytes, origin)` for 16-bit listings.

PSP and PS2 use the `mips` compiler helpers passed to the builder by romdevtools. A builder can be async. Handle `sources` for multiple input files and return a nonempty Uint8Array on success. Omit `readProject(dir, options)` to use the standard project reader. The fork operation renames the entry point to main with its source extension. Optional template `runtime` entries such as `{"src":"lib/data.dat","dst":"assets/data.dat"}` copy files from the platform guide directory into the project.

Run `npm pack --ignore-scripts --json` in the package directory. Put the resulting absolute archive path and integrity value into a trusted catalog like this one. Match the package name and version exactly. Omit `archive` to fetch the pinned release from the public npm registry.

```json
[
  {
    "api": 1, "platform": "tiny8", "displayName": "Tiny Eight",
    "pkg": "@test/romdev-tiny8", "version": "1.0.0",
    "archive": "/absolute/path/test-romdev-tiny8-1.0.0.tgz",
    "integrity": "REPLACE_WITH_NPM_PACK_INTEGRITY",
    "coreName": "fake08", "extension": ".p8",
    "language": "lua", "toolchain": "tiny-pack",
    "templates": {
      "default": { "main": "start.p8", "describe": "Paint the screen red" }
    }
  }
]
```

Use unique platform and toolchain IDs. The integration test in `test/platform-plugins.test.js` builds a local package and exercises concurrent installation, project creation, ROM export and playback.

## Shared dependencies

A catalog row with `kind:"shared"` pins `pkg`, `version`, npm SHA-512 `integrity` and a nonempty `files` list of required relative paths. Shared packages are leaves. Put `"requires":["romdev-toolchain-sh-gcc"]` on a plugin to reuse the existing official pin. The installer caches each release by package, version and digest. It verifies the archive before extraction, checks required files and never executes lifecycle scripts or follows dependency trees. An operator may supply a local archive for an official shared pin only if its version and integrity match.

The builder receives `dependencies`, a map from declared names to verified package directories. A plugin requiring the SuperH compiler also receives `makeShGccTools({cc1Flags,asFlags,ldFlags,ldScriptName,outputName})`. Keep CPU flags, startup code, linker scripts and runtime libraries specific to each target. The Dreamcast SDK builds little-endian SH-4 code. Saturn uses its own big-endian SH-2 startup and linker script with the same verified compiler package.

For an existing system whose SDK stays built in, an official `kind:"core"` entry with `onDemand:true` selects the exact cached release even when a different version is resolvable through Node. The same `requires` pins apply when prefetching the core.

## Runtime options

A catalog entry can set a package-relative `systemDir` containing firmware or other system assets. The host mirrors it into MEMFS. Use `coreOptions` for string defaults that a caller can override via loadMedia. Both options also apply to build-and-run.

The experimental `proxied` option is for cores with the romdev pthread shim, hardware rendering and MEMFS. Set `hwRender` to true and export PThread so disposal can release the workers. The Node host provides the resolved native-gles and webgl-node URLs as `romdev.proxiedGL` worker environment data.

## Resource limits

Downloads are capped at 512 MiB compressed, 1 GiB expanded and 32,768 archive entries. Only regular files and directories under the npm package root are accepted.

The server supervises plugin host runners from the first request, with a default RSS threshold of 1,536 MiB. Set `ROMDEV_PLUGIN_MAX_RSS_MB` to tune it. The general worker and combined pool thresholds still apply. This is sampled process monitoring. It can overshoot between samples and excludes compiler subprocesses. Use a separate OS memory limit for unverified builds or direct host tests.

## Checking local builds

Set `ROMDEV_PLUGIN_CATALOG` to the absolute path of an approved local catalog with archive paths. From the repository root run `node plugins/check-previews.mjs`. The check uses a temporary cache, disables registry downloads, lists starters before installation, and forks and builds each one through the tool registry. On a worker with the DS package, add `--play-nds` to verify bottom-screen touch and D-pad control after release.

The builder receives an optional second argument with `makeArmGccTools(env, cpu)` for reusing the installed ARM compiler. The DS plugin uses it for ARM7TDMI and ARM946E-S builds.

If your operator catalog changes, refresh saved skills from the restarted server. The skill status check compares the live system list even when the version stays the same.

The [Amiga 500 plugin](../../../../plugins/amiga/README.md) uses `makeM68kGccTools()` from the workspace to build a bootable ADF. Its local catalog test exercises the same plugin install and build path, plus joystick input, scoring, Paula audio and state restoration in PUAE.

The [Macintosh II preview](../../../../plugins/mac/README.md) uses the same 68k compiler with a single CODE segment and a firmware-free Mini vMac WASM loader. It supports monochrome and 8-, 16- and 32-bit color with a subset of QuickDraw. Fork a genre starter such as `mac/puzzle`, or use `mac/default` or `mac/color` to install the pinned Mini vMac package. It runs romdev MacBinary homebrew without a System disk.

The [Atari 8-bit computer plugin](../../../../plugins/atari800/README.md) packages five games, an Atari800 WASM core and a ca65 builder. The builder adds the CART header for standard 8/16 KiB cartridges and banked types 42 and 110.

The [Atari 5200 plugin](../../../../plugins/atari5200/README.md) uses the injected `runCa65` and `runLd65` workers. Its `cpuState:"atari5200-6502"` catalog entry enables reading PC, A, X, Y, SP and P from a5200. After selecting the packaged local catalog, run `node plugins/atari5200/check-supercart.mjs` to build a 512 KiB cartridge and check all sixteen banks. Run `node plugins/atari5200/starters.mjs /tmp/atari5200-games` to play through the five 32 KiB examples.

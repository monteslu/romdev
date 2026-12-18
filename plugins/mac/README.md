# Macintosh II homebrew preview

Night Signal runs compiled 68k code in a patched Mini vMac WASM core. Move with left/right and shoot with b. Hit seven comets before three get through. Release and press b to restart.

This homebrew preview uses a direct loader for the builder’s single-segment MacBinary files and a single-screen Color QuickDraw implementation. It does not boot Mac OS or run MacCraft. Compatibility with hardware and Finder is untested. See [programming notes](MENTAL_MODEL.md) and [troubleshooting](TROUBLESHOOTING.md).

## Playable color games

The five Amiga arcade games also run on Macintosh II. Their Mac versions use a 320 × 200 indexed pixel map, a 256-entry palette and QuickDraw to double the playfield. Each fork includes `main.c`, `arcade.h` and a replay. Use the D-pad and B (Space). Release B and press again to restart after winning or losing.

| Starter | Game | Objective |
|---|---|---|
| `mac/platformer` | Cloud Courier | Run and jump between six islands to reach the flag. |
| `mac/shmup` | Umbra Patrol | Move horizontally and hold B to intercept ten raiders. |
| `mac/puzzle` | Lantern Key | Flip crosses of lanterns with B. Solve three boards in six moves each. |
| `mac/sports` | Breakwater | Move vertically and smash with B. Score five points. |
| `mac/racing` | Copper Pass | Steer through ten gates before time runs out. Hold B to boost. |

## Direct color demo

Fork `mac/color` for Aurora. Move the light with the D-pad and hold B for a warm glow. It runs in 32-bit color. Existing programs still start in monochrome. The [programming notes](MENTAL_MODEL.md) cover 8-bit indexed color, 16-bit RGB555, 32-bit direct pixels, QuickDraw, and packing game assets in `data.bin`. The [guest test](color-test.c) exercises the same device discovery and direct pixel access used by [MacCraft](https://github.com/yocontra/maccraft/blob/main/src/ui/sprite_sheet.c). Applications needing the System 7 window, menu, file, event or resource managers still require a fuller Mac environment.

## Quick start

Start `npx romdevtools` with Node.js 24 or newer. The first fork installs the pinned plugin. Ask a connected agent to run these tool calls with a fresh absolute directory.

```js
const game = await examples({op:"fork", example:"mac/color", name:"Aurora", path:"/tmp/my-aurora"})
await build(game.testGameplay)
await build(game.exportRom)
```

The exported .bin requires the Macintosh II target. Specify `platform:"mac"` when loading it. Use `platform({op:"resolve",platform:"mac"})` to cache the plugin before working offline. See [Ridge](https://github.com/monteslu/retro-3d-ridge#macintosh-ii-preview) for monochrome and 256-color examples.

## Rebuild the plugin from the romdev checkout

With workspace dependencies installed, GNU make and Emscripten 4.0.18 active, run from the repository root.

```sh
work=$(mktemp -d)
git clone https://github.com/libretro/libretro-minivmac.git "$work/src"
git -C "$work/src" checkout babdf7b53d361a7225858b68a8a64efe8b06f5e5
git -C "$work/src" submodule update --init libretro-common
bash plugins/mac/core.sh "$work/src" "$work/core"
node plugins/mac/pack.mjs "$work/core" "$work/plugin"
export ROMDEV_PLUGIN_CATALOG="$work/plugin/catalog.json" ROMDEV_PLUGIN_DIR="$work/cache" ROMDEV_PLUGIN_OFFLINE=1
node plugins/mac/check.mjs "$work/test"
node plugins/mac/starters.mjs "$work/games"
```

Use the same environment when launching the workspace CLI. The archive includes the GPL core sources, license, patch and build script. To rebuild the core from the unpacked archive, pass its directory as the first argument to core.sh.

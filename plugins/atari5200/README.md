# Atari 5200 for romdev

Fork an `atari5200` example in romdev. The five arcade starters include ca65 source, a shared game loop and editable scenery data. Build as `asm`, then load the raw `.a52` cartridge. The plugin runs [libretro/a5200](https://github.com/libretro/a5200) with internal Altirra firmware. The assembler, linker and emulator all run in WASM.

See [the memory and controls guide](MENTAL_MODEL.md) and [troubleshooting](TROUBLESHOOTING.md).

## Rebuilding and testing the plugin

From the romdev checkout with dependencies installed and Emscripten 4.0.18 on PATH, run these commands.

```sh
work=$(mktemp -d)
git clone https://github.com/libretro/a5200.git "$work/src"
bash plugins/atari5200/core.sh "$work/src" "$work/core"
node plugins/atari5200/pack.mjs "$work/core" "$work/plugin"
export ROMDEV_PLUGIN_CATALOG="$work/plugin/catalog.json" ROMDEV_PLUGIN_DIR="$work/cache" ROMDEV_PLUGIN_OFFLINE=1
node plugins/atari5200/starters.mjs "$work/games"
node plugins/atari5200/check-supercart.mjs
```

The package includes the pinned upstream source archive, build script, local patch and license files. You can use the unpacked package directory in place of the Git checkout as the first argument to `core.sh`. The patch links libretro-common into the static core and exposes system RAM and 6502 registers for inspection.

# Atari 8-bit computers

Choose `atari800` for Atari 400/800 and XL/XE computers. The default is an NTSC 800XL with 64 KiB. The plugin includes [Atari800](https://github.com/libretro/libretro-atari800) compiled to WebAssembly with built-in Altirra firmware. The romdev ca65 assembler and ld65 linker build a 16 KiB cartridge with a CART header.

## Play or edit a game

Fork `atari800/platformer` with the examples tool, then run the returned `testGameplay` with build. The first fork installs the plugin. All five games share rules and scenery with the 5200 starters and use a computer-specific kernel for digital input, sound and display. Press B again after winning or losing to restart.

| Example | Controls and goal |
| --- | --- |
| platformer · Sunspire | Run left or right and tap B to jump across five gaps. |
| shmup · Mist Wing | Move under targets and hold B to hit eight before three escape. |
| sports · Moon Volley | Move up or down and hold B on contact to smash. Score three points. |
| puzzle · Firefly Code | Move the cursor and press B to toggle a cross. Light all nine lamps in six moves. |
| racing · Dusk Sprint | Steer through eight gates before missing three. Hold B for turbo. |

Read the [hardware guide](MENTAL_MODEL.md) for machine selection, cartridge formats and controls. See [troubleshooting](TROUBLESHOOTING.md) for boot and display checks.

## Reproduce the plugin

From the romdev checkout with dependencies installed and Emscripten 4.0.18 on PATH, run the following. The archive contains the pinned upstream source, core patch, licenses, five game sources, artwork and guides.

```sh
work=$(mktemp -d)
git clone https://github.com/libretro/libretro-atari800 "$work/src"
bash plugins/atari800/core.sh "$work/src" "$work/core"
node plugins/atari800/pack.mjs "$work/core" "$work/plugin"
export ROMDEV_PLUGIN_CATALOG="$work/plugin/catalog.json" ROMDEV_PLUGIN_DIR="$work/cache" ROMDEV_PLUGIN_OFFLINE=1
node plugins/atari800/check-media.mjs
node plugins/atari800/starters.mjs "$work/games" --video
```

The media checks boot generated test programs and read every switchable bank on both 512 KiB and 1 MiB cartridges. The game tests fork from the package, play to both outcomes, restart, and optionally record winning runs with sound.

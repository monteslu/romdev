# Amiga 500 plugin preview

Build a PAL Amiga disk from freestanding 68000 C or assembly and run it with PUAE. Star Ferry uses four bitplanes, a Copper list, a joystick and Paula sample playback. Move left and right to catch ten stars before missing three. Press fire to restart after a win or loss.

Build the core with Emscripten 4.0.18 from a checkout of [libretro-uae](https://github.com/libretro/libretro-uae) containing the commit pinned in core.sh. The script also accepts the bundled source archive. From this directory run

```sh
./core.sh /path/to/libretro-uae /tmp/amiga-core
node pack.mjs /tmp/amiga-core /tmp/amiga-release
ROMDEV_PLUGIN_CATALOG=/tmp/amiga-release/catalog.json ROMDEV_PLUGIN_DIR=/tmp/amiga-plugins ROMDEV_PLUGIN_OFFLINE=1 node check.mjs "$(mktemp -d)"
```

The offline test uses the workspace compiler and the plugin archive. PUAE runs synchronously in WebAssembly with its built-in AROS fallback. No external firmware needed for this starter. The shipped source archive plus puae.patch reproduce the modified core, with disabled recording and sound board stub signatures corrected for WebAssembly and host sleep disabled for frame stepping. The patch also resets joystick input on state restore.

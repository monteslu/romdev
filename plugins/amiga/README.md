# Amiga 500 for romdev

Fork a starter to install the pinned PUAE plugin automatically. Use `platform({op:"resolve",platform:"amiga"})` to prefetch it for offline use. These boot disks run on the built-in AROS fallback. No separate firmware or host compiler is needed.

```js
const game = await examples({op:"fork",example:"amiga/platformer",name:"Cloud",path:"/absolute/Cloud"})
await build(game.testGameplay)
await cpu({op:"read"})
await build(game.exportRom)
```

The preview allows 850 PAL frames for floppy boot. Use RetroPad port 0, D-pad and B (joystick fire). Press fire again after a win or loss to restart.

| Starter | Game | Controls and objective |
| --- | --- | --- |
| `amiga/default` | Star Ferry | Steer left or right to catch ten stars before missing three. |
| `amiga/platformer` | Cloud Courier | Run left or right and tap fire to jump to the flag. |
| `amiga/shmup` | Umbra Patrol | Steer left or right and hold fire to stop ten raiders. |
| `amiga/puzzle` | Lantern Key | Move the cursor and tap fire to flip a cross. Light the whole board in six moves, three times. |
| `amiga/sports` | Breakwater | Move up or down and hold fire on contact to smash. Score five goals before conceding three. |
| `amiga/racing` | Copper Pass | Steer left or right. Hold fire to boost. Pass ten gates before timeout or three misses. |

Each project exports a bootable 880 KiB ADF. See the memory map in MENTAL_MODEL.md in the installed package or request `platform({op:"doc",platform:"amiga",name:"mental_model"})`. The builder accepts freestanding C and GNU 68000 assembly. The target is a raw floppy boot program with direct hardware access. Workbench applications and filesystem creation are outside this builder.

## Rebuilding the plugin

From the romdev checkout, use Emscripten 4.0.18 and a checkout of [libretro-uae](https://github.com/libretro/libretro-uae) containing the pinned commit. The core script also accepts the source archive included with the package. From this directory run

```sh
./core.sh /path/to/libretro-uae /tmp/amiga-core
node pack.mjs /tmp/amiga-core /tmp/amiga-release
export ROMDEV_PLUGIN_CATALOG=/tmp/amiga-release/catalog.json
export ROMDEV_PLUGIN_DIR="$(mktemp -d)" ROMDEV_PLUGIN_OFFLINE=1
node check.mjs "$(mktemp -d)"
node starters.mjs "$(mktemp -d)"
```

PUAE runs synchronously in WebAssembly. The bundled patch corrects stub signatures, disables host sleep for frame stepping, resets joystick input on restore and exports a 68000 register snapshot. The offline checks use romdev's registered tools.

# romdev-plugin-ps2

This experimental homebrew plugin runs [Play!](https://github.com/jpd002/Play-) in the synchronous romdev host. It boots freestanding EE homebrew, runs to vertical blank, routes the libretro joypad to PADMAN, delivers SPU batches and exposes EE RAM. Orbit Run draws its own scene into a 128×96 framebuffer and uploads it with GIF image transfers. Prism Relay projects 3D geometry on the EE and draws a 320×240 racing scene using GS sprites, shaded triangles and a textured road. Four SPU2 voices play music and gate cues. See [the guest notes](https://github.com/monteslu/romdev/blob/main/plugins/ps2/MENTAL_MODEL.md) for the supported layout.

## Start a game

Use a romdev release that lists `romdev-plugin-ps2` version `0.4.0`. Forking a game installs the verified plugin automatically. The romdev host supplies the MIPS compiler and linker. No separate emulator, BIOS or PS2SDK is required.

```js
const info = await platform({op:"list", platform:"ps2", slim:true});
const game = await examples({op:"fork", example:"ps2/prism", name:"Skyline", path:"/absolute/path/to/Skyline"});
await build(game.build);
await build(game.exportRom);
```

Use `ps2/default` for Orbit Run. Both games use Left and Right to steer and Cross to restart. To prefetch the plugin without making a project, call `platform({op:"resolve", platform:"ps2"})`.

## Arcade starters

All five games draw at 320×240 with the GS and play four SPU2 voices. The games begin on input. Press Cross after an ending to play again. In romdev input, Cross is `b`.

| Example | Game | Controls and goal |
| --- | --- | --- |
| `ps2/platformer` | Ember Peak | Move left or right and jump with Cross. Collect five sparks and bring them back to the flag. |
| `ps2/shmup` | Comet Patrol | Steer with Left and Right, hold Cross to shoot. Stop twelve comets before three reach the colony. |
| `ps2/racing` | Amber Sprint | Hold Cross for thrust and steer through the bends. Beat the cyan ghost to the finish. |
| `ps2/sports` | Frost Rally | Move left and right, serve with Cross and tap Cross before impact for a smash. First to five wins. |
| `ps2/puzzle` | Ion Garden | Move with the D-pad and flip the highlighted positions with Cross. Light each of three boards in ten moves or fewer. |

Edit the fork's `main.c` to change rules, level layout, palette or tempo. The common `arcade.h` supplies controller polling, drawing, fonts and audio. Keep this header beside the source.

## Runtime sources and notices

The npm archive includes the romdev bridge and build scripts in `source/`, the Play! files used by the compiler in `source/Play/` and third-party notices in `LICENSE`. The script `source/build-core.sh` fetches the complete upstream trees at pinned revisions, replaces Framework's reference inverse transform with the included MIT implementation and applies the synchronous host changes in `prepare.mjs`. Run the script with an empty working directory outside the package. The Emscripten runtime and ports come from [emsdk 4.0.18](https://github.com/emscripten-core/emscripten/releases/tag/4.0.18). GCC and binutils are provided separately by romdev.

## Reproduce

From a romdev checkout with dependencies and the built romdev-toolchain-mips-gcc package, use a fresh directory outside the checkout. Building the emulator itself uses an activated Emscripten 4.0.18 SDK with its default cache, CMake, Ninja, curl and tar.

```sh
work="$HOME/.romdev-build/ps2"
bash plugins/ps2/build-core.sh "$work"
node plugins/ps2/pack.mjs "$work"
ROM_DEV_WASM_POOL_SIZE=1 node --experimental-vm-modules plugins/ps2/check.mjs "$work"
ROM_DEV_WASM_POOL_SIZE=1 node --experimental-vm-modules plugins/ps2/check.mjs "$work" prism
node --experimental-vm-modules plugins/ps2/check-starters.mjs "$work"
```

The starter suite forks all five arcade examples into a temporary offline cache and checks their controls, score or position, image changes and stereo audio. For changes limited to the games, the packer accepts `PS2_RUNTIME_DIR` pointing at the extracted package directory of a verified previous PS2 release. It copies its core, corresponding source and notices unchanged.

Each original game check uses an isolated offline plugin cache. It forks a starter, builds and runs it, exports and reloads the ELF, then checks input, EE RAM, pixel values and frame stepping. Both games must deliver unclipped stereo PCM. Orbit must collect two gold pickups without losing a shield and report 30 points. Prism also exercises shaded geometry and texture modulation. The Prism check also misses three gates, restarts and flies a perfect run. The ELF and PNG files remain in the work directory. The archive and `catalog.json` are local build outputs. The checks use that catalog to verify the archive without publishing it.

## Limits

The bridge uses Play!'s WASM code generator and high-level BIOS. It runs the EE, IOP and software GS backend on the calling thread without a browser canvas or GPU. The renderer implements a small PSMCT32 subset with affine UV mapping and no depth buffer. The guest controls Play!'s SPU2 through a plugin-specific IOP mailbox. General rendering, PS2SDK ABI comparison, hardware audio drivers, save states and disc support remain open.

## Compiler regression tests

Run `ROM_DEV_WASM_POOL_SIZE=1 node --test packages/romdevtools/test/plugin-c-units.test.js` from the checkout root. This exercises the bundled ARM and MIPS compilers, shared headers, cross-file calls, duplicate symbols, source diagnostics and the DS ARM7 override. The tests do not require emulator archives.

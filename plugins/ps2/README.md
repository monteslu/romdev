# PS2 experimental plugin

This local experiment tests [Play!](https://github.com/jpd002/Play-) in the synchronous romdev host. It boots freestanding EE homebrew, runs to vertical blank, routes the libretro joypad to PADMAN, delivers SPU batches and exposes EE RAM. Orbit Run draws its own scene into a 128×96 framebuffer and uploads it with GIF image transfers. Prism Relay projects 3D geometry on the EE and draws a 320×240 racing scene using GS sprites, shaded triangles and a textured road. Four SPU2 voices play music and gate cues. See [the guest notes](MENTAL_MODEL.md) for the supported layout.

## Using an approved archive

The operator catalog for this preview is `ps2-catalog.json` version `0.3.2`. Keep the archive at the absolute path recorded in the catalog. Point `ROMDEV_PLUGIN_CATALOG` at the catalog before starting romdev. If several previews are approved, combine their entries into one JSON array.

Use `platform({op:"list",platform:"ps2",slim:true})` to check the active version and installation status. A first fork of `ps2/default` installs the preview. To install before forking, use `platform({op:"resolve",platform:"ps2"})`. The bundled compiler and emulator need no separate SDK. For an offline check from the checkout root, run `ROMDEV_PLUGIN_CATALOG=/absolute/path/ps2-catalog.json node plugins/check-previews.mjs`. If the integrity check fails, restore the matching archive and catalog pair.

## Reproduce

From a romdev checkout with dependencies and the built romdev-toolchain-mips-gcc package, use a fresh directory outside the checkout. Building the emulator itself uses Emscripten 4.0.18, CMake, Ninja, curl and tar. The installed archive carries its game compiler and core.

```sh
work="$HOME/.romdev-build/ps2"
bash plugins/ps2/build-core.sh "$work"
node plugins/ps2/pack.mjs "$work"
ROM_DEV_WASM_POOL_SIZE=1 node --experimental-vm-modules plugins/ps2/check.mjs "$work"
ROM_DEV_WASM_POOL_SIZE=1 node --experimental-vm-modules plugins/ps2/check.mjs "$work" prism
```

Each check uses an isolated offline plugin cache. It forks a starter, builds and runs it, exports and reloads the ELF, then checks input, EE RAM, pixel values and frame stepping. Both games must deliver unclipped stereo PCM. Orbit must collect two gold pickups without losing a shield and report 30 points. Prism also exercises shaded geometry and texture modulation. The Prism check also misses three gates, restarts and flies a perfect run. The ELF and PNG files remain in the work directory. The archive and ps2-catalog.json are local development outputs. To opt in, set ROMDEV_PLUGIN_CATALOG to the absolute catalog path before launching romdev.

## Limits

The bridge uses Play!'s WASM code generator and high-level BIOS. It runs the EE, IOP and software GS backend on the calling thread without a browser canvas or GPU. The renderer implements a small PSMCT32 subset with affine UV mapping and no depth buffer. The guest controls Play!'s SPU2 through a plugin-specific IOP mailbox. General rendering, PS2SDK ABI comparison, hardware audio drivers, save states and disc support remain open. This archive is private and intended for local testing. Review licenses and corresponding-source requirements for Play!, its dependencies and the GNU compiler before distribution.

## Compiler regression tests

Run `ROM_DEV_WASM_POOL_SIZE=1 node --test packages/romdevtools/test/plugin-c-units.test.js` from the checkout root. This exercises the bundled ARM and MIPS compilers, shared headers, cross-file calls, duplicate symbols, source diagnostics and the DS ARM7 override. The tests do not require emulator archives.

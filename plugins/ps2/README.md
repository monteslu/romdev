# PS2 experimental plugin

This local experiment tests [Play!](https://github.com/jpd002/Play-) in the synchronous romdev host. It boots freestanding EE homebrew, runs to vertical blank, routes the libretro joypad to PADMAN, delivers SPU batches and exposes EE RAM. Orbit Run draws its own scene into a 128×96 framebuffer and uploads it with GIF image transfers. It has no music or sound effects. See [the guest notes](MENTAL_MODEL.md) for the supported layout.

## Reproduce

From a romdev checkout with dependencies and the built romdev-toolchain-mips-gcc package, use a fresh directory outside the checkout. Building the emulator itself uses Emscripten 4.0.18, CMake, Ninja, curl and tar. The installed archive carries its game compiler and core.

```sh
work="$HOME/.romdev-build/ps2"
bash plugins/ps2/build-core.sh "$work"
node plugins/ps2/pack.mjs "$work"
ROM_DEV_WASM_POOL_SIZE=1 node --experimental-vm-modules plugins/ps2/check.mjs "$work"
```

The last command uses an isolated offline plugin cache. It forks the starter, builds and runs it, exports and reloads the ELF, checks input, EE RAM, pixel values and frame stepping, then leaves orbit.elf and orbit.png in the work directory. The archive and ps2-catalog.json are local development outputs. To opt in, set ROMDEV_PLUGIN_CATALOG to the absolute catalog path before launching romdev.

## Limits

The bridge uses Play!'s WASM code generator and high-level BIOS. It runs the EE, IOP and GS transfer path on the calling thread. It bypasses the browser canvas and the OpenGL drawing backend. A general renderer, PS2SDK ABI comparison, audio validation with a non-silent guest, save states and disc support remain open. This archive is private and intended for local testing. Review licenses and corresponding-source requirements for Play!, its dependencies and the GNU compiler before distribution.

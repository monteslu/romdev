# DOS for romdev

romdevtools installs the pinned `romdev-plugin-dos` package on first use. Run `platform({op:"resolve",platform:"dos"})` to cache it for offline use. Start a game with `examples({op:"fork",example:"dos/platformer",name:"StarFerry",path:"/absolute/StarFerry"})` and pass the returned `build` arguments to romdev. The emulator and compilers are included.

Skywire is a VGA arcade game assembled with NASM and played in DOSBox-SVN. Move with A/D or Left and Right, catch cyan energy cells to fill the top bar and avoid red plasma. Missing a cell costs one point. Reach 20 points to win. Press A to restart after winning or losing. Select exits to DOS.

The second starter, Aurora, shows how to split a project across files. Fork `dos/plasma` to get a NASM entry point, reusable VGA routines and a binary waveform. Left and Right choose the direction. A toggles pause.

Star Ferry is the C platformer. Fork `dos/platformer` and edit `game.h` to set the title, pickup name, goal (1–5), and whether to return home. Hold Right and Space to jump between the docks, then reverse direction and land at the green flag. Walking off a dock costs a life. Release Space and press it again to retry after a result. Escape returns to DOS.

Comet Run demonstrates the 16-bit Smaller C toolchain. Fork `dos/comet` for C source and a small BIOS, mouse and VGA header. Collect 20 stars with three lives. Hold A/D or the arrow keys to steer, release to stop, or drag with the left mouse button. Space brakes. Hold F1 to inspect steering and braking. The second half speeds up. The PC speaker plays a bass loop, pickup and impact cues and distinct win and loss jingles. Press Space after winning or losing to reset the level, including the starting pattern of hazards. The fill helper clips rectangles at the VGA edges.

This package works with romdev's API 1 plugin catalog. It lives outside npm workspaces to keep the optional runtimes out of the default installation. A game author needs only the approved plugin. To build the plugin itself from a romdev checkout, use a Linux shell with emsdk 4.0.18 activated, Node 24, GNU make, patch, curl and tar.

```sh
cd plugins/dos
npm run build
npm test
node scripts/catalog.mjs "$HOME/.romdev/local-dos"
```

To test a local build instead of the official download, start romdev with ROMDEV_PLUGIN_CATALOG pointing to the printed JSON path. If you have an existing operator catalog, add the generated row to it. Review the release and protect its directory before enabling it. The first build, example fork or media load installs the pinned local archive. See [the platform guide](src/platforms/dos/MENTAL_MODEL.md) for commands.

Build a standalone COM with NASM or one freestanding Smaller C translation unit. The plugin accepts COM and EXE media, copies explicit companion files to a disposable RAM drive, reads x86 registers, and supports keyboard, mouse and controller input through romdev. Tests exercise COM homebrew. Disk images, persistent drives, save states, x86 disassembly and breakpoints remain outside this release. The CPU uses 6000 cycles/ms. The frontend schedules 60 steps per second.

## Source and distribution

The build recipe pins DOSBox-SVN, Smaller C and libretro-common by commit, NASM 3.02 by release and all four by SHA-256. It applies the included adapter patch and romdev's libco-wasm backend. The CPU interpreters must stay outside Binaryen Asyncify instrumentation. They return to the event queue before the host yields, and instrumenting their huge switches can exhaust memory in V8. The four asyncify import warnings during the intermediate link are expected. The final wasm-opt pass resolves them.

DOSBox-SVN is distributed under GPL-2.0-or-later. Include matching complete corresponding source with any binary distribution, including the pinned upstream trees, romdev libco backend, patches and build scripts. The npm archive includes the three upstream source archives and the Smaller C compiler source and license under `source/`. It also includes the libco backend there and the adapter, patches and build scripts under `scripts/`. From the unpacked directory, run `bash scripts/build.sh` with emsdk activated. These source inputs are reused without fetching upstream archives. NASM and Smaller C are BSD-2-Clause. Both notices and the license for NASM’s bundled zlib accompany the generated binaries.

## Arcade games

These four C games include double-buffered VGA graphics, AdLib FM music and Sound Blaster effects. Press Space after a result to replay, or Escape to exit.

| Example | Game | Controls and goal |
|---|---|---|
| dos/shmup | Night Orchard | Move left or right and hold Space to clear four waves. Three escaped drones end the game. |
| dos/racing | Causeway 84 | Steer with Left and Right. Hold Space to brake. Pass twelve rivals before three crashes. |
| dos/puzzle | Lantern Logic | Move with the arrows. Space flips a lamp and its neighbours. Clear five boards in at most twelve moves each. |
| dos/sports | Solar Rally | Move with Up and Down and serve with Space. Aim with the edge of the paddle. First to five wins. |

The package includes NDISASM built from the same NASM source. See the [DOS guide](src/platforms/dos/MENTAL_MODEL.md) for COM and MZ listings and live RAM inspection.

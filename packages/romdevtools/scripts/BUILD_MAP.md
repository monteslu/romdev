# Build map - which recipe builds which package

For the 2D cores and toolchains listed in [browser-glue.mjs](../../../scripts/browser-glue.mjs), keep the Emscripten environments `node,web,worker` enabled. Browser callers supply `wasmBinary` directly. From the repository root, run `node --experimental-vm-modules scripts/check-browser-glue.mjs` to check the built payloads before publication.

The build system is **centralized on purpose**: every upstream pin lives in one
[`versions.json`](./versions.json) (loaded by [`_versions.sh`](./_versions.sh)),
every `build-*.sh` recipe lives here in `scripts/`, and our patches are the only
committed third-party-adjacent source, in [`patches/`](./patches/). None of this
ships - `romdevtools`' `package.json` `files` allowlist excludes `scripts/`, so
patches + recipes are repo-only dev artifacts.

What **does** ship is the built `.wasm`, in the per-platform **binary packages**
(`romdev-core-*`, `romdev-platform-*`, `romdev-analysis*`). Those packages are
pure artifact carriers - a thin `index.js` + a `wasm/` dir. This file is the
missing link between the two: **given a package, find the recipe that builds it;
given a recipe, find what it ships into.**

> Why central, not per-package: one pin file (no 18-way version drift), shared
> primitives built once (bison/flex/emsdk; the m68k toolchain feeds BOTH GBA and
> Genesis), and no build cruft in the published binary packages. See
> [versions.json](./versions.json) header for the reproducibility model.

## Cores → packages

Each core recipe fetches its pinned upstream (`cores.<name>` in versions.json),
applies our patch, builds to WASM, stages into `src/cores/wasm/` (gitignored dev
staging), and copies into the shipping package's `wasm/`.

| Platform(s) | Core | Recipe | Patch | Ships in |
|---|---|---|---|---|
| NES | fceumm | `build-fceumm.sh` | `fceumm-romdev-memory-regions.patch` | `romdev-core-fceumm` |
| GB / GBC | gambatte | `build-gambatte.sh` | `gambatte-romdev-memory-regions.patch` | `romdev-core-gambatte` |
| Genesis / SMS / GG | genesis_plus_gx | `build-genesis-plus-gx.sh` | `genesis-plus-gx-romdev-memory-regions.patch` | `romdev-core-gpgx` |
| Atari 7800 | prosystem | `build-prosystem.sh` | `prosystem-romdev-memory-regions.patch` | `romdev-core-prosystem` |
| Lynx | handy | `build-handy.sh` | `handy-romdev-watchpoint.patch` | `romdev-core-handy` |
| C64 | vice (x64) | `build-vice.sh` | `vice-romdev-memory-regions.patch`, `vice-d64-iec.patch`, `vice-no-embedded-roms.patch` | `romdev-core-vice` |
| PC Engine | geargrafx | `build-geargrafx.sh` | `geargrafx-romdev-memory-regions.patch` | `romdev-core-geargrafx` |
| MSX | bluemsx | `build-bluemsx.sh` | `bluemsx-romdev-memory-regions.patch`, `bluemsx-emscripten-build.patch` | `romdev-core-bluemsx` |
| Atari 2600 | stella2014 | `build-stella2014.sh` | `stella2014-romdev-memory-regions.patch` | `romdev-platform-atari2600` |
| SNES | snes9x | `build-snes9x.sh` | `snes9x-romdev-memory-regions.patch`, `snes9x-ares-chips.patch`, `snes9x-romdev-hle-data.patch` (+ `patches/snes9x/`; links ares's uPD96050 / ARM chips, ISC, fetched by `fetch-ares.sh` with `ares-romdev.patch`, used only with the chip's firmware in the system directory; romdev's SPC700 boot ROM from `spc700-ipl/`; the DSP-1 / DSP-3 / ST010 data ROM tables emptied by `recompile-gen/snes9x-chips/hle-data.mjs` and read from the user's data ROM) | `romdev-platform-snes` |
| SNES (accuracy reference for the firmware coprocessors; `ALT_CORES`, not loadMedia's default) | bsnes | `build-bsnes.sh` | `bsnes-romdev.patch`, `bsnes-romdev-firmware.patch` (+ `patches/bsnes/`: memory regions, firmware, `strip-firmware.mjs` empties the embedded chip data and boot ROMs; `patches/libco-wasm/`: libco on Asyncify; romdev's SPC700 boot ROM from `spc700-ipl/`) | `romdev-core-bsnes` |
| GBA | mgba | `build-mgba.sh` | `mgba-romdev-watchpoint.patch` | `romdev-platform-gba` |

**`romdev-core-*` vs `romdev-platform-*`:** a `core` package is just an emulator
core (often shared - gpgx serves 3 platforms, gambatte 2). A `platform` package
bundles a core **with the dedicated toolchain only that platform uses**, shipped
together because nothing else needs them: `romdev-platform-snes` = snes9x + asar +
tcc816 + wla-dx; `romdev-platform-gba` = mgba + arm-none-eabi-gcc; +
`romdev-platform-atari2600` = stella + dasm. (This split is documented in
`src/cores/registry.js` `CORES[].pkg`, the single source of truth for resolution.)

## Toolchains → packages

Toolchain recipes fetch `toolchains.<name>`, build to WASM, and stage into
`src/toolchains/<name>/wasm/`. ⚠ **Known asymmetry:** unlike the core recipes,
most toolchain recipes do NOT yet copy into their shipping package automatically -
the `romdev-toolchain-*/wasm/` copy is synced separately. (Worth unifying: give
each toolchain recipe the same `PKG_OUT` copy step the core recipes have;
`build-sdcc.sh` and `build-rgbds.sh` have it.)

| Toolchain | Recipe | Ships in |
|---|---|---|
| cc65 (ca65/cc65/ld65/da65) | `build-cc65.sh` | `romdev-toolchain-cc65` |
| SDCC | `build-sdcc.sh` (+ `build-z80-binutils-wasm.sh`), patches `sdcc-sdasgb-32bit-addresses.patch` and `sdcc-emscripten-preamble.patch` | `romdev-toolchain-sdcc` |
| RGBDS | `build-rgbds.sh` | `romdev-toolchain-rgbds` |
| m68k GCC + sjasm (its GNU as also assembles Genesis Motorola-syntax sources, through `src/toolchains/m68k-asm/`) | `build-m68k-wasm-tools.sh`, `build-sjasm.sh` (toolchain built by `build-m68k-toolchain.sh`) | `romdev-toolchain-m68k-gcc` |
| asar (65816) | `build-asar.sh` | `romdev-platform-snes` |
| tcc816, wla-dx | `build-tcc816.sh`, `build-wladx.sh` | `romdev-platform-snes` |
| dasm | `build-dasm.sh` | `romdev-platform-atari2600` |
| sh-elf-gcc for Dreamcast and Saturn | `build-sh-toolchain.sh`, `build-sh-wasm-tools.sh` | `romdev-toolchain-sh-gcc` |
| mips-elf-gcc for N64, PS1, PSP and PS2 | `build-mips-toolchain.sh`, `build-mips-wasm-tools.sh` | `romdev-toolchain-mips-gcc` |
| Cortex-M33 hard-float libgcc | `build-arm-libgcc-v8m.sh` | `romdev-platform-sync32` |
| arm-none-eabi-gcc | `build-arm-wasm-tools.sh` (toolchain by `build-arm-toolchain.sh`) | `romdev-platform-gba` |
| libtonc / libgba / maxmod | `build-libtonc.sh`, `build-libgba.sh`, `build-maxmod.sh` | GBA SDK libs (linked, ship as source/lib) |
| IDO 5.3 / 7.1 (N64 decomp compilers; ido-static-recomp C, patch `ido-static-recomp-wasm.patch`) | `build-ido.sh` | `romdev-toolchain-ido` (private: IDO is proprietary and never published; a checkout builds it locally) |
| armips (N64 decomp RSP microcode assembler; patch `armips-wasm-single-thread.patch`) | `build-armips.sh` | `romdev-toolchain-mips-gcc` |
| KMC gcc 2.7.2 + binutils 2.6 as (N64 decomp gcc projects; patches `kmc-gcc-2.7.2-wasm.patch`, `kmc-binutils-2.6-wasm.patch`, native build replayed with `emcc-replay.mjs`) | `build-decomp-gcc.sh kmc` | `romdev-toolchain-decomp-gcc` |
| EGCS 1.1.2 + binutils 2.9.5 as (N64 iQue builds; patches `egcs-1.1.2-wasm.patch`, `egcs-binutils-2.9.5-wasm.patch`, native build replayed with `emcc-replay.mjs`) | `build-decomp-gcc.sh egcs` | `romdev-toolchain-decomp-gcc` |
| gcc 2.6.3-psx driver + cc1 + cccp (PS1 decomps; driver via psx-gcc-2.6.3-wasm.patch; decompals/old-gcc recipe, generators run under node, everything emcc-built) | `build-decomp-gcc.sh psx` | `romdev-toolchain-decomp-gcc` |
| mips-linux-gnu binutils (N64 decomp as/ld/objcopy/objdump) | `build-mips-linux-binutils-wasm.sh` | `romdev-toolchain-mips-gcc` |
| mips-linux-gnu gcc 14.2 driver/cpp/cc1 (N64 decomp data TUs, `.s`/linker-script cpp; patch `gcc-14-driver-wasm-spawn.patch`; configure probes the WASM binutils through `wasm-tool-shim.mjs`) | `build-mips-linux-gcc-wasm.sh` | `romdev-toolchain-decomp-gcc` |
| slinky-cli, pigment64, crunch64 (Rust, wasm32-unknown-emscripten) + raw-deflate (vanilla zlib) for decomp builds; psx-str (a PS1 decomp project's string encoder, from the pinned project tree; its unit tests run as WASM) | `build-decomp-rust-tools.sh` | `romdev-toolchain-decomp-gcc` |
| psx-disk, psx-assets (Go, GOOS=wasip1, run under node:wasi by `src/decomp/wasi-run.js`; a PS1 decomp project's setup tools from the pinned project tree, built with the pinned official Go toolchain from a copy `src/decomp-go-wasip1/gen-source.mjs` rewrites (WASI support, no game text); their Go tests run as WASM with DECOMP_GO_TEST_TREE) | `build-decomp-go-tools.sh` | `romdev-toolchain-decomp-gcc` |
| rabbitizer 1.16.2 / 1.14.3 / 1.13.0 (MIPS instruction decoder C library, standalone WASM per version + JS binding mirroring the Python module; `--test` runs the upstream C checks and upstream test tables through the binding) | `build-rabbitizer.sh` | `romdev-rabbitizer` |

## Analysis engine → packages

| Component | Recipe | Patch(es) | Ships in |
|---|---|---|---|
| Rizin (CFG / xrefs / functions) | `build-rizin.sh` (+ `rizin-wasm/build.mjs`, `rizin-wasm/plan.json`) | `rizin-romdev-emscripten.patch`, `rizin-libzip-emscripten.patch` | `romdev-analysis` |
| Ghidra decompiler + rz-ghidra + SLEIGH | `build-decompiler.sh` | (rz-ghidra pin; SLEIGH specs pinned in `analysis.sleigh_specs.*`) | `romdev-analysis-decompiler` |

## Shared primitives (build no package directly)

Built once, consumed by the recipes above - they have no satellite package:

- `build-bison.sh`, `build-flex.sh`, `build-mcpp.sh` - host build tools.
- `build-m68k-toolchain.sh`, `build-arm-toolchain.sh` - native cross-toolchains
  the `*-wasm-tools` recipes wrap (newlib patches: `newlib-4.6.0-m68k-*.patch`).
- `build-genesis-libres.sh` - Genesis SGDK resource compiler bits.
- `build-sdcc-native-debug.sh` - a native SDCC for local debugging, not shipped.

## Orchestration

`build-all.sh` covers a subset of the smaller tools. For a game GCC refresh,
use a fresh `ROMDEV_BUILD_DIR` and a bounded `JOBS` value. With Emscripten
active, run these commands from the romdevtools package.

```bash
set -e
for arch in arm m68k mips sh; do
  bash "scripts/build-$arch-toolchain.sh"
  bash "scripts/build-$arch-wasm-tools.sh"
  bash scripts/stage-gcc-runtime.sh "$arch"
done
bash scripts/build-arm-libgcc-v8m.sh
BINUTILS_SRC="$ROMDEV_BUILD_DIR/arm-toolchain/src/binutils-$(node -p 'require("./scripts/versions.json").heavy_toolchains.binutils.version')" bash scripts/build-z80-binutils-wasm.sh
node scripts/build-sdk-seeds.mjs
```

Retest the bundled starters and optional plugins, refresh the SuperH package
integrity in `src/plugins/official.json`, then run `node scripts/binary-manifest.mjs --write`.
The byte-matching decompilation toolchains have independent pins.

Per-recipe usage is in each
script's header. To re-pin an upstream, edit [`versions.json`](./versions.json) -
never a `build-*.sh`. Emscripten itself is pinned in `build-image/Dockerfile`
(WASM isn't bit-reproducible across emcc versions, so an emsdk bump is deliberate).

_This map is hand-maintained; if you add a core/toolchain recipe, add its row._

## On-demand platform packages

The release catalog in `src/plugins/official.json` pins the package version and SHA-512 digest. Each plugin ships separately. Build and test it with its own recipe before updating the catalog. Source inputs and notices accompany the published archives.

| Target | Package | Recipe in the repository |
| --- | --- | --- |
| DOS | romdev-plugin-dos | plugins/dos/README.md |
| PSP | romdev-platform-psp | packages/romdevtools/scripts/psp/README.md |
| PS2 | romdev-plugin-ps2 | plugins/ps2/README.md |
| Nintendo DS | romdev-plugin-nds | plugins/nds/README.md |

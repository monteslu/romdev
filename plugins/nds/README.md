# Nintendo DS preview

Private operator plugin for direct-boot homebrew. Reuses the ARM tools already installed for GBA. The optional package adds melonDS and a small freestanding runtime.

## Using an approved archive

The operator catalog for this preview is `nds.json` version `0.0.1-preview.3`. Keep the archive at the absolute path recorded in the catalog. Point `ROMDEV_PLUGIN_CATALOG` at the catalog before starting romdev. If several previews are approved, combine their entries into one JSON array.

Use `platform({op:"list",platform:"nds",slim:true})` to check the active version and installation status. A first fork of `nds/default` installs the preview. To install before forking, use `platform({op:"resolve",platform:"nds"})`. The bundled compiler and emulator need no separate SDK. For an offline check from the checkout root, run `ROMDEV_PLUGIN_CATALOG=/absolute/path/nds.json node plugins/check-previews.mjs`. If the integrity check fails, restore the matching archive and catalog pair.

## Rebuilding the emulator

Build with Emscripten 4.0.18 from the repository root.

```sh
git clone https://github.com/libretro/melonds.git /tmp/rd-melon
git -C /tmp/rd-melon checkout 4081e8358e66f1ea11879560be6b813dfeaab75a
bash plugins/nds/core.sh /tmp/rd-melon /tmp/rd-nds/wasm
node plugins/nds/pack.mjs /tmp/rd-nds/wasm /tmp/rd-nds
export ROMDEV_PLUGIN_CATALOG=/tmp/rd-nds/nds.json
```

Start romdev with that environment, fork `nds/default`, build to `star.nds` and play. See [the starter guide](MENTAL_MODEL.md) for controls and limitations. To check the built game on a worker, run `node plugins/nds/game-test.mjs star.nds /tmp/rd-nds/wasm`. An optional final directory receives screenshots.

The core uses its built-in FreeBIOS fallback. Keep this archive private pending review of upstream licensing and corresponding-source requirements. This probe targets the software renderer with no JIT, threaded rendering or Wi-Fi. Physical hardware and other emulators are untested.

## Compiler regression tests

Run `ROM_DEV_WASM_POOL_SIZE=1 node --test packages/romdevtools/test/plugin-c-units.test.js` from the checkout root. This exercises the bundled ARM and MIPS compilers, shared headers, cross-file calls, duplicate symbols, source diagnostics and the DS ARM7 override. The tests do not require emulator archives.

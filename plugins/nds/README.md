# Nintendo DS preview

Private operator plugin for direct-boot homebrew. Reuses the ARM tools already installed for GBA. The optional package adds melonDS and a small freestanding runtime. Build with Emscripten 4.0.18 from the repository root.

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

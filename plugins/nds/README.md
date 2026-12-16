# romdev-plugin-nds

Nintendo DS direct-boot homebrew support for romdev. The plugin adds melonDS, a freestanding ARM7 service, and the Starfall example. It reuses romdev’s bundled ARM compiler. No additional SDK, firmware dump or external emulator is needed.

## Making a game

Use `platform({op:"list",platform:"nds",slim:true})` to check the version and installation status. Forking the example installs the approved plugin on demand. To prefetch it, use `platform({op:"resolve",platform:"nds"})`.

```js
examples({op:"fork",example:"nds/default",name:"Starfall",path:"/absolute/star"})
build({output:"run",platform:"nds",path:"/absolute/star",frames:125})
```

Steer with Left and Right or touch the lower screen. Chain four catches to restore a shield. See the starter guide with `platform({op:"doc",platform:"nds",name:"mental_model"})`. This experimental target uses software rendering with no JIT, threaded rendering or Wi-Fi. Physical hardware and other emulators are untested.

## Genre starters

Use the example ID in the fork command. The five genre projects include `arcade.h` with dual-screen rendering, input, music controls and a bitmap font. Edit `main.c` first. After the result, tap or press Start to replay.

| ID | Game | Controls and goal |
| --- | --- | --- |
| nds/platformer | Cloudbound | Steer and jump with A or tap and hold toward the next island. Take all five gems to the gate. |
| nds/shmup | Nova Wasp | Steer and hold A, or drag to shoot. Intercept twelve fighters before three escape. |
| nds/racing | Jet Mile | Tap a lane or press Left or Right to dodge. Pass ten rivals. |
| nds/sports | Reef Rally | Deflect the ball with Left and Right or drag. Score five times before conceding three goals. |
| nds/puzzle | Halo Grid | Tap a lens or use D-pad and A to toggle a cross. Darken four grids. B resets a round. |

## Source and licensing

The npm package contains the complete upstream [libretro/melonds source](https://github.com/libretro/melonds/tree/4081e8358e66f1ea11879560be6b813dfeaab75a) in `source/melonds-source.tar.gz`, including the replacement FreeBIOS assembly and upstream notices. The emulator is distributed under GPL version 3 or later. See `LICENSE` and `licenses/` in the package. Romdev's own plugin code, runtime and starter use the MIT license. The starter ROM does not contain melonDS.

To rebuild the emulator from the unpacked npm package, use Emscripten 4.0.18, GNU Make, Git, Bash, gzip, GNU tar and sha256sum.

```sh
bash source/core.sh source/melonds-source.tar.gz /tmp/rd-nds/wasm
```

The build verifies the archive, extracts it into a clean temporary directory and sets the upstream revision explicitly. The upstream Makefile may print a Git lookup warning outside a checkout. To work on modified sources, unpack them separately and run the make and em++ commands in `core.sh` from that directory.

## Packaging from the romdev repository

```sh
git clone https://github.com/libretro/melonds.git /tmp/rd-melon
bash plugins/nds/core.sh /tmp/rd-melon /tmp/rd-nds/wasm
node plugins/nds/pack.mjs /tmp/rd-nds/wasm /tmp/rd-nds
ROMDEV_PLUGIN_CATALOG=/tmp/rd-nds/catalog.json node plugins/check-previews.mjs --play-nds
node plugins/nds/starter-test.mjs /tmp/rd-nds/catalog.json /tmp/rd-nds/shots
```

Run `ROM_DEV_WASM_POOL_SIZE=1 node --test packages/romdevtools/test/plugin-c-units.test.js` to check the shared compiler pipeline and ARM7 override. To test a built Starfall ROM with the matching core, run `node plugins/nds/game-test.mjs star.nds /tmp/rd-nds/wasm`.

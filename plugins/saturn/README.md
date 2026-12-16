# Sega Saturn for romdev

Fork a starter in romdev. The first fork fetches the pinned `romdev-plugin-saturn` package and the SuperH compiler shared with Dreamcast. To prepare for offline use, call `platform({op:"resolve",platform:"saturn"})` while connected.

```js
const game = await examples({op:"fork",example:"saturn/racing",name:"Sunline",path:"/absolute/Sunline"})
await build(game.build)
await frame({op:"stepAndShot",frames:80,inline:true})
await input({op:"press",button:"start",frames:3})
await build(game.exportRom)
```

| Example | Game | Controls and goal |
| --- | --- | --- |
| `saturn/default` | Neon Pass | Tap left or right to change lanes. Collect twelve gems before losing three shields. |
| `saturn/platformer` | Cloud Reef | Move left or right and jump with A to reach five stars. |
| `saturn/shmup` | Aurora Wing | Steer with the D-pad and hold A to fire. Destroy fifteen foes. |
| `saturn/racing` | Sunline GP | Hold A to accelerate and steer left or right to finish in time. |
| `saturn/puzzle` | Prism Bloom | Move the cursor and tap A to flip a cross. Light all nine tiles on three boards. |
| `saturn/sports` | Polar Cup | Move up or down. Use A to serve or power a shot. First to five wins. |

For the A prompts, press `b` in romdev (Saturn A). Start restarts a finished game.

The builder emits single-track ISO images for Yabause with built-in BIOS emulation and software rendering. The original bootstrap targets this environment. Physical hardware boot and general disc compatibility are unverified. No external BIOS is required.

Read the mental model in a forked project or use `platform({op:"doc",platform:"saturn",name:"mental_model"})`. Inspect registers with `cpu({op:"read"})` or `cpu({op:"read",cpu:"slave"})`. The starters run on the master SH-2. A stopped slave is expected.

## Rebuild and verify the plugin

From the repository root, with Node 24, the workspace dependencies and the existing Emscripten 4.0.18 build environment, run the following. The first argument to core.sh is either a local checkout of [libretro/yabause](https://github.com/libretro/yabause/tree/80f30ebb54f5799b5eab577cef4fffb94c9f5ece) containing that revision or the corresponding source archive from this package. The script verifies the source hash, applies the software renderer and memory changes, and builds with two workers.

```sh
out=$(mktemp -d)
bash plugins/saturn/core.sh /path/to/yabause "$out/core"
node plugins/saturn/pack.mjs "$out/core" "$out/plugin"
export ROMDEV_PLUGIN_CATALOG="$out/plugin/catalog.json"
ROM_DEV_WASM_POOL_SIZE=1 node --experimental-vm-modules plugins/saturn/check.mjs "$out/check" --video
```

For a disconnected run, add `--offline` to the pack command on a machine with a complete, matching compiler workspace. The generated catalog then references a second local archive with the official compiler digest. Set `ROMDEV_PLUGIN_OFFLINE=1` and run `node --experimental-vm-modules plugins/check-previews.mjs` to verify a fresh offline fork and export. Catalog paths are absolute. Regenerate the catalog if the directory moves.

The check uses romdev's tools in process. It forks a new project, exports NeonPass.iso, loads the disc, checks movement, scoring and PCM, measures 3,600 frames, loses, restarts and wins with all three shields. The timing window includes the loss screen. The separate playFps value measures the active winning route without capture. Use a fresh output directory for each run. The optional video uses romdev's MP4 encoder.

Run `node --experimental-vm-modules plugins/saturn/starters.mjs "$out/games"` with the same catalog to test the other five games.

## Source and licenses

The package includes the pinned Yabause sources in yabause-source.tar.gz, YABAUSE-COPYING, EMSCRIPTEN-LICENSE and the complete core.sh build and patch script. The binary uses the SH-2 interpreter and Titan software renderer. The patch uses the pixel index for per-line backscreen colors and exposes both SH-2 register sets and HighWram as system RAM.

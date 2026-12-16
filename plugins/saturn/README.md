# Sega Saturn preview

Neon Pass is a freestanding C arcade game. Start a run, steer with the D-pad, collect twelve gold gems and avoid red crystals. Losing three shields ends the run. Start again from either result screen.

This is a private operator preview. It targets Yabause with its built-in BIOS emulation and software rendering. The original IP bootstrap is specific to this environment. The ISO has no console authentication code and physical hardware boot is unverified. There is no requirement for an external BIOS. CPU register debugging, hardware validation and general disc compatibility are outside the tested scope.

## Build and verify the preview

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

For MCP, set the catalog in the server environment before startup. Choose `examples({op:"fork",example:"saturn/default",path,name:"NeonPass"})`, then pass the returned build arguments to romdev. The compiler is shared with Dreamcast. The Saturn target uses big-endian SH-2 code.

## Source and licenses

The preview includes the pinned Yabause sources in yabause-source.tar.gz, YABAUSE-COPYING, EMSCRIPTEN-LICENSE and the complete core.sh build and patch script. The binary uses the SH-2 interpreter and Titan software renderer. The patch uses the pixel index for per-line backscreen colors and exposes HighWram as system RAM.

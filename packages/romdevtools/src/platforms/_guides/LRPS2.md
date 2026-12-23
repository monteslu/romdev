# Optional PS2 disc replays

The bundled Play! probe handles homebrew ELFs. For an existing Linux LRPS2 setup, the trusted CLI can replay a PS2 ISO through a native libretro core. This opt-in path requires Python 3, an LRPS2 build with the Software (SW) renderer and a matching BIOS. These files are supplied by the operator. No network installation occurs.

Only use trusted cores, discs, requests and states. Native code runs with the caller's privileges outside the WASM sandbox. This command is unavailable over MCP and HTTP. Each run uses a new temporary system and save directory with a private BIOS copy. The worker has a two-minute deadline. Save states may contain game data and should stay private.

```sh
export ROMDEV_LRPS2_CORE=/absolute/path/pcsx2_libretro.so
export ROMDEV_LRPS2_BIOS=/absolute/path/bios.bin
npx romdevtools widescreen lrps2 /absolute/path/request.json
```

Use absolute paths throughout. Start with an original capture. This example sends RetroPad Start, releases it, records three frames, saves the final state and inspects one example EE address. Replace the address with a known candidate.

```json
{
  "path": "/absolute/game.iso",
  "outputDir": "/absolute/first-run",
  "steps": [{"frames":300},{"frames":8,"input":{"ports":[{"start":true}]}},{"frames":292}],
  "checkpoints": [120,300,600],
  "saveState": true,
  "watch": [1048576]
}
```

A fresh output directory is required. With saveState enabled, final.state and words.json reflect the end of the last step. Supply that state for subsequent runs. The same core, BIOS and game revision must be used. Compatible RetroArch RZIP states with a leading MEM block are accepted. If restoration fails, collect a fresh state.

For a comparison, use up to 128 edits, each with a physical EE RAM byte address and unsigned 32-bit before and after words. Use only four-byte aligned locations in the 32 MiB main RAM. The example words represent 4:3 and 16:9 as floats.

```json
{
  "path": "/absolute/game.iso",
  "state": "/absolute/first-run/final.state",
  "outputDir": "/absolute/experiment",
  "edits": [{"address":1048576,"before":1068149419,"after":1071877689}],
  "frames": 60,
  "checkpoints": [10,30,60]
}
```

The worker checks old values before editing, then writes the selected words before each frame. Unexpected changes abort the run. Code that has already been compiled by the emulator may ignore a memory edit. This workflow leaves the ISO untouched.

The comparison repeats the baseline independently, checks for replay divergence and renders the candidate at 16:9 while retaining all rows. Review compare.html and report.json. Use the [widescreen guide](WIDESCREEN.md) for strict HUD and side probes under options. A visual change alone cannot verify a correct camera.

For a blinking or changing HUD, supply `probes:[{frame:96,hud:[...],edges:[...]}]` at the top level. Each probe set must correspond to one requested checkpoint. Measure an active indicator at every strict checkpoint. A pass during a blink only covers the visible indicators. Test the other frames separately.

## Motion regressions and disc builds

Add `"trace":{"hz":60,"fields":[{"name":"speed","address":10485760,"type":"f32"}]}` with your measured address and emulated refresh rate. Use up to 16 uniquely named aligned EE fields of type `u32`, `i32` or `f32`. A trace needs a software image every tick, so start in gameplay. The CLI writes `before-trace.json` and, with edits, `control-trace.json` and `wide-trace.json`. See [disc mods](MOD.md) to compare traces and reuse tested, file-backed edits in an ISO recipe.

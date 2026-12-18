# wasmcart guide

A wasmcart is a game compiled to WebAssembly against the wasmcart ABI, run by romdev's wasmcart host instead of an emulator core. This covers loading, input, GPU carts, the playtest window and cart introspection. Read it with `platform({op:'doc', platform:'guide', name:'wasmcart'})`.

## Loading

```js
loadMedia({platform:'wasmcart', path:'/proj/game.wasc'})   // a .wasc package, a cart directory or a bare .wasm
```

- A cart directory is an unpacked `.wasc` (`manifest.json`, the entry wasm, the `assets/` tree) and loads as it is, so an edit to a script or asset shows on the next `loadMedia` with no packing step. That is the edit loop for the scripted runtimes (Lua, Ruby, Python, JavaScript).

- romdev requires wasmcart ABI v4 or later. Carts built against an older ABI are refused at load with the reason; rebuild them against current wasmcart headers.
- Host-to-cart writes (GL strings, WebGPU messages, text payloads) need the cart to export `wc_alloc` and `wc_free`.
- A cart whose input or clock pointer is zero or misaligned is not written through; the load result and `catalog({op:'status'})` report `abiWarnings`, and `wasm({op:'conformance'})` fails the cart (`input-span-overlap`).
- `deterministicSeed` with `deterministicStepMs` (a whole number such as 16) steps a virtual clock by a fixed step, so a run can be compared frame for frame with a native build that uses a fixed frame time.
- Every GL cart gets its own GL context. Setting `ROMDEV_SHARED_GL=1` in the server's environment restores the older shared context.
- `pack({target:'wasc'})` builds a `.wasc` from a `.wasm` and its assets. The manifest's `version` is `version` if given (semver, else an error), else the source's git checkout: at a clean `v1.4.2` tag `1.4.2`, anywhere else `1.4.2-dev.g<commit>` (`0.0.0-dev.g<commit>` before the first tag); outside git a source manifest's own version, else `0.1.0`. Same rule as `wasmcart-pack` and cartwheel's build. `title` sets the manifest's display name ("Tux Racer"; `name` stays the id, over 64 characters warns).

## Input

- Buttons are mapped by position, as on every libretro core: `input({op:'set', ports:[{a:true}]})` presses the east face button (`WC_BTN_B`), `b` presses south (`WC_BTN_A`). The spatial names `south`, `east`, `west` and `north` are accepted and say what they mean.
- Stick axes from `input({op:'set'})` reach the cart (`axes:{lx, ly, rx, ry, lt, rt}`; sticks -1..1, triggers 0..1). Triggers reach the cart as 0..32767. An axes-only set echoes `requestedAxes`.
- `input({op:'pointer', x, y, left?, right?, id?, active?})` is absolute mouse or touch for carts that declare `FLAG_POINTER`. `id` selects the slot: 0 is the mouse (default), 1 to 9 are touch fingers; several slots at once is a multi-finger gesture. `active:false` releases a slot, as a real host does on touchend. Test with `id:1` or higher: a cart that polls only pointer 0 works with a desktop mouse and ignores every touch on a phone.
- wasmcart's test cart shows everything a cart receives: every pad with all 21 button bits, sticks and triggers, every pointer slot, the wheel and the keyboard, a note per face button (L and R pan it to one channel), and a save checked byte for byte at every start. It ships in the wasmcart package romdev runs on, at `node_modules/wasmcart/testcart/testcart.wasc` (inside romdevtools' own `node_modules`, or the one it was installed into). Load it to check what `input` delivers, or open it in the playtest window to check a real controller; its debug fields (`pad.buttons`, `pad.lt`, `ptr.active`, `audio.tones`, `save.status`, ...) give the same values by name. In the playtest window a controller's Guide and back paddles reach a wasmcart cart as `WC_BTN_GUIDE` and `WC_BTN_PADDLE1`-`4` (on a libretro core Guide is Select).
- The keyboard: `input({op:'set', ports, keys:['space', 'w']})` holds keys from the next frame on, and each step of `input({op:'sequence'})` takes `keys` the same way (`{input:{ports:[...], keys:['d']}, frames}`), held while the step holds. Names are SDL scancode names (`a`-`z`, `0`-`9`, `space`, `return`, `escape`, `tab`, `backspace`, `left`/`right`/`up`/`down`, `lshift`, `lctrl`, `lalt`, `f1`-`f24`, `-`, `=`, `[`, keypad keys as `kp1` or `keypadenter`; case and spaces do not matter, so `Left Shift` works), or USB HID scancode numbers. A set or step that names no keys releases them all, as it releases the buttons it does not name; a pointer or wheel call leaves them held. Delivery is a real host's: `wc_kb_on_down`/`wc_kb_on_up` once per change with the modifier bits of the keys then held, and the 256-bit held mask written before every frame, so a cart's `key:space` binding is driven exactly as a player's keyboard drives it. The result names the keys (`keys`, `scancodes`) and says `keyboard:false` with a note when the cart never set `WC_FLAG_KEYBOARD` (a real host sends such a cart no keys either). Keys are wasmcart only; the C64 keeps `pressKey`/`typeText`. The test cart's `key.held`, `key.downs`, `key.ups`, `key.mods` and `key.log` show what arrived.
- A bot looks ONCE per decision: `input({op:'sequence', steps, fields:['cue.arrow', 'game.done'], stopWhen:{field:'game.done', equals:1}})` runs the range and returns `fields:{name: value}` read from the cart's debug ABI after the last frame (a number, an array for array fields, a bytes field's text; never the capped listing), and ends the range the frame the goal field gets there (`stopped:{field, value, step, frameCount}`, or `false`; `framesRun` counts what ran). `frame({op:'step', frames, fields, stopWhen})` does the same for a plain step. `stopWhen` takes `equals`, `atLeast` or `atMost`, `index` for an element of an array field and `every` (frames between checks, default 1). An unknown field name is an error, never an empty value. Never step then read in two requests, and never a request per frame. A bot that looks hundreds of times (a newcomer or idle-seat gate) is ONE `input({op:'policy', script, fields, every, delay, maxFrames, stopWhen, seed})` call: the host reads the fields every `every` frames, calls the sandboxed, seeded script `(fields, history, t) => ({ports, hold?, stop?, log?, shot?, result?})` with the last `delay` looks as history, and holds its ports until the next look; the script can also return `pointer:{x, y, left, id}` (taps and drags) and `commands:[...]` (replies in the next look's `t.replies`). Looks at known frames (a shot and a debug command's reply every N frames) are `looks:[{frame, shot, fields, commands}]` on `frame({op:'step'})`, `input({op:'sequence'})` or the policy op, every reply back in `lookResults`; several commands alone are `wasm({op:'command', texts:[...]})`. A bytes field reads as its text ('' when empty) in `fields`, the debugState listing's `value` and a read by name. `fields:['wasm.memory']` (or `wasm({op:'info'}).memory`) gives the cart's linear memory size, peak and declared ceiling.
- `input({op:'wheel', notches})` is the scroll wheel. One click of a detented wheel is `notches:1`; fractions are allowed (0.25 is a trackpad nudge); positive is up, as in SDL. `notchesX` scrolls horizontally; `dx`/`dy` are raw 1/120-notch units. The delta belongs to the next frame stepped and is cleared after it, so step a frame to observe it; calls before that step accumulate. A zero delta is refused.

## WebGPU carts

A cart that imports WebGPU (wasmcart's optional `gpu_api` 2 tier: `webgpu.h` from Dawn's emdawnwebgpu port, built with Emscripten or wasi-sdk, threads included; see wasmcart's `docs/webgpu.md`) loads with the same `loadMedia` call.

- The load result reports `gpu` (`'webgpu'`, `'gl'`, or null for 2D) and `capabilities.hasWgpuRendering`.
- Frame steps yield to the event loop between every two frames, and input ops (`press`, `sequence`, `timeline`, `navigate`) await each step. Pixels come back by an asynchronous GPU readback at the end of each step, so screenshots show the cart's real frame.
- A WebGPU cart's own async results (a compute readback, an error scope) arrive between tool calls; step again if a value it waits for has not landed.
- Frames are not bit-identical across GPUs or backends. Compare named debug state (`wasm({op:'debugState'})`), not frame hashes, across machines.
- A WebGPU-only cart on a host without WebGPU is refused at load. A cart importing both GPU APIs runs on whichever the host has; `loadMedia({..., wgpu:false})` makes the load act as a host without WebGPU, so you can compare both renderers on one server. Use `wgpu:true` to require WebGPU and report an error if unavailable. Omit the option to allow automatic GL fallback.
- A WebGPU cart gets a core device where the GPU has one, else compatibility mode, and `status.gpuAdapter.featureLevel` says which. A core device does not enforce compatibility mode's limits, and every cart that does not request core must run within them: test with `loadMedia({..., wgpuFeatureLevel: "compatibility"})`.
- On a machine with two GPUs, `gpuPower:'low-power'` puts the cart on the integrated GPU and `'high-performance'` on the discrete one (unset: the server's `WASMCART_WGPU_POWER`, else the driver default). The result's `gpuAdapter` names the GPU it got; assert on it if your work must stay off a GPU. Set at load time.
- `playtest()` works on a WebGPU cart (the window draws each read-back frame).
- `gpuTiming:true` makes the cart's WebGPU device with the timestamp-query feature (where the adapter has it), which `frame({op:'timing'})` needs for GPU time and the cart's own pass timers need to run; `gpuAdapter.timestampQuery` in the load result says whether it got it. Off by default, so the device is wasmcart's floor, as in a browser host. GL carts need nothing: their timer queries are always there, and the load result's `glRenderer` names the GPU the GL context is on.
- `preferredSize:{width, height}` is written into the cart's host info before `wc_init` (wasmcart's preferredWidth/preferredHeight), so a cart that sizes itself from the host renders at that size. `firstCommand:'...'` posts a debug-channel request (as `wasm({op:'command'})` sends) before the cart's first frame, which the load runs, so the cart answers it in that frame; the reply is the load result's `firstCommandReply` (`{error}` if the cart did not answer). A switch the game reads from its first frame reaches it this way. All three are set at load time.
- `frame({op:'timing'})` times a span of frames in one call (wall, CPU and GPU per frame, windows, the worst frame, the cart's pass timers, A/B variants, and which GPU did the work); `frame({op:'flash'})` checks a range of frames for photosensitive flashing with a strobe control that must fail, and `frame({op:'record'})` writes the range to one file. `frame({op:'video'})` records the range to an mp4 (H.264 + AAC of the same run, ffmpeg through a pipe) with a sidecar JSON of each frame's hash and tracked targets' boxes (debug fields, a debug command's reply, a world point through a view-projection field, a fixed rect) and tutorial marks; `seed` reloads the cart as a deterministic replay first. All three run on GL and WebGPU carts; the agent guide's "Frame and GPU timing" and "Flash check and ranged frame capture" sections have the details.

## The playtest window on GL carts: `presentWindow:true`

Without it, a GL cart's frames are read back to the CPU so SDL can draw them, which costs about a third of a frame at 1080p. `loadMedia({platform:'wasmcart', path, presentWindow:true})` lets the window present by GPU blit and swap instead (measured on a 1080p 3D cart: `convertMs` 3.52 to 0, window cost about 7.45 ms to 2.0 ms).

- Set it at load time; the GL context binds when the cart's wasm loads and cannot be swapped afterwards.
- Screenshots are unaffected: `frame({op:'screenshot'})` and `playtest({op:'framebuffer'})` return the full cart frame at the cart's resolution, byte-identical to a plain load, whatever the human does to the window. A difference is a bug to report.
- Skip it for headless work: it costs one extra GL context per cart and buys nothing without a window.
- GL carts only.

## Looking inside a cart: the `wasm` tool

- `conformance`: validates the cart against the wasmcart spec (required exports, manifest ABI vs the instance, declared vs actual resolution, manifest shape) and returns `{conforms, issues[]}`, each issue naming the fix.
- `info`, `exports`, `save`: the running WCInfo, the module's exports, the declared save bytes. In a range, `fields:['save']` (hex) or `['save[8:12]']` (numbers) reads them with the other fields. A cart's save is kept by path for the server's life: a `loadMedia` of the same cart, after a reload or a `host({op:'shutdown'})`, starts from it (the load result's `saveRestored`).
- `debugState`: the cart's opt-in named debug table (`WC_FLAG_DEBUG` plus `wc_debug_state()`), each field with type and value. Bytes fields render as `{length, hex, text}`, capped at 256 bytes.
- `read` / `write`: a named debug field (`name`, with `value`, or `hex` for a bytes field) or raw linear memory (`offset`).
- `events`: drains the frame-stamped `wc_log` / `wc_debug_mark` trace since the last drain.
- `command` `{text}`: a request and reply channel through named debug fields (`dbg.cmd`, `dbg.reply`, `dbg.cmd_seq`, `dbg.reply_seq`, `dbg.reply_len`). The op writes the request, steps until the cart answers (one frame per command), and returns the reply (parsed as JSON when it is JSON). `help` lists a cart's commands.

`frame({op:'verify'})` works on wasmcart and jsgame hosts (pixel scan only; GL carts are scanned through the offscreen readback; `render.renderEnabled` is null).

## Replay, assertions and debugging

Use `wasm({op:"debugState",fields:["cw.tick","player.*"],changedOnly:true})` to read compact values. The first snapshot includes every selected value. Subsequent calls return changes since the previous compact snapshot in that session. A different selection or a new cart resets the baseline. Only a trailing star expands names. Use an explicit field for large arrays. With no selectors or change filter the original descriptor listing remains available.

Use `input({op:"sequence",...})` for a whole test in one call. Frame zero is the state after load settles, before any sequence input. A trace records that state and one delta per actual frame, including frames spent waiting for command replies. A failed assertion stops at the offending frame. An assertion without a frame applies to every sample including zero. A timed assertion that the run never reaches fails. Use `index` for an array element.

```js
input({
  op:"sequence",
  steps:[{frames:10},{frames:90,input:{ports:[{right:true}]}}],
  looks:[{frame:3,commands:["profile status"]},{frame:8,shot:"/tmp/ready.png"}],
  trace:{
    fields:["cw.tick","score","player.*"],
    assertions:[{field:"score",atLeast:0},{frame:8,field:"game_over",equals:0}],
    until:{field:"cw.tick",atLeast:60},
    region:{x:0,y:0,w:80,h:24}
  }
})
```

A trace accepts `until:{mark:7}` for a debug mark or `until:{log:"ready"}` for a substring. Missing the condition fails. Event predicates and `events:true` drain the cart's log and mark rings, including pending events on frame zero. Use the ordinary `stopWhen` without a trace for a cheap single field condition. Trace limits are 36,000 frames and 4 MiB of compact history. Use short ranges and narrow selections. `region` hashes the exact RGBA rectangle for replay comparison. For motion or color assertions use the existing `review` option with a region and one expectation per step.

## Replay CLI

Run `romdevtools replay --help` or `node src/mcp/server.js replay --help` from the package checkout. Use the same version of the CLI and the running server. The CLI uses the shared HTTP server on port 7331 or ROMDEV_URL. The server must see the same cart and output paths as the client. Every attempt has an isolated session with save persistence disabled. Start with a new output directory for each command.

Save this example as plan.json and replace the cart path with a local deterministic Arena Game cart.

```json
{
  "cart":"/games/arena_game.wasc",
  "seed":43,
  "steps":[{"frames":4},{"frames":8,"input":{"ports":[{"right":true}]}}],
  "looks":[{"frame":6,"shot":"capture.png"}],
  "trace":{"fields":["cw.tick","score","player.pos"],"assertions":[{"field":"score","atLeast":0}]},
  "clients":[{"frame":4,"steps":[{"frames":8}]},{"frame":4,"steps":[{"frames":8,"input":{"ports":[{"left":true}]}}]}]
}
```

```sh
romdevtools replay run plan.json baseline
romdevtools replay scrub baseline/report.json 4
echo '[{"frames":8}]' > tail.json
romdevtools replay branch baseline/report.json fork 4 tail.json
romdevtools replay diff baseline/report.json fork/report.json
romdevtools replay compare plan.json renderers
romdevtools replay rollback plan.json clients
romdevtools replay reload baseline/report.json rebuilt /games/rebuilt.wasc
```

### Cartwheel keyboard recordings

For `replay run` and `replay compare`, replace `steps` with `frames` and `input`. Pass a path relative to the plan file or an inline array such as `[{"frame":40,"keys":["e"]},{"frame":86,"keys":[]}]`. Each transition replaces the entire held set before that tick. This example holds E for ticks 40 through 85 inclusive. Entries must be strictly increasing and within the run.

```json
{
  "cart":"/games/river_canyon.wasc",
  "allowUnseeded":true,
  "frames":2100,
  "input":"replay.json",
  "trace":{
    "fields":["cw.tick","canyon.cleared"],
    "assertions":[
      {"frame":85,"field":"canyon.cleared","equals":1},
      {"frame":652,"field":"canyon.cleared","equals":3},
      {"frame":1348,"field":"canyon.cleared","equals":7}
    ]
  }
}
```

Keyboard plans load with `deferFirstFrame:true` so tick 1 receives input. The empty history row at zero keeps frame numbers aligned. Fields and assertions start after the first tick. A failed assertion reports the first frame, field, expected and actual values in `summary.json`. Saved plans contain expanded steps and work without the input file. Use ordinary steps for profile mode, visual review and other input devices. Ordinary loads still advance one frame before the trace starts.

### Reports and checkpoints

- The report stores the plan, command replies, trace, events and timing. Failed runs include a reproduction command, expected and actual state when known, and a screenshot if the host remains available. Scheduled shots receive unique names inside the run directory. Keep the corresponding cart build for reproduction.
- Checkpoints are replay prefixes. Branch replays through the chosen frame and substitutes the tail steps. It verifies the prefix against recorded fields and region hashes. Choose boundaries outside multi-frame commands. A checkpoint at N includes N input frames. Looks at N belong to the new tail. Diff prints the first different frame and field or region.
- Reload replays the recorded inputs against the rebuilt cart in a fresh session. On matching history it returns the live session ID to use as `x-romdev-session`. Call `host({op:"shutdown"})` there when finished. A mismatch discards the new session. Only recorded inputs, commands and observed state are covered. Unrecorded live edits and external state cannot be restored.
- Compare requires a dual cart. It enforces the requested GL and WebGPU backends and compares aligned frames. Include a region to test exact pixels. Different drivers can produce rounding differences.
- Rollback tests predicted client inputs against an authoritative run. Each client supplies a correction frame and predicted tail of the same duration. The test verifies the common prefix, records the first prediction difference and checks fresh corrected replays against the authority. This simulation does not exercise network transport.
- Use `romdevtools replay minimize plan.json reduced` on a failing field assertion. It neutralizes groups of input windows and shortens remaining holds while preserving the failing condition and frame. Adjust `trials` from 1 to 128, default 32. This is a bounded search.
- Use `romdevtools replay batch suite.json results` with `{"jobs":2,"plans":[...]}`. Batch, compare and rollback default to serial execution. The CLI caps jobs at four, available CPUs and one per 2 GiB of free client memory after a 1 GiB reserve. Server host limits still apply. Choose lower concurrency for GPU memory or a remote server.
- Seed defaults to 1. Set `stepMs` for a custom fixed clock. The CLI requires the deterministic ABI unless you explicitly choose `allowUnseeded:true` for exploratory comparisons. Results include `seeded`.
- Set `profile:true` for Cartwheel's update and render CPU averages over the profiler window. The final profile query consumes a separate frame so retained sessions skip it. For other carts supply `trace.timingFields` mapping `simulationMs` and `renderMs` to numeric millisecond fields. `trace.syncGpu:true` (enabled by profile) adds a per-frame fence. Step time includes waits and WebGPU readback. Capture includes profiled WebGPU readbacks, region hashing and scheduled screenshots. Transport and queue time is the remaining sequence round trip including serialization. These measurements overlap and instrumentation affects throughput.

### Headless Cartwheel simulation

Use a trusted Cartwheel source tree and its simulation-enabled native build. The local CLI delegates to the engine's CPU simulator and accepts its input scripts, seed ranges, assertions and reference comparisons. It needs no GPU or server. Native executable selection stays local to the CLI.

```sh
romdevtools replay cpu /src/cartwheel-engine /src/cartwheel-engine/build/native/samples/hex_board --frames 600 --count 4 --jobs 2 --seed-key HEX_BOARD_SEED --fields cw.tick,input.hash --repeat
```

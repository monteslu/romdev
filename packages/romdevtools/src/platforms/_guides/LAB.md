# ROM hacking lab and mashups

Use the existing `cheats` tool over MCP or POST JSON to `/tool/cheats`. Both workflows open separate ROMs. They leave the loaded session and source files alone. Supported platforms are NES, GB, GBC, SNES, GBA, Genesis, Master System (`sms`) and Game Gear (`gg`). Use absolute paths with tools. Each ROM must be at most 8 MiB.

## Try the two-game relay

```sh
npx romdevtools mashup demo relay
npx romdevtools mashup play relay/plan.json
```

This builds two original cartridges with the bundled tools. Start the NES match, move up and down and use A to smash. Each point hands the controller to the Game Boy shooter. Win the point to earn a shield. Start the shooter, steer and hold A to fire. Three kills or game over bring you back to the court. Close the window to quit.

For a scripted run use `npx romdevtools mashup run relay/plan.json relay-results`. The CLI resolves ROM paths relative to the plan file. Use new output directories. An agent can call `cheats({op:"mashup",demo:true,outputDir:"/absolute/new-relay"})`, then pass the returned plan to `cheats({op:"mashup",plan})`. The interactive player uses live input in place of scripted steps and branches. Run it only on trusted games. It uses the local playtest window, outside the time-limited batch worker.

## Find a ROM edit

Begin with a short input that exercises the mechanic. Change only one thing in the control, such as releasing A. Identify RAM with `disasm({target:"investigate"})` or omit watch to let the lab compare inputs. This example asks the lab to find executed table lookups and try replacing them with live RAM.

```json
{
  "op":"lab", "platform":"nes", "path":"/absolute/game.nes",
  "outputDir":"/absolute/new-search",
  "plan":{
    "warmup":[{"frames":90}],
    "steps":[{"frames":20,"input":{"ports":[{"a":true}]}},{"frames":20}],
    "redirect":{"limit":6}
  }
}
```

An automatic redirect requires a supported lookup during the supplied steps. Use NES mapper 0, GB, GBC or SNES. To narrow the search, supply a CPU instruction address in `redirect.address` and CPU base addresses in `redirect.targets`. For GB/GBC games over 32 KiB, specify the active switchable `bank` unless targeting the fixed bank. SNES accepts `mapping` of `lorom` or `hirom`. Inspect observed sites, index values, target candidates and trace loss in the report. A changing byte is a lead. Confirm its meaning in another situation.

### Test a specific hypothesis

Try changing the relay from three kills per switch to one. In the 0.180.0 demo build the kill comparison uses file offset 4123. The switch counter lives at Game Boy address $CF01, or system_ram offset 3841. During this input sequence the first kill lands at frame 46, the second at 147 and the third at 166. Test the first kill and exclude early switches.

```json
{
  "op":"lab", "platform":"gb", "path":"/absolute/relay/space.gb",
  "outputDir":"/absolute/relay/fast",
  "plan":{
    "warmup":[{"frames":120}],
    "steps":[
      {"frames":27,"input":{"ports":[{"a":true,"right":true}]}},
      {"frames":80,"input":{"ports":[{"a":true,"left":true}]}},
      {"frames":80,"input":{"ports":[{"a":true,"right":true}]}}
    ],
    "sweep":{"offset":4123,"before":3,"values":[1,2]},
    "watch":[3841],
    "expect":[{"frame":45,"offset":3841,"value":0},{"frame":46,"offset":3841,"value":1}],
    "export":true, "saveVariant":true
  }
}
```

Check verified, then copy relay/plan.json to relay/fast.json and change the space game's path to `fast/winner.gb`. Run `npx romdevtools mashup run relay/fast.json fast-results`. The first return to NES should move from tick 478 to tick 358. Use `mashup play relay/fast.json` to play it. Changing the switch counter alone has no visible effect outside the relay.

- **Edit coordinates** are decimal file offsets, including headers. Instead of a sweep, group related changes as `candidates:[{name:"pair",edits:[{offset:31,before:10,after:234},…]}]`. Every original byte must match. Up to 12 trials including sweep values, up to 32 edits per candidate. Redirect is a separate search mode.
- **Watch and expect** use byte offsets in the emulator's `system_ram` region. Frame 1 is the first frame after warmup. Without watch the lab selects persistent differences between original inputs and control from a scan starting at `start` (default 0) of `size` bytes (default 8192). The scan budget is 8 MiB across all frames. Watch at most 32 offsets.
- **Control** defaults to neutral input for the same duration. Set `control` to an equal-length step sequence for a better comparison. Warmup defaults to 90 frames and allows up to 1800. The measured sequence allows 600 frames.
- **Selection** requires a change on the test input and no change in watched control bytes. All supplied expectations must pass, including at least one the original missed. The lab ranks eligible edits by total changed byte-frames and repeats the best edit and original under both inputs. Verification only covers these sequences and observations. Check additional levels, restarts and edge values separately.
- **Artifacts** include report.json with hashes and witnesses. IPS export requires expectations, a verified winner and a byte-for-byte patch reconstruction check. Apply winner.ips to the matching original version. Set `saveVariant:true` with expectations to save the exact replayed image for local play. No additional header or checksum changes are made. Optional paired clips require FFmpeg and enough frames. They can show identical pictures for a RAM-only change. Check videoError if capture failed.

## Link existing games

Use a rule when an event in one game should affect another. The example assumes a score at offset 32 and a shield at offset 33. Find those offsets in your own games first.

```json
{
  "op":"mashup", "outputDir":"/absolute/new-run",
  "plan":{
    "games":[
      {"id":"court","platform":"nes","path":"/absolute/a.nes"},
      {"id":"space","platform":"gb","path":"/absolute/b.gb"}
    ],
    "pauseInactive":true,
    "rules":[
      {"from":{"game":"court","offset":32},"on":"rise",
       "to":{"game":"space","offset":33},"set":180,"switchTo":"space"}
    ],
    "watch":[{"game":"space","offset":33}],
    "steps":[{"frames":60,"input":{"ports":[{"a":true}]}}],
    "branches":[{"id":"idle","steps":[{"frames":10}]},
                {"id":"shoot","steps":[{"frames":10,"input":{"ports":[{"a":true}]}}]}]
  }
}
```

- Two to four games, each with a unique ID. Each warms up for 90 frames by default (0–600). The first receives input unless `active` names another. Inactive games receive neutral input unless frozen. One tick advances each running machine one native frame. Different refresh rates can drift in real time.
- Rules read the same post-frame RAM snapshot. Triggers are `change` (default), `rise`, `fall`, `equals` (entering the given `value`) and `always`. A destination copies the source byte by default. Use `set` for a fixed value or `add` for a signed change to the destination clamped to 0–255. Writes apply in order. The last switch controls the next tick. Mirrored writes do not echo on the next tick.
- Up to 32 rules and 16 watched bytes. Every branch starts at the same end-of-steps checkpoint, including the active game and event state. Up to eight branches and 1800 total scripted frames. Samples follow watch order and include writes. Each timeline records its first 256 events and the count omitted. Large tool responses show the first and last four samples and up to 16 events per timeline. Supply a fresh outputDir for report.json with all samples.
- Mashups need the orchestrator and the individual games. Share the plan with compatible builds. An IPS from the lab changes a single cartridge and can run without the orchestrator.

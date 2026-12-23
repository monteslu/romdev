# Build a modified game disc

Use `cheats({op:"mod",platform,path,plan})` over MCP or HTTP. The CLI takes the same JSON with `npx romdevtools mod request.json`. CLI paths resolve beside the request. Use absolute paths for MCP. All addresses and words are unsigned decimal integers in JSON.

This workflow preserves every file size and sector location. Start with a plain 2048-byte-sector ISO9660 image up to 9 GiB and a fixed-address PS-X EXE (PS1) or little-endian MIPS ELF (PS2, PSP). It cannot repack compressed assets, change table lengths, relocate a module at boot, update game-specific checksums, or edit CHD, BIN/CUE or encrypted executables. Keep a clean source and test each feature independently.

## Find candidates

```json
{
  "op":"mod","platform":"ps2","path":"game.iso",
  "plan":{"action":"scan","padOffsets":[32,64],"baseRegister":4,
          "caveBytes":128,"callsTo":1048608}
}
```

Save the returned whole-disc `sourceHash`. The scan lists up to 100 entries in the root. Set `directory` to a directory inside the disc and `skip` to page. Use `find:{"member":"DATA/UI.TXT","text":"Brake","encoding":"utf8"}` to get up to 128 byte offsets within a file. Members must be contiguous, at most 64 MiB each and 128 MiB of extra assets combined.

Use `from` (inclusive) and `until` (exclusive) to narrow a scan to a code range. `padOffsets` finds candidate byte, halfword and word reads with signed displacements. `baseRegister` filters by register number. A nearby stack prologue is a hint. Confirm the button and context by testing the action while driving, walking and navigating menus. Check the previous-frame read too, so a held button produces only one press. Use `callsTo` to list direct JAL callers of a confirmed function. A zero run in an executable segment is only a possible placement. Rule out live data, fall-through, delay slots and branch destinations before using one.

## Compose and preview

Replace these illustrative values with observed guards. Use a verified LRPS2 replay's `edits` array directly as a feature's edits for file-backed words. Runtime allocations and repeated RAM freezes require a different approach.

```json
{
  "platform":"ps2","path":"game.iso",
  "plan":{
    "action":"preview",
    "sourceHash":"0000000000000000000000000000000000000000000000000000000000000000",
    "select":["controls","prompts"],
    "features":[
      {"id":"controls","edits":[
        {"kind":"remap","context":"driving","address":1048584,"before":2223112224,"to":14}
      ]},
      {"id":"prompts","requires":["controls"],"edits":[
        {"kind":"text","member":"DATA/UI.TXT","offset":40,"before":"Brake","after":"LT","pad":"space"}
      ]}
    ]
  }
}
```

Omit `select` for all features. Dependencies must be selected explicitly. Any byte overlap fails, even between a memory address and a member offset. The report includes both hashes, selected IDs, the span count and the first 128 spans in absolute disc order.

- A word edit looks like `{"address":1048580,"before":0,"after":1}`. Only unambiguous file-backed mappings qualify.
- A remap preserves the load opcode and registers. Only the signed displacement changes. Use a separate edit for each confirmed read.
- Text fields support `utf8`, `latin1` and `utf16le`. Shorter replacements require explicit `zero` or `space` padding. Count any terminator in the guard. For fixed binary configuration records use `{"kind":"bytes","member":"DATA/SETTINGS.BIN","offset":8,"before":"1e00","after":"3c00"}` with equal-length hex strings.
- A hook replaces one existing JAL and reserves its unchanged delay slot. Specify the original instruction, delay word, verified zero-filled address and body. The following example calls a stub which immediately jumps to the original function, preserving the return address.

```json
{"kind":"hook","address":1048576,"before":201588744,"delay":0,
 "cave":1048704,"body":[{"jump":"original"},0]}
```

Body entries can be raw instruction words, `{"loadAddress":305463004,"register":8}` (LUI and ORI), `{"branch":285212672,"index":4}` (BEQ/BNE/BLEZ/BGTZ template with zero displacement and a zero-based **expanded word** index), or `{"jump":1048608,"link":true}` (JAL). Jumps need the same 256 MiB region. Supply a delay instruction explicitly. Save and restore the return address around nested calls. The builder handles these specific relocations. You own register preservation, raw instruction behavior and safe return paths.

## Write and test

Change `plan.action` to `build` and set top-level `output` to a fresh path such as `game-mod.iso`. Romdev streams to a temporary sibling, checks the source digest and expected bytes, reads back the output and creates the final path with an exclusive hard link. Choose a filesystem that supports hard links. Compare the output hash to the preview. Cold boot the result, replay a known route, test menus and reload a save. A matching hash only verifies the build.

## Check cadence and physics

In a trusted [LRPS2 replay](LRPS2.md), add `"trace":{"hz":60,"fields":[{"name":"x","address":10485760,"type":"f32"}]}` using a known motion address. Set hz to the emulated sampling rate. Each run writes a trace with an image hash and observed values after every tick. With edits, compare before to control first using equal targets, then compare before to wide.

```json
{"plan":{"action":"compare","before":"before-trace.json","after":"wide-trace.json",
         "targets":[30,60],"fpsTolerance":1,"tolerance":{"x":0.1}}}
```

The CLI accepts trace paths and exits 1 on regression. MCP accepts inline traces shaped as `{hz,inputHash,samples:[{image,values:{x}}]}`. Use the same starting state, core, field units and controller schedule. Input hash, sampling rate and length must match. Choose a moving segment. At least one baseline field must change. The test checks every tick, reports first failure, peak and final differences, signed travel, longest repeated image run and changed images per emulated second. Camera or HUD changes can affect that estimate. It measures visible cadence independently of wall-clock emulator speed. Test acceleration, turns, jumps and timers on separate routes.

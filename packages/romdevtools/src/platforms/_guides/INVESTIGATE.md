# Investigate a game mechanic

Start with one answerable question. For example, does releasing A change upward velocity? Use a local cartridge and a private output directory. Each record may contain pseudocode, inputs, addresses or candidate source. Keep it out of public commits unless you intend to share it.

## Record a tap and a hold

Use `disasm` with these arguments. Adapt the warmup to get into gameplay first.

```json
{
  "target": "investigate",
  "platform": "nes",
  "path": "/games/demo.nes",
  "outputDir": "/games/evidence",
  "study": {
    "op": "observe",
    "question": "Which values change on release?",
    "warmup": [{"frames":120},{"frames":5,"input":{"ports":[{"start":true}]}},{"frames":115}],
    "control": [{"frames":100,"input":{"ports":[{"a":true}]}}],
    "variant": [{"frames":2,"input":{"ports":[{"a":true}]}},{"frames":98}]
  }
}
```

Both paths start from one emulator checkpoint. The first frame after restore is frame 1. Omitted input is neutral. Control defaults to neutral for the duration of the variant. Warmup defaults to 90 frames. Use at most 64 steps per path, 1,800 warmup frames and 600 frames on each branch. The disposable worker has a 30 second watchdog. Shorten the run on timeout. The live session stays untouched.

Supported systems are NES, GB, GBC, SNES, SMS, GG, GBA and Genesis. Set `start` and `size` in study for a system_ram byte window. The default is the first 8192 bytes or available RAM, whichever is smaller. Maximum size is 65536 bytes and size times frames must fit 8 MiB. The first 256 divergent offsets are saved. A byte might be a sprite copy, a timer or a stack temporary.

## Test the interpretation

Repeat observe with `watch:[1186,516]` using offsets from your own scan. Inspect the min, max and first return to the initial value. Raw bytes are unsigned. A first return can occur mid-jump. Where supported, a separate instrumented pass watches writes to the first offset and checks the RAM trajectory. Without watch it uses the first divergent byte. Writer PCs are instructions. Find the containing routine before decompiling. Genesis omits CPU attribution. Check bank mappings on banked systems.

Change the input schedule and add `expect:[{"frame":9,"offset":1186,"value":237,"side":"variant"}]` to study. The response reports the first failed prediction. Save a control where the proposed change should have no effect.

For each follow-up, keep target and outputDir. Use the last record id as `parent`. A page is a slice of the JSON text and includes the complete next call. Positions are character offsets. Records are capped at 2 MiB, named by SHA-256, and checked on read. Anyone able to create a new file can supply an invented record. Use trusted evidence and rerun claims before accepting them.

- `study:{op:"samples",parent,frames:[1,2,3,28],side:"variant"}` returns up to 32 selected frames, buttons, watched byte values and signed byte deltas. Use stepFrame to align runs by frames since button release. To include CPU values, record the original observation with `registers:["pc"]` or up to eight numeric register names from that platform.
- `study:{op:"label",parent,labels:[{kind:"ram",address:1186,name:"vy",type:"int8_t",reason:"increments once per frame"}]}` stores hypotheses by kind, CPU address and optional bank. Kinds are function, ram, register and table. Labels never patch code.
- `study:{op:"context",parent}` takes top-level path, platform and CPU address. Supply a top-level bank when needed. Review Ghidra pseudocode, relevant names, observed writers, and Rizin references. Static xrefs are omitted for bank-specific views. Straight-line 6502 hints recognize paired add/subtract operations with carry. Inspect the original instructions before using these hints.
- `study:{op:"graph",parent,address:1186}` filters retained reference and write links by either endpoint. Address and bank are optional. Follow next for more. Only the latest 512 distinct links survive in one record.
- `study:{op:"page",parent,limit:2048}` retrieves longer traces and code. Check the limits and omissions before drawing conclusions.
- `study:{op:"compare",parent}` takes the rebuilt path and reruns the original observation recipe from boot. It compares both branches frame by frame, including watched bytes, requested CPU registers, the scanned RAM, video and raw audio hashes. A mismatch reports the first affected field and frame. A pass covers only those samples. Unselected CPU registers, mapper state, other memory, internal timing and untested inputs can still differ. Use the same core build for both images. Keep the original parent for further comparisons.

## Check small C routines

For GBA (arm or thumb), Genesis (m68k), Dreamcast (sh4) and Saturn (sh2), use top-level platform, path and outputDir with `study:{op:"match",offset:0,length:8,mode:"arm",optimization:"O2",candidates:["int f(int x){return x+42;}"]}`. Replace the raw file offset and length with the complete routine range. Use an extracted executable for disc games. SuperH needs the shared compiler installed with the appropriate plugin.

Romdev compiles up to eight freestanding C snippets in order and compares the entire object .text including padding and literal pools. Relocations prevent an exact verdict. Stop on exact or supply parent with more candidates for the same range and mode. Duplicate source and optimization pairs are skipped. Up to 64 attempts are retained subject to the record size limit. Options are O0, O1, O2, O3, Os and Og. Source and range are each limited to 64 KiB. Always verify the linked game separately.

## Resume an N64 or PlayStation project

Use `decomp({op:"batch",project,campaign:"pass1",symbols:["player_update","player_jump"],maxFunctions:1,timeBudgetS:120})`. Use project symbols. Repeat with the same campaign and omit symbols to resume. The queue and inputs are pinned, with a checkpoint after each target. Budgets apply per call and time is checked between functions. Use a new campaign name for different inputs. Review the proposed next calls for mismatches. Matched byte percentage covers attempted targets of known size. Check the final image after explicit integration.

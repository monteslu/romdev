# Inspecting a 16-bit DOS game

Use `disasm` on a COM file or a DOS MZ executable. Start with a small range around the entry instruction.

```js
disasm({platform:"dos",target:"rom",path:"/games/demo.exe",inline:true,length:16})
```

The default listing uses bytes on disk. The result includes the file offset of the entry (`entryOffset`), the first listed byte (`fileOffset`) and up to 64 original bytes (`diskHex`). Select another part of the load image with `fileOffset`. Use `target:"bytes"` for raw code or bytes outside the load image. Setting `startAddress` on a file changes the printed origin only.

## Compare with runtime memory

Supply the actual load segment from the session when you know it. For an MZ image use the segment of the first loaded paragraph after the header. For a COM image use the Program Segment Prefix (PSP) segment. This example assumes an MZ module loaded at segment 0x1234.

```js
disasm({platform:"dos",target:"rom",path:"/games/demo.exe",inline:true,
        length:16,loadSegment:0x1234})
```

The result gives `entryCS`, `entryIP` and `linear`. For a relative CS of 1 and IP of 0 the entry becomes 1235:0000, or 0x12350. Use the same running DOS session to inspect that address. Omit `startAddress` for the current CS:IP.

```js
disasm({platform:"dos",target:"range",startAddress:0x12350,length:16,inline:true})
```

For [MZ files](https://wiki.osdev.org/MZ), `relocations.total` counts all fixups and `hits` counts every two-byte fixup overlapping this range. `fileOffsets` lists up to 32 matching word positions in table order. Supplying `loadSegment` applies fixups to a temporary copy. For example, a relocated word 0x0003 becomes 0x1237 at segment 0x1234. The original `diskHex` still shows 0300 in little-endian order.

The simulation covers the DOS loader's segment additions within conventional RAM. Packed programs, overlays, protected-mode code, and runtime writes can produce different live instructions. A 16-bit listing cannot establish that a path executes.

## Make a guarded edit

Prefer a separate output file. Check the original bytes, the file offset and any overlapping relocation words first. For a COM game with a confirmed immediate at file offset 0x21, the following edit changes the byte 03 to 05.

```js
romPatch({op:"write",path:"/games/demo.com",outputPath:"/games/trial.com",
          offset:0x21,expect:"03",hex:"05"})
disasm({platform:"dos",target:"rom",path:"/games/trial.com",
        fileOffset:0x20,length:8,inline:true})
```

Use the original file bytes for `expect`. A live address or relocated operand can differ from the value stored on disk. Replay the relevant controls in the edited copy to verify the change.

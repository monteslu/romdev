# PICO-8 in romdev

Think of the cartridge as a Lua program and editable data sharing one text file. romdev packages it and runs it in FAKE-08. There is no linker script, CPU reset vector or sprite upload step.

## Start with a running cart

```js
examples({op:"fork", example:"pico8/racing", name:"Coast", path:"/tmp/coast"})
build({platform:"pico8", path:"/tmp/coast", output:"run", frames:40})
input({op:"sequence", steps:[
  {input:{ports:[{b:true}]}, frames:4},
  {input:{ports:[{}]}, frames:8},
  {input:{ports:[{left:true}]}, frames:4}
]})
frame({op:"stepAndShot", frames:2, inline:true})
```

Edit main.p8 and repeat the build. For a single file use sourcePath. For a quick experiment pass bare Lua as source. To export use output "project" with outputPath pointing to a separate .p8 file. A successful package confirms the file was assembled. Run the result to catch Lua errors.

## One tick

```lua
function _init()
 x=64
end

function _update()
 if btn(0) then x-=2 end
 if btn(1) then x+=2 end
 x=mid(4,x,123)
end

function _draw()
 cls(1)
 circfill(x,96,4,10)
end
```

- Initialize once in _init. Keep positions, collisions, timers and sounds in _update (30 ticks per second). Use _update60 for 60 ticks per second and retune every per-tick speed and timer. A frontend frame count may differ from the number of Lua updates.
- Draw the whole 128×128 image back to front in _draw. Reset camera() before drawing a fixed HUD. Restore pal(), palt() and clip() after temporary changes. Color 0 is transparent for sprites by default.
- btn(i,p) tests a held button for player p (default 0). btnp also repeats when held. For a single action per press compare the current state with the previous tick. Send an empty pad between test presses.

| Index | Cart | romdev port key |
|---|---|---|
| 0, 1 | left, right | left, right |
| 2, 3 | up, down | up, down |
| 4 | O | b |
| 5 | X | a |

## Data beside the code

Keep the cartridge header and version line. Put Lua under __lua__ and each data marker on its own line.

| Data | How the game sees it |
|---|---|
| __gfx__ | 128×128 sheet of 4-bit pixels. spr(1,x,y) draws the second 8×8 cell. sspr uses pixel coordinates. |
| __map__ | Tile indices. Use mget for collision and map for rendering. Rows 32–63 share the lower half of the sprite sheet. |
| __gff__ | Sprite flags. Use fget(tile,0) to test a solid bit assigned to the tile. |
| __sfx__ | Up to 64 sounds with 32 note slots each. Play an event once with sfx(id,3). |
| __music__ | Patterns reference sounds across four channels. Reserve channel 3 for effects by leaving the fourth track silent. Call music(0) on state entry. |

## Inspect a running cart

FAKE-08 exposes the 64 KiB address space as system_ram. Addresses are hexadecimal below. Tool offsets are decimal.

| Address | Contents |
|---|---|
| 0x0000–0x1fff | Sprite pixels and shared map |
| 0x2000–0x2fff | First 32 map rows |
| 0x3000–0x30ff | Sprite flags |
| 0x3100–0x42ff | Music and sound data |
| 0x4300 | Start of general RAM for cart-defined data |
| 0x6000–0x7fff | Framebuffer, two pixels per byte, left pixel in the low nibble |

Lua table fields have no fixed addresses here. For a probe, reserve a free byte and write poke(0x4300,x) in _update. Read it after a button sequence with `memory({op:"read",region:"system_ram",offset:17152,length:1})`. Remove the probe after testing. Read the Lua in main.p8 for control flow. Use the [PICO-8 manual](https://www.lexaloffle.com/dl/docs/pico-8_manual.html) for the language and cart format and check the result on the intended runtime.

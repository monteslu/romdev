# DOS game development with romdev

Choose the starter by language before editing. For **C**, fork `dos/platformer` for jumping games. Edit `game.h` first for the title, pickup name, goal (1–5) and return trip. Hold Right with Space, then Left with Space to return. For dodging games fork `dos/comet`. It includes `main.c` and `dos.h` with VGA, keyboard, mouse and sound helpers. Read the header with `examples({op:"show",example:"dos/comet",file:"dos.h"})`. For **assembly**, fork `dos/default` and edit `main.asm`. If you chose the wrong language, fork into a new directory. The plugin supplies NASM, Smaller C and DOSBox-SVN.

## Freestanding 16-bit C

```js
examples({op:"fork",example:"dos/comet",name:"Comet",path:"/absolute/comet"})
build({output:"run",platform:"dos",path:"/absolute/comet",frames:40})
input({op:"sequence",steps:[
  {keys:["f1","d"],frames:8},
  {keys:["f1","d","space"],frames:8},
  {keys:[],frames:8}
],review:{inline:true}})
cpu({op:"read"})
```

Use main.c or pass `language:"c"` for inline code. Include dos.h from the starter for VGA, BIOS key polling, mouse and PC speaker helpers. The built-in Smaller C preprocessor handles simple includes and object macros. The compiler emits NASM assembly for one translation unit, with near pointers and 16-bit int. Start at `int main(void)`. The provided startup returns to DOS after main. No C standard library is linked. Keep all code and data within one 64 KiB segment and leave stack space. The fill helper clips partially visible rectangles to 320×200. It ignores empty rectangles and those entirely outside the screen. Use fill for moving sprites, and reserve fill_pixels for positive, fully in-bounds rectangles.

## Running existing DOS programs

```js
loadMedia({platform:"dos",path:"/absolute/demo.com",dosFiles:{"DATA/TILES.BIN":"/absolute/tiles.bin"}})
input({op:"pointer",x:100,y:330,left:true})
frame({op:"step",frames:5})
input({op:"pointer",x:100,y:330})
```

Each load stages GAME.COM or GAME.EXE and up to 256 explicit companion files totaling 32 MiB. Use absolute host paths and guest 8.3 names separated by forward slashes. Reissue loadMedia with the same files to reboot. Writes stay in memory. Pointer coordinates use the romdev framebuffer dimensions (typically 640×400), with left and right buttons. For keyboard chords use `input({op:"set",ports:[{}],keys:["lshift","a"]})`. Release with an empty keys array. The common PC keys including function keys F1–F12 and the numeric keypad are wired. The controller and keyboard merge their held keys.

The CPU readout includes 32-bit general registers, EIP, EFLAGS and segment selectors. pc is the linear address CS_BASE + EIP. It can point into a DOS or BIOS handler between frames. No breakpoint, disassembler or protected-mode page translation is supplied.


## Building a project folder

Fork `dos/plasma` for Aurora, an example with nested files. The same directory works with both run and export.

```js
examples({op:"fork", example:"dos/plasma", name:"Aurora", path:"/absolute/aurora"})
build({output:"run", platform:"dos", path:"/absolute/aurora", frames:90})
build({output:"rom", platform:"dos", path:"/absolute/aurora", outputPath:"/absolute/aurora.com"})
```

By default the plugin builds main.asm or main.c. If both exist specify entry. Set `entry:"src/start.asm"` to select a different source. Write include paths relative to the project root, even in nested files. Use forward slashes and match capitalization. The builder stages the following inputs in a private filesystem for each invocation.

- Text files with .c, .h, .asm, .inc, .nasm, .mac or .s extensions for `%include "vga/dac.inc"`.
- Binary .bin, .pal, .raw and .dat files, plus other non-source files in assets/, for `incbin "assets/wave.bin"`.
- For an inline source, supply `asmIncludes` or `includes` with text values and `binaryIncludes` with base64 values. File paths can also be passed through `asmIncludePaths` and `binaryIncludePaths`.

Use `exclude` globs to skip unwanted files. Symlinks, hidden files, build/, dist/ and node_modules/ are ignored. Inputs are limited to 256 files totaling 4 MiB. A .COM image has a ceiling of 65,280 bytes before accounting for the stack. Assets are embedded at assembly time. For runtime data files, export a COM and use loadMedia with dosFiles.

## Program layout

Start the entry file with `bits 16` and `org 100h`. The flat .COM image starts at offset 256 after DOS's Program Segment Prefix. CS, DS, ES and SS initially share a segment. Leave space for the stack below offset 65536. For standalone executable tests supply `loadMedia` a .com or .exe path. Base64 defaults to COM. Specify `virtualName:"game.exe"` for EXE. Each launch uses a fresh virtual C drive.

## Display and sound

Mode 13h (`mov ax,13h` then `int 10h`) uses one byte per pixel at A000:0000. Pixel (x,y) has offset 320*y+x. The palette uses six-bit RGB values on ports 3C8h and 3C9h. DOSBox doubles the VGA image to 640×400. The frontend steps at 60 Hz, independently of VGA retrace. Wait for a rising edge of bit 3 on port 3DAh before copying the back buffer. Comet uses a short bass loop, with a pickup or damage sound taking priority. The header's sound(divisor) helper uses 1193182 divided by the desired frequency in Hz. Pass 0 to silence the speaker. Use label(col,row,color,text) for static 8×8 BIOS text. Skywire uses PIT channel 2 and gates the PC speaker with port 61h. Turn it off before exit.

## Keyboard events

The first controller generates PC keyboard press and release events. Arrows use the D-pad, A is Space, B is left Ctrl, X is left Alt, Y is left Shift, Start is Enter and Select is Esc. L and R send Y and N. L2 and R2 send Tab and Backspace. L3 and R3 send F1 and F2.

In Comet, press and hold A/D or Left/Right. Let go to stop. Opposite directions cancel and Space brakes. Hold F1 to see three lamps for left (cyan), brake (yellow) and right (cyan), plus a white position marker. Allow several frames for keyboard interrupts and the next VGA refresh. Each step sets the entire chord. Send `keys:[]` at the end to release it. The example above shows movement, braking, then release.

For C games call `keys_start()` once, poll `held(KEY_LEFT)` or similar every game update, and call `keys_stop()` on every exit path. Pass PC set 1 make codes to held. The helper folds extended arrows and keypad directions together. It is designed for common game keys and does not decode special multi-byte sequences like Pause. While the handler owns IRQ1, the BIOS keyboard queue receives no typing. For a one-shot action, save the previous frame's value and trigger on a transition from 0 to 1. See the Space latch in Comet.

Use BIOS interrupt 16h for text menus. For continuous movement Skywire replaces interrupt 9, tracks make and break codes and restores the vector on exit. The IRQ handler preserves registers and acknowledges the PIC. Conventional RAM uses linear address segment*16+offset. Use frame captures for VGA output.

## Arcade starters and sound

Fork `dos/shmup`, `dos/racing`, `dos/puzzle` or `dos/sports`. Each is a C game with three headers. Edit the melody and tempo above the include in main.c. In arcade.h, setup selects VGA mode 13h. begin draws the static scene and saves it at CS+1000h. Each prepare copies this scene to a second buffer at CS+2000h. Draw with fill and star before the next playing call presents it at retrace. The COM program needs three available 64 KiB segments. Use label only for static text or result screens because BIOS text goes directly to VGA.

music.h demonstrates AdLib FM on two OPL2 channels. note(channel, fNumber, octave) releases and retriggers the selected voice. The operator pairs are 0/3 and 1/4. effect(1) and effect(0) send short unsigned PCM hits to the Sound Blaster DSP at base 220h. The direct DAC loop uses CPU time and its pitch depends on DOSBox cycles. Use it for cues, not continuous streamed samples. The older games use the independent PC speaker. Shut down sound and restore the keyboard and text mode before exiting.

## Inspect a DOS program

```js
disasm({platform:"dos",target:"rom",path:"/absolute/demo.com",inline:true,length:64})
cpu({op:"read"})
disasm({platform:"dos",target:"range",inline:true,length:32})
```

The first call lists 16-bit code from the COM origin (100h) or an MZ program's initial CS:IP before relocation. Use fileOffset for a different file position and startAddress for its display origin. Use target bytes for raw code. Without a path, range reads conventional RAM at the current PC and labels instructions with IP. Supply startAddress for an explicit linear RAM address. Read linear, cs and ip alongside the assembly. A ROM or BIOS call may leave the CPU outside conventional RAM. Step frames and try again. This linear listing does not follow branches, identify data, unpack code or decompile protected-mode applications.

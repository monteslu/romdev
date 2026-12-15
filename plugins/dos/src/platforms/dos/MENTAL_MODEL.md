# DOS game development with romdev

Start with `examples({op:"fork", example:"dos/default", name:"Skywire", path:"/absolute/game"})`, edit main.asm and call `build({output:"run",platform:"dos",path:"/absolute/game",frames:30})`. Use romdev's input, frame and audio tools to check your changes. The installed plugin supplies NASM and DOSBox-SVN.

## Program layout

Use one NASM source file with `bits 16` and `org 100h`. The flat .COM image starts at offset 256 after DOS's Program Segment Prefix. CS, DS, ES and SS initially share a segment. Leave space for the stack below offset 65536. For standalone executable tests supply `loadMedia` a .com or .exe path. For base64 include `virtualName:"game.com"`. Each launch stages a single program in a fresh virtual C drive.

## Display and sound

Mode 13h (`mov ax,13h` then `int 10h`) uses one byte per pixel at A000:0000. Pixel (x,y) has offset 320*y+x. The palette uses six-bit RGB values on ports 3C8h and 3C9h. DOSBox doubles the VGA image to 640×400. The frontend steps at 60 Hz, independently of VGA retrace. Wait for a rising edge of bit 3 on port 3DAh before copying the back buffer. Skywire uses PIT channel 2 and gates the PC speaker with port 61h. Turn it off before exit.

## Keyboard events

The first controller generates PC keyboard press and release events. Arrows use the D-pad, A is Space, B is left Ctrl, X is left Alt, Y is left Shift, Start is Enter and Select is Esc. L and R send Y and N. L2 and R2 send Tab and Backspace. L3 and R3 send F1 and F2.

Use BIOS interrupt 16h for text menus. For continuous movement Skywire replaces interrupt 9, tracks make and break codes and restores the vector on exit. The IRQ handler preserves registers and acknowledges the PIC. Conventional RAM uses linear address segment*16+offset. Use frame captures for VGA output.

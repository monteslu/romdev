# Macintosh II homebrew preview

Start with `mac/platformer`, `mac/shmup`, `mac/puzzle`, `mac/sports` or `mac/racing` for a playable 8-bit color game. Edit scene, reset and play in main.c. The shared arcade.h handles input, drawing, sound and restart. Game state begins at $20000, round state at $20200, the drawing buffer at $40000 and a clean background at $50000. Use B for the action. Release B after a restart before playing.

Fork `mac/default` for monochrome. Build freestanding C or GNU 68k assembly with entry main. The plugin provides startup and packages a single PC-relative CODE 1 segment inside a MacBinary application. Use stack locals and constants. int is 16 bits, long and pointers are 32 bits. No libc, writable globals or OS heap.

Mini vMac starts the program at $10000 in 4 MiB RAM. Read ScrnBase as a big-endian pointer at $824. The 640×480 display starts at one bit per pixel, 80 bytes per row, high bit first. Use XOR to erase moving objects. The preview implements TickCount via unsigned long ticks(void), GetKeys via void keys(unsigned char *map) with a 16-byte buffer, SysBeep via void chime(void), and ExitToShell when main returns.

Port 0 maps left/right to key codes 123/124, up/down to 126/125, b to Space (49), y to Shift (56), start to Return (36), select to Tab (48) and a to W (13). Test map[code>>3] & (1<<(code&7)). Use cpu read and system_ram for inspection.

## Color QuickDraw

Fork `mac/color` or include `"romdev_mac.h"` in a C source. The header supplies the trap wrappers and 68k types. Use one screen and one graphics port. A depth change clears the display, resets the pen, clipping and palette, and keeps the device and pixel map handles stable.

```c
#include "romdev_mac.h"
void main(void) {
  GDHandle gd = GetMainDevice();
  if (!HasDepth(gd, 32, 1, 1) || SetDepth(gd, 32, 1, 1)) return;
  PixMapHandle pm = (*gd)->gdPMap;
  if (!LockPixels(pm)) return;
  unsigned short stride = (*pm)->rowBytes & 0x3fff;
  unsigned char *base = (*pm)->baseAddr;
  ((unsigned long *)(base + 240UL * stride))[320] = 0x00ff8844UL;
  UnlockPixels(pm);
}
```

| Depth | Pixel layout | Row bytes |
|---|---|---|
| 1 | high bit first, white 0 and black 1 | 80 |
| 8 | index into 256 entries, initially grayscale | 640 |
| 16 | big-endian xRGB1555 | 1280 |
| 32 | big-endian 0x00RRGGBB | 2560 |

Use long offsets for rows. The frontend converts all four modes to RGB565. SetEntries takes a first index, count minus one and ColorSpec array with 16-bit channels. Use -1 for individual entry numbers. GetCPixel and SetCPixel use RGBColor. For animation, draw into a same-depth PixMap in system RAM with a valid baseAddr, bounds, pixelSize and rowBytes. CopyBits accepts srcCopy with a null mask to the screen PixMap, including nearest-neighbor scaling. ScrollRect supports a null update region.

The port supports rectangular clipping and geometry, solid and patterned rectangles, RGB foreground and background, lines with pens up to 16×16, and a fixed bitmap font with bold and four sizes. DrawString and StringWidth take length-prefixed strings. Lowercase displays as uppercase. The font covers letters, digits and basic punctuation. TextFont uses the same face for every ID. See toolbox.mjs for all signatures.

An optional project file named `data.bin` becomes the MacBinary data fork. The preview maps its first byte at ROMDEV_DATA ($100000), with a maximum of $2c0000 bytes. Treat it as read-only. Reserve $20000 through $fffff for scratch buffers. The device, port and color table occupy $3000 through $3a07. The stack starts at $3ff000 and grows down.

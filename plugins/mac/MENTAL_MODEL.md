# Macintosh II homebrew preview

Fork mac/default. Build freestanding C or GNU 68k assembly with entry main. The plugin provides startup and packages a single PC-relative CODE 1 segment inside a MacBinary application. Use stack locals and constants. int is 16 bits, long and pointers are 32 bits. No libc, writable globals or OS heap.

Mini vMac starts the program at $10000 in 4 MiB RAM. Read ScrnBase as a big-endian pointer at $824. The 640×480 display is one bit per pixel, 80 bytes per row, high bit first. Use XOR to erase moving objects. The preview implements TickCount via unsigned long ticks(void), GetKeys via void keys(unsigned char *map) with a 16-byte buffer, SysBeep via void chime(void), and ExitToShell when main returns.

Port 0 maps left/right to key codes 123/124, up/down to 126/125, b to Space (49), y to Shift (56), start to Return (36), select to Tab (48) and a to W (13). Test map[code>>3] & (1<<(code&7)). Use cpu read and system_ram for inspection.

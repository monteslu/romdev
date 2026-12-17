# Amiga 500 PAL

Start with amiga/default. The disk boots directly into a freestanding supervisor program. Define int main(void) in C or export main in GNU 68000 assembly. C int is 16 bits, long and pointers are 32 bits. Avoid long division and libc. The linker places code, data and zeroed BSS in chip RAM at $40000 through $6bfff. The stack grows down from $70000. Reserve $30000 for the sample telemetry.

The 320×200 display uses four separate planes of 40 bytes per line with bit 7 on the left. The Copper reloads all plane pointers each display frame. Keep DMA data word aligned and in chip RAM. Use JOY1DAT for directions and active-low CIA A bit 7 for fire. Paula length counts words of signed 8-bit samples.

# Nintendo DS direct boot
Build freestanding ARM9 C in main.c with int main(void). The plugin links a second ARM7 program for the touch controller. Use the existing romdev build and play tools. No SDK, vendor logo or BIOS dump needed. No libc, libnds, division helpers, filesystem or commercial boot support.

Starfall uses two 256×192 direct-color BG3 bitmaps at 0x06000000 and 0x06200000. Bit 15 makes a pixel opaque. Wait for VCOUNT 192 before updating. KEYINPUT at 0x04000130 is active low. For stylus use input({op:"pointer",x:80,y:100,left:true}) in bottom-screen pixels, then release with active:false at the same position. ARM7 writes bit 31 for contact and x | (y << 8) at 0x023b0000.

Steer with left/right or touch. Catch gold stars. Three misses turn the ship red. Press Start to retry.

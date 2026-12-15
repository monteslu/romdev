# PSP homebrew preview

Start with `examples({op:"fork",example:"psp/default",path:"/absolute/project",name:"Display"})`.
Edit main.s and use `build({platform:"psp",output:"run",path:"/absolute/project",frames:20})`.
The example flashes a moving coral band against teal. Hold the B button (PSP Cross) to draw green pixels. One short PCM tone plays on startup.

- This experimental target builds little-endian Allegrex assembly into a fixed-address ELF. It needs no firmware, PSPSDK or external emulator. C, PRX, UMD, general VFPU support and commercial games are unverified.
- Preserve the _start label, .rodata.sceModuleInfo and import stubs. The linked address is 0x08804000. Each imported function takes two instructions in the stub table. Save return addresses on nested calls and fill branch delay slots deliberately.
- The demo writes 32-bit ABGR to uncached VRAM at 0x44000000. The visible area is 480 by 272. Each row has 512 pixels. Use sceDisplayWaitVblankStart to pace updates.
- Check the animation after startup with romdev input and frame screenshots. A first black frame during boot is normal. The sample exercises CPU writes to VRAM, display presentation, pad input and PCM. Its speed does not predict performance for 3D games.

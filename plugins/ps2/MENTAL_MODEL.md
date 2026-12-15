# Experimental PlayStation 2 EE framebuffer

Fork `ps2/default` and use the standard romdev build, input and frame tools. In Orbit Run, steer with Left and Right. Collect gold, dodge rocks, and press Cross (libretro B) after losing three lives.

This experiment runs one freestanding C translation unit on Play!'s R5900 CPU. It uses little-endian EABI, 64-bit registers, 32-bit long and single precision. Startup sets the stack and calls main. There is no libc, PS2SDK startup or disc support. Use a fresh load to start from cleared memory.

The guest writes a 128×96 image via the GIF FIFO. The host reads PSMCT32 GS RAM at base zero and stride 128 on vertical blank. Only memory transfers are visible. General GS drawing, textures and 3D games need a graphics backend. The host opens PADMAN port 0 at EE address 0x200100. Read the active-low digital bytes at 0x20014a and 0x20014b. Orbit Run exposes its frame tick and player X at 0x200000 and 0x200004.

Only load trusted test ELFs built for this setup. Save states and general PS2 compatibility are unavailable. The sample has no soundtrack.

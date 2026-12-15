# PSP homebrew preview

Fork Sunset Rush with `examples({op:"fork",example:"psp/default",path:"/absolute/project",name:"Sunset"})`. Edit main.c and run `build({platform:"psp",output:"run",path:"/absolute/project",frames:20})`. A first black frame during boot is normal. Use romdev input, screenshots and audio capture.

- Steer with Left and Right. Press Cross (romdev B) or Start to serve, continue or retry. The paddle edge and movement change the return angle. Consecutive bricks multiply points until the next paddle touch. Each run starts with three lives.
- The plugin compiles freestanding little-endian MIPS II C with O32, soft float and no small-data references. Keep `void _start(void)` and the six external declarations. The builder links the import table at build time. Use integer math and static storage. No C library, runtime helpers, PSPSDK or firmware are required by this example.
- The ELF loads at 0x08804000. The display uses 32-bit ABGR in uncached VRAM at 0x44000000. The visible area is 480 by 272 and rows have 512 pixels. Wait for vblank before each update. Restore covered areas from the background instead of redrawing everything.
- The button mask is the second word of a 16-byte controller record. PCM samples are signed 16-bit mono at 44.1 kHz. The example reserves separate channels for music and effects.
- This preview tests a CPU-drawn framebuffer and GLES presentation. General SDK compatibility, hardware 3D games, VFPU support, PRX, UMD and commercial games remain unverified.

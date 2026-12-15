# PSP homebrew preview

Fork Sunset Rush with `examples({op:"fork",example:"psp/default",path:"/absolute/project",name:"Sunset"})`. Edit main.c and run `build({platform:"psp",output:"run",path:"/absolute/project",frames:20})`. A first black frame during boot is normal. Use romdev input, screenshots and audio capture.

- Steer with Left and Right. Press Cross (romdev B) or Start to serve, continue or retry. The paddle edge and movement change the return angle. Consecutive bricks multiply points until the next paddle touch. Each run starts with three lives.
- The plugin compiles freestanding little-endian MIPS II C with O32, soft float and no small-data references. Keep `void _start(void)` and the external declarations used by your game. The builder links the import table at build time. Use integer math and static storage. No C library, runtime helpers, PSPSDK or firmware are required by this example.
- The ELF loads at 0x08804000. Sunset Rush uses 32-bit ABGR in uncached VRAM at 0x44000000. The visible area is 480 by 272 and rows have 512 pixels. Wait for vblank before each update. Restore covered areas from the background instead of redrawing everything.
- The button mask is the second word of a 16-byte controller record. PCM samples are signed 16-bit mono at 44.1 kHz. The example reserves separate channels for music and effects.

## Azure Ridge

Fork `psp/racing` for a 3D time trial. Hold Cross (romdev B) to launch and accelerate. Steer with Left and Right, brake with Down, and hold Circle (romdev A) with Cross to spend a limited boost. A crash cuts speed. Beat the 13-second clock and release then press Cross to retry.

- Edit `asphalt` to change the 64×64 ABGR road texture. `strip` emits two triangles. Coordinates are signed 16-bit, +Y is up and +Z points away. The PSP Graphics Engine (GE) performs projection, shading and perspective texture sampling.
- Keep the display list, vertices and texture aligned and live through `ge_sync(0)`. The code writes GE commands into RAM, calls `ge_submit` and waits before reusing RAM. It draws from back to front with depth testing disabled. Use a new batch before changing texture state.
- This preview covers CPU framebuffer presentation and an emulated GE triangle pipeline. General SDK compatibility, physical PSP cache coherency, VFPU support, PRX, UMD and commercial games remain unverified.

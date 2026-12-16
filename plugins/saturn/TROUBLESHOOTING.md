# Saturn troubleshooting

- Missing platform. Use romdevtools 0.166.0 or later. Use platform list with platform saturn to see the install status and shared compiler.
- Offline cache miss. Prefetch with platform resolve while connected or supply the verified local archives.
- Black screen. Start with the default project, wait 80 frames and inspect the marker at system_ram offset 0xff800. If present, check VDP2 display enable and the VDP1 command terminator. Preserve the original disc layout and startup addresses.
- No movement in Neon Pass. Press Start, release, then tap left or right. Holding a direction changes lanes once.
- Silence. Keep the sound CPU startup and slot registers from the starter. Check audioDebug record over 90 frames.
- Stationary slave registers. These games use the master SH-2. Inspect `cpu({op:"read",cpu:"main"})` while advancing frames.
- Missing arcade.h. Fork the full starter, keep the header beside main.c and pass the project directory to build.
- Undefined references at link time. The target is freestanding. Avoid hosted library calls, floating point and division that needs runtime helpers.

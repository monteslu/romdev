# Saturn preview troubleshooting

- Missing platform. Check the operator catalog was set before server startup. Use platform list with platform saturn to see the install status and shared compiler.
- Offline cache miss. Prefetch with platform resolve while connected or supply the verified local archives.
- Black screen. Start with the default project, wait 80 frames and inspect the marker at system_ram offset 0xff800. If present, check VDP2 display enable and the VDP1 command terminator. Preserve the original disc layout and startup addresses.
- No movement. Press Start, release, then tap left or right. Holding a direction changes lanes once.
- Silence. Keep the sound CPU startup and slot registers from the starter. Check audioDebug record over 90 frames.

# Atari 8-bit troubleshooting

- **Blue screen or BASIC prompt.** Load a .car with its header intact. Check the big-endian type and checksum, then inspect the six bytes at the end of the boot bank. Type 42 starts in the last bank and 110 in the first.
- **An executable opens as a cartridge.** Preserve .xex or .atr in the path or virtualName. A disk needs a boot sector. Allow more startup frames than a cartridge.
- **The controls do nothing.** Use port 0 on the RetroPad and B to fire. If you disabled OS interrupts, the OS joystick shadow registers are stale. Read PORTA and TRIG0 directly.
- **A scene breaks at one horizontal line.** Check for a 4 KiB ANTIC boundary. Set a fresh display address with LMS. Keep the display list out of a bank you replace.
- **A PAL game runs fast.** Set atari800_ntscpal to PAL on load and check the reported frame rate. The default is NTSC.
- **Wrong Atari target.** Atari 5200 .a52 games use the separate atari5200 plugin. The two systems map GTIA and POKEY to different addresses.

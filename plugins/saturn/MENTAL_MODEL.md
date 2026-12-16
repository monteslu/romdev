# Saturn C starter

Fork saturn/default. The starter uses a single SH-2 CPU and a fixed 320×224 display. Start begins a run. Tap left or right to change lanes, releasing between taps. Gold scores one, red costs a shield. The goal is twelve gems.

## Build and boot

Use romdev build with output run. The default C target uses big-endian SH-2 and a freestanding startup at 0x06004000. Use integer arithmetic and avoid functions that require a hosted C runtime. The disc builder emits 2048-byte sectors and an HLE bootstrap at 0x06002e00. Keep code and data below 0x060f0000. The Dreamcast libraries target a different ABI.

## Video and sound

VDP2 owns the static bitmap at 0x25e00000 with a 512-pixel stride. VDP1 reads commands from 0x25c00000 for the ship, gems, track lines and text. Keep the clipping and coordinate commands first and terminate the list. The main loop waits for VBlank before issuing draw commands. SCSP slots share a looping waveform in sound RAM. The SMPC port reads two controller banks.

## Verify

After 80 frames, press Start for six frames, wait 58, hold left for 25 and release for 12. The display should show one gem. Use frame screenshot and audioDebug record. The memory tool exposes HighWram at system_ram offset zero. Read 14 bytes at offset 0xff800 as seven little-endian 16-bit words. The fields are marker 0xbeef, mode, tick, signed ship x, score, shields and signed lane. Modes 0 through 3 mean title, racing, loss and victory. This host representation swaps byte pairs relative to SH-2 addresses.

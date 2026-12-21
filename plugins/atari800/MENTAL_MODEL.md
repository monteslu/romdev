# Atari 8-bit computer hardware

Fork `atari800/platformer`, `atari800/shmup`, `atari800/sports`, `atari800/puzzle` or `atari800/racing`. Use the returned testGameplay object with build. Change rules in main.s, hardware routines in arcade.inc and compressed art in scenery.inc. The standard build uses ca65 and ld65 in romdev.

## Machine and files

Load a .car cartridge, .xex executable or bootable .atr disk with loadMedia. Use the real extension. The default 800XL uses 64 KiB and NTSC. Set coreOptions when loading to select another profile.

```json
{"atari800_system":"400/800 (OS B)","atari800_ntscpal":"PAL"}
```

Other machine values include `800XL (64K)` and `130XE (128K)`. PAL runs at about 50 frames per second and NTSC at about 60. Adjust timers and note lengths for the chosen standard.

## Build and boot

The default 16 KiB cartridge occupies $8000–$BFFF. Put the six-byte footer at $BFFA in FOOTER, with the start address, bytes 0 and 4, then the init address. Have init return via RTS. The OS calls start after initialization. The builder adds the 16-byte CART header and checksum. Custom linker configurations supply the payload only.

| Payload | Type | Window | Bank at boot |
| --- | --- | --- | --- |
| 8 KiB | 1 | $A000–$BFFF | fixed |
| 16 KiB | 2 | $8000–$BFFF | fixed |
| 512 KiB J(atari)Cart | 110 | $A000–$BFFF | 0 |
| 1 MiB AtariMax | 42 | $A000–$BFFF | 127 |

For banked cartridges run the switch routine from RAM. Access $D500 plus the bank number. Code and graphics in the window change together. ANTIC can fetch the playfield from cartridge memory, so switch during blanking if it reads that window.

## Display, audio and input

The starters take over after boot and poll VCOUNT at $D40B. They disable OS interrupts, so read hardware directly. ANTIC reads a display list at the address in $D402/$D403. Mode E uses 40 bytes per 160-pixel row. Start another LMS instruction at a 4 KiB boundary. GTIA at $D000 controls player/missile graphics and color. POKEY at $D200 provides four sound channels. Write 3 to SKCTL ($D20F) before playing notes.

RetroPad port 0 drives joystick 1. Read PORTA ($D300) bits 0–3 for up, down, left and right. B is fire on TRIG0 ($D010) bit 0. Start, Select and L correspond to Start, Select and Option on CONSOL ($D01F) bits 0–2. These signals are active low. Keyboard input reaches the emulator through romdev keys.

## Test a change

Allow 240 frames for cartridge boot. In the starters, read system_ram at $80–$84 for X, Y, score, lives and mode (1 playing, 2 lost, 3 won). Use cpu read for PC, A, X, Y, SP and status. Take a frame screenshot, play a sequence, verify the state and test both restarts. Record the successful route with frame video.

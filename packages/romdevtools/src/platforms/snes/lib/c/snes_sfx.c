/* ── snes_sfx.c - SPC driver uploader + sfx + music dispatch ────────
 *
 * Direct C port of an assembly apu_upload routine. The protocol is well-known but
 * timing-sensitive - every byte transfer requires a handshake with
 * the SPC700 driver, which is why it's spelled out byte-by-byte here.
 *
 * Upload protocol (from Nintendo's "Audio Programming Manual"):
 *   1. Wait for SPC to write $AA $BB into ports 0+1 (its boot ROM
 *      handshake - says "I'm ready"). $2140 = $AA, $2141 = $BB.
 *   2. Write destination ARAM address into ports 2+3 ($2142/$2143).
 *   3. Write $01 to $2141 (kick command).
 *   4. Write $CC to $2140 and wait for SPC to echo it back. Now
 *      we're in upload mode.
 *   5. For each byte: write byte to $2141, write index (mod 256) to
 *      $2140, wait for SPC to echo the index.
 *   6. To finish: write final destination into $2142/$2143, $00 into
 *      $2141, then a "kick+2" command into $2140 telling SPC to
 *      jump to the new code.
 *
 * The driver, once running, watches $F4 (= main side's $2140) and
 * dispatches on edge-detected command changes.
 *
 * payload size is now read from the linker-defined
 * `apu_blob_end` symbol so the song table can grow without touching
 * this file. The music driver added music engine state + an extra
 * voice config (voice 1), bumping the driver from ~150 to ~230 bytes,
 * and song data lives at ARAM $5000 - so the upload payload jumped
 * from 9240 to ~20 KB.
 */

#include "snes_sfx.h"
#include <snes/sound.h>

/* The prebuilt SPC driver + sample bank + song table. Defined in
 * snes_sfx_data.asm via `.incbin "apu_blob.bin"`; the matching end
 * symbol lets us size the upload at runtime. */
extern const u8 apu_blob[];
extern const u8 apu_blob_end[];

#define APU_LOAD_ADDR  0x0200

/* EVERY wait below is BOUNDED. A wedged SPC (bad previous state, flaky
 * boot) must NEVER hang the main CPU here - pre-R7 the kick/per-byte/jump
 * waits were unbounded `while` spins, so a stalled upload froze the whole
 * game with a black screen (build succeeds, ROM boots, video never starts).
 * Now each spin times out and sfx_init returns a distinct nonzero code so
 * the caller can keep rendering (sound just won't play). ALWAYS call
 * sfx_init AFTER setScreenOn() and check the return - see snes_sfx.h. */
#define SFX_SPIN_LIMIT 0x8000u

u8 sfx_init_song(const u8 *song, u16 bytes) {
    u16 i;
    u16 to;
    u8 jmp_cmd;
    u16 blob_size = (u16)(apu_blob_end - apu_blob);
    /* Wait for SPC700 boot handshake - it writes $AA into $2140 and
     * $BB into $2141 once its internal ROM finishes initializing. */
    u16 timeout = 0xFFFF;
    /* The SPC reads rows from ARAM $5000. Replace only that tail of
     * the upload, keeping the driver and BRR samples intact. */
    if (song) {
        if (bytes < 4 || bytes > 0x3000 || song[bytes-1] || (bytes-1)%3) return 5;
        blob_size = 0x4E00 + bytes;
    }
    while (REG_APU0001 != 0xBBAA) {
        if (--timeout == 0) return 1;
    }

    /* Set destination address, kick command. */
    REG_APU0203 = APU_LOAD_ADDR;
    REG_APU01 = 0x01;

    /* Kick handshake - write $CC to $2140 and wait for echo (bounded). */
    REG_APU00 = 0xCC;
    to = SFX_SPIN_LIMIT;
    while (REG_APU00 != 0xCC) { if (--to == 0) return 2; }

    /* Transfer apu_blob byte by byte. Index in $2140 doubles as the
     * SPC's "ready for next byte" handshake (bounded per byte). */
    for (i = 0; i < blob_size; i++) {
        REG_APU01 = (i >= 0x4E00 && song) ? song[i-0x4E00] : apu_blob[i];
        REG_APU00 = (u8)(i & 0xFF);
        to = SFX_SPIN_LIMIT;
        while (REG_APU00 != (u8)(i & 0xFF)) { if (--to == 0) return 3; }
    }

    /* Finish: set entry-point address, $00 in $2141, then "index + 2"
     * in $2140 (must be nonzero - if it would be zero, bump it). */
    REG_APU0203 = APU_LOAD_ADDR;
    REG_APU01 = 0x00;
    jmp_cmd = (u8)((i + 2) & 0xFF);
    if (jmp_cmd == 0) jmp_cmd = 1;
    REG_APU00 = jmp_cmd;
    to = SFX_SPIN_LIMIT;
    while (REG_APU00 != jmp_cmd) { if (--to == 0) return 4; }

    return 0;
}

u8 sfx_init(void) {
    return sfx_init_song(0, 0);
}

void sfx_release(void) {
    REG_APU00 = 0;
}

void sfx_play(u8 cmd) {
    /* Release first so the driver's edge-detector sees a new event
     * even if the same cmd was sent last call. */
    REG_APU00 = 0;
    REG_APU00 = cmd;
}

void sfx_music_play(void) {
    /* Cmd 3 = start music. Release first for edge-detector. */
    REG_APU00 = 0;
    REG_APU00 = 3;
}

void sfx_music_stop(void) {
    /* Cmd 4 = stop music. */
    REG_APU00 = 0;
    REG_APU00 = 4;
}

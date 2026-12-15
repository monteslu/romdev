/* ── maxmod_demo.c - Game Boy Advance maxmod music demo ───────
 *
 * Plays a CC0 tracker module compiled into a Maxmod soundbank.
 * Demonstrates the canonical Maxmod boot dance:
 *
 *   1. Hook mmVBlank into the VBlank IRQ slot - Maxmod's per-frame
 *      mixer state advance depends on this firing every vblank.
 *   2. Call mmInitDefault(soundbank, channels) once at boot.
 *   3. Call mmFrame() once per frame (anywhere outside the IRQ).
 *   4. mmStart(MOD_<NAME>_FROM_HEADER, mode) to begin playback.
 *
 * Build via romdev:
 *   build({ output: "rom", 
 *     platform: "gba",
 *     language: "c",
 *     source:   <this file>,
 *     maxmod:   true,
 *     binaryIncludes: { "soundbank.bin": <bytes from chiptune_soundbank.bin> }
 *   })
 *
 * The maxmod link is opt-in via `maxmod: true`. The soundbank.bin must
 * be pre-built on the developer's machine with the bundled host tool:
 *
 *   build/maxmod/host/mmutil chiptune.xm -osoundbank.bin -hsoundbank.h
 *
 * (Source .xm tracker module + Node-based regenerator both live under
 *  romdev-platform-gba/share/gba/lib/maxmod/music/ - see make_chiptune_xm.js. The
 *  buildGbaC layer auto-emits a `.incbin "soundbank.bin"` asm stub
 *  exposing the soundbank under the global symbol `soundbank_bin`.)
 *
 * Why we don't include "soundbank.h" directly: the header just defines
 * MOD_CHIPTUNE = 0 (and similar IDs if more songs are present). We
 * inline the constant below to keep this template self-contained when
 * the user runs mmutil with a different .xm.
 */

#include <tonc.h>
#include <maxmod.h>

/* soundbank_bin is the symbol auto-defined by buildGbaC's incbin stub
 * when binaryIncludes contains "soundbank.bin". Treat it as a generic
 * byte pointer - Maxmod casts it internally. */
extern const u8 soundbank_bin[];

/* Module IDs come from the auto-generated soundbank.h. For the bundled
 * chiptune.xm built by mmutil there is exactly one entry: MOD_CHIPTUNE = 0.
 * Adjust if you regenerate with a differently-named .xm. */
#define MOD_CHIPTUNE 0

/* ── Backdrop tiles (4bpp) ───────────────────────────────────────────
 * Two solid-colour tiles so we can lay a starfield across the
 * whole BG1 map. Without a filled backdrop the screen is just the black
 * backdrop colour plus a few text glyphs - which reads as "blank". */
static const u32 tile_solid1[8] = {
    0x11111111, 0x11111111, 0x11111111, 0x11111111,
    0x11111111, 0x11111111, 0x11111111, 0x11111111,
};
static const u32 tile_solid2[8] = {
    0x11111111, 0x11111111, 0x11112111, 0x11123211,
    0x11112111, 0x11111111, 0x11111111, 0x11111111,
};

int main(void) {
    /* ── IRQ setup ── Maxmod requires mmVBlank() in the VBlank slot.
     * Without this, the mixer DMA buffers never get swapped and audio
     * hard-locks after the first buffer fill. Single most common
     * Maxmod gotcha. */
    irq_init(NULL);
    irq_add(II_VBLANK, mmVBlank);

    /* ── Filled starfield backdrop on BG1 ─────────────────────────
     * Lay a starfield across the whole 32x32 BG1 map so the
     * frame has real content behind the text instead of a flat black
     * backdrop (which reads as "blank"). Tiles → char-block 1, map →
     * screen-block 28 - clear of TTE's char-block 0 / screen-block 31. */
    pal_bg_mem[0] = CLR_BLACK;
    pal_bg_mem[1] = RGB15(2, 3, 9);   /* deep sky blue */
    pal_bg_mem[3] = RGB15(21,26,31);
    pal_bg_mem[2] = RGB15(9, 12, 19);    /* darker navy   */
    tonccpy(&tile_mem[1][1], tile_solid1, sizeof(tile_solid1));
    tonccpy(&tile_mem[1][2], tile_solid2, sizeof(tile_solid2));
    static const u32 bar[8] = {
        0x17777771,0x16666661,0x16666661,0x15555551,
        0x15555551,0x14444441,0x14444441,0x11111111
    };
    pal_bg_mem[4] = RGB15(8,9,24);
    pal_bg_mem[5] = RGB15(4,17,30);
    pal_bg_mem[6] = RGB15(7,27,30);
    pal_bg_mem[7] = RGB15(23,31,31);
    tonccpy(&tile_mem[1][3],bar,sizeof(bar));
    REG_BG1CNT = BG_CBB(1) | BG_SBB(28) | BG_REG_32x32 | BG_4BPP | BG_PRIO(3);
    {
        SCR_ENTRY *map = se_mem[28];
        int tx, ty;
        for (ty = 0; ty < 32; ty++)
            for (tx = 0; tx < 32; tx++)
                map[ty * 32 + tx] = SE_BUILD(1 + (((tx*13 + ty*5 + tx*ty) % 29) < 2), 0, 0, 0);
    }

    /* TTE setup so we can show a status banner. Standard Tonc setup.
     * TTE text on BG0 in front of the BG1 backdrop. */
    tte_init_chr4c_default(0, BG_CBB(0) | BG_SBB(31));
    REG_BG0CNT |= BG_PRIO(0);          /* text in front of the backdrop */
    REG_DISPCNT = DCNT_MODE0 | DCNT_BG0 | DCNT_BG1;

    tte_write("#{P:84,24}MAXMOD");
    tte_write("#{P:84,48}PLAYING");
    tte_write("#{P:46,128}START PAUSE   A RESTART");
    unsigned frame = 0;

    /* ── Maxmod boot ─────────────────────────────────────────────────
     * 8 channels is plenty for chip music. The library allocates
     * channel state from its own static pool; mmInitDefault picks
     * sensible defaults for GBA (Direct Sound A, 16384 Hz mix rate). */
    mmInitDefault((mm_addr)soundbank_bin, 8);

    /* Kick off the song in looping mode. */
    mmStart(MOD_CHIPTUNE, MM_PLAY_LOOP);

    int paused = 0;
    int prev_keys = 0;

    while (1) {
        VBlankIntrWait();

        /* Maxmod mixer step - MUST be called once per frame from main
         * context (not from IRQ). The vblank IRQ handler (mmVBlank)
         * only flips the double buffers; the actual song advance + new
         * sample generation happens here. */
        mmFrame();

        /* Edge-detect START to toggle pause. key_poll-based input would
         * also work, but raw REG_KEYS keeps this template's runtime
         * deps to just <maxmod.h> + <tonc.h> with no extra setup. */
        int keys = ~REG_KEYS & KEY_ANY;
        int rising = keys & ~prev_keys;
        if (rising & KEY_START) {
            paused ^= 1;
            if (paused) mmPause();
            else        mmResume();
        }
        if (rising & KEY_A) {
            mmStart(MOD_CHIPTUNE, MM_PLAY_LOOP);
            frame = paused = 0;
        }
        if (rising & (KEY_START | KEY_A)) {
            tte_erase_rect(84,48,160,58);
            tte_write(paused ? "#{P:84,48}PAUSED" : "#{P:84,48}PLAYING");
        }
        /* A scrolling marquee. It freezes on pause along with the mixer. */
        if (!paused) {
            SCR_ENTRY *map = se_mem[28];
            ++frame;
            for (int x = 4; x < 26; ++x) {
                int height = 1 + ((frame/4 + x*3) & 3);
                for (int y = 0; y < 4; ++y)
                    map[(12-y)*32+x] = SE_BUILD(y < height ? 3 : 1,0,0,0);
            }
        }
        prev_keys = keys;
    }
    return 0;
}

/*
 * sprite_move/main.c - PS1 starter (mips-elf-gcc + the bundled psx.h helper).
 *
 * Boots a visible 320x240 display and animates a colored box bouncing around the
 * screen - the canonical "GPU is alive, here's a moving primitive" PS1 starter.
 * The smallest use of the helper lib: psx_init (GPU bring-up), psx_clear + psx_rect
 * (a 2D rectangle on the HUD layer), psx_vsync (send the frame, wait, swap buffers).
 * The five genre examples next to this one show the 3D side.
 *
 * Build with: build({ platform:"ps1", language:"c" }) - language defaults to C.
 * Output is a PS-EXE loaded at 0x80010000; main() loops forever
 * (no OS to return to).
 *
 * PS1 NOTE: there is no tile/sprite/nametable hardware - the GPU draws polygons
 * into a framebuffer. A "sprite" here is a textured/flat quad you draw each frame.
 */
#include "psx.h"

int main(void)
{
    int x = 40, y = 40, dx = 2, dy = 2;
    const int W = 32, H = 32;

    static const unsigned short song[16] = {
        262,330,392,494,440,392,330,0,294,370,440,523,392,494,587,0
    };
    unsigned previous=0;
    psx_init();

    for (;;) {
        unsigned pad=psx_pad();
        if (pad & ~previous & PAD_ACTION) { dx=-dx; psx_cue(988); }
        previous=pad;
        /* move + bounce */
        x += dx; y += dy;
        if (x < 0 || x + W > 320) { dx = -dx; psx_cue(523); }
        if (y < 0 || y + H > 240) { dy = -dy; psx_cue(784); }
        if (x < 0) x = 0;
        if (x + W > 320) x = 320 - W;
        if (y < 0) y = 0;
        if (y + H > 240) y = 240 - H;

        psx_clear(RGB(20, 30, 60));            /* deep-blue background */
        for (int i=4;i>0;i--)
            psx_rect(x+8-i*dx*3, y+8-i*dy*3, 16, 16, RGB(18,110-i*16,210-i*26));
        psx_rect(x, y, W, H, RGB(255, 180, 40)); /* the bouncing box */
        psx_rect(x+4, y+4, 24, 3, RGB(255,242,154));
        psx_rect(x+6, y+11, 20, 10, RGB(16,38,62));
        psx_rect(x+10,y+13,3,5,RGB(99,237,220));
        psx_rect(x+19,y+13,3,5,RGB(99,237,220));
        psx_text(85,213,"CROSS TO REVERSE",RGB(200,240,250));
        psx_music(song,6);
        psx_vsync();
    }
    return 0;
}

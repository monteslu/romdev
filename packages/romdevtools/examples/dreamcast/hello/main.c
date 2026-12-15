/* dchello - a minimal Dreamcast homebrew that draws a recognizable test pattern,
 * proving the romdev DC pipeline renders program-controlled graphics end-to-end. */
#include "dc.h"

/* Three test tones for the controller lights. AICA voice 0 loops a
 * 128-sample triangle. Keep the voice muted until a key is held. */
#define AICA(o) (*(volatile u32 *)(0xa0700000u+(o)))
static void sound_init(void) {
    volatile short *samples=(volatile short *)0xa0810000u;
    for (int i=0;i<128;i++) samples[i]=((i<64?i:127-i)-32)*128;
    AICA(0x2800)=15;
    AICA(4)=0; AICA(8)=0; AICA(12)=128;
    AICA(16)=31; AICA(20)=31;
    AICA(36)=0xf00; AICA(40)=0xff20;
    AICA(0)=0xc201;
}

void main(void) {
    dc_video_init();
    sound_init();

    /* Clear to a dark blue background. */
    dc_clear(dc_rgb(16, 24, 64));

    /* Three solid bars (red, green, blue) - distinct, easy to verify in a screenshot. */
    dc_rect(64, 80, 160, 320, dc_rgb(220, 40, 40));    /* red   */
    dc_rect(240, 80, 160, 320, dc_rgb(40, 200, 60));   /* green */
    dc_rect(416, 80, 160, 320, dc_rgb(50, 90, 230));   /* blue  */

    /* A white frame around the screen. */
    dc_rect(0, 0, DC_W, 4, dc_rgb(255, 255, 255));
    dc_rect(0, DC_H - 4, DC_W, 4, dc_rgb(255, 255, 255));
    dc_rect(0, 0, 4, DC_H, dc_rgb(255, 255, 255));
    dc_rect(DC_W - 4, 0, 4, DC_H, dc_rgb(255, 255, 255));

    /* Framebuffer calibration ticks and a simple Maple input check.
     * Light a marker under each bar with left, a face button or right. */
    for (int x=64;x<576;x+=16) dc_rect(x,52,2,x%64?6:14,dc_rgb(90,192,224));
    for (int i=0;i<3;i++) {
        dc_rect(64+i*176,80,160,6,dc_rgb(235,238,255));
        dc_rect(64+i*176,393,160,7,dc_rgb(15,20,39));
    }
    for (;;) {
        unsigned pad=dc_pad();
        unsigned keys[3]={DC_BTN_LEFT,DC_BTN_A|DC_BTN_B,DC_BTN_RIGHT};
        unsigned tone=0;
        for (int i=0;i<3;i++) {
            if (pad&keys[i]) tone=i+1;
            dc_rect(114+176*i,424,60,12,(pad&keys[i])?0xffff:dc_rgb(39,78,126));
        }
        AICA(24)=tone==1?0:tone==2?266:512;
        AICA(40)=tone?0x0820:0xff20;
    }
}

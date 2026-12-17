#include "gb_hardware.h"
#include "gb_runtime.h"
#include "art.h"
#define COURT 160
#define FLOOR_Y 120
static uint8_t slot_id;
static const uint16_t ink[12]={0x1841,0x10ae,0x0b5f,0x7fff,0,0x180c,0x319f,0x7fff,0,0x4910,0x7614,0x7fbf};
static void put_tile(int x,int y,int tile,int pal) {
    oam_set(slot_id++,y+16,x+8,tile,pal);
}
#include "game.h"
void main(void) {
    uint16_t i, sky=73;
    uint8_t pad,x,y,tile;
    lcd_init_default();
    enable_vblank_irq();
    sound_init();
    wait_vblank();
    LCDC=0;
    VBK=0;
    memcpy_vram((void *)0x8000,orchard_tiles,sizeof(orchard_tiles));
    for (i=0;i<1024;i++) {
        sky=sky*109+89;
        x=i%32; y=i/32;
        tile=(y>=5 && y<14 && (sky>>10)<6)?19+(sky>>4)%5:0;
        if (x>=14 && x<17 && y>=5 && y<8) tile=24+(y-5)*3+x-14;
        ((volatile uint8_t *)0x9800)[i]=tile;
    }
    VBK=1;
    for (i=0;i<1024;i++) ((volatile uint8_t *)0x9800)[i]=0;
    VBK=0;
    BCPS=OCPS=0x80;
    for (i=0;i<12;i++) {
        OCPD=ink[i]; OCPD=ink[i]>>8;
        if (i<4) { BCPD=0x41+2*i; BCPD=0x18+0x19*i; }
    }
    reset_round();
    LCDC=0x93;
    for (;;) {
        pad=joypad_read();
        advance_round(!!(pad&PAD_RIGHT)-!!(pad&PAD_LEFT),pad&(PAD_START|PAD_A));
        if (cue_id==1) sound_play_tone(0,1810,6);
        if (cue_id==2) sound_play_noise(9);
        oam_clear();
        slot_id=0;
        draw_round();
        wait_vblank();
        oam_dma_flush();
    }
}

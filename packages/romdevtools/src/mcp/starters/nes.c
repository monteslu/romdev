#include "nes_runtime.h"
#include "art.h"
#define COURT 256
#define FLOOR_Y 198
static const uint8_t colors[32] = {
    15,1,17,33, 15,1,17,33, 15,1,17,33, 15,1,17,33,
    15,7,40,48, 15,6,22,48, 15,2,19,34, 15,1,17,33
};
static void put_tile(int x,int y,int tile,int pal) { oam_spr(x,y,tile,pal); }
#include "game.h"
void main(void) {
    uint16_t i, sky=173;
    uint8_t pad,x,y,tile;
    ppu_off();
    chr_ram_upload(0,orchard_tiles,sizeof(orchard_tiles));
    chr_ram_upload(0x1000,orchard_tiles,sizeof(orchard_tiles));
    palette_load(colors);
    for (i=0;i<1024;i++) {
        sky = sky*109+89;
        x=i%32; y=i/32;
        tile=(y>=5 && y<23 && (sky>>10)<4) ? 19+(sky>>4)%5 : 0;
        if (x>=24 && x<27 && y>=6 && y<9) tile=24+(y-6)*3+x-24;
        vram_unsafe_set(0x2000+i,tile);
    }
    ppu_scroll(0,0);
    sound_init();
    reset_round();
    oam_clear();
    ppu_on_all();
    for (;;) {
        pad=pad_poll(0);
        advance_round(!!(pad&PAD_RIGHT)-!!(pad&PAD_LEFT),pad&(PAD_START|PAD_A));
        if (cue_id==1) sound_play_tone(0,180,9,6);
        if (cue_id==2) sound_play_noise(6,11,10);
        sound_music_tick();
        oam_clear();
        draw_round();
        ppu_wait_nmi();
    }
}

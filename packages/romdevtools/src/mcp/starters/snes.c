#include <snes.h>
#include "snes_sfx.c"
#include "art.h"
#define COURT 256
#define FLOOR_Y 190
static u16 slot_id;
static u16 ink[48]={0,0x10ae,0x0b5f,0x7fff,0,0,0,0,0,0,0,0,0,0,0,0,
 0,0x180c,0x319f,0x7fff,0,0,0,0,0,0,0,0,0,0,0,0,0,0x4910,0x7614,0x7fbf};
static void put_tile(int x,int y,int tile,int pal) {
    oamSet(slot_id,x,y,3,0,0,tile,pal);
    oamSetEx(slot_id,OBJ_SMALL,OBJ_SHOW);
    slot_id+=4;
}
#include "game.h"
static const u8 song[]={12,76,4,6,28,5,6,20,6,12,28,5,12,168,7,6,152,8,6,168,7,12,210,6,0};
int main(void) {
    u16 pad,i,sky=127;
    u8 ready;
    setMode(BG_MODE1,0);
    bgSetDisable(0);
    bgSetDisable(1);
    bgSetDisable(2);
    setPaletteColor(0,RGB5(2,3,9));
    oamInitGfxSet((u8*)orchard_tiles,sizeof(orchard_tiles),(u8*)ink,sizeof(ink),0,0,OBJ_SIZE8_L16);
    slot_id=64;
    for (i=0;i<32;i++) {
        sky=sky*109+89;
        put_tile(sky%248,42+(sky>>8)%132,19+(sky>>4)%5,2);
    }
    for (i=0;i<9;i++) put_tile(192+8*(i%3),48+8*(i/3),24+i,2);
    phase=previous_key=0;
    reset_round();
    setScreenOn();
    WaitForVBlank();
    ready=(sfx_init_song(song,sizeof(song))==0);
    WaitForVBlank();
    if (ready) sfx_music_play();
    while (1) {
        pad=padsCurrent(0);
        advance_round(!!(pad&KEY_RIGHT)-!!(pad&KEY_LEFT),pad&(KEY_START|KEY_A));
        if (ready && cue_id) sfx_play(cue_id);
        slot_id=0;
        draw_round();
        while (slot_id<64) {
            oamSetEx(slot_id,OBJ_SMALL,OBJ_HIDE);
            slot_id+=4;
        }
        oamUpdate();
        WaitForVBlank();
    }
    return 0;
}

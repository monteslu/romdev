#include <genesis.h>
#include "arcade.h"
#include "art.h"
#define COURT 320
#define FLOOR_Y 192
static u16 slot_id;
static void put_tile(int x,int y,int tile,int pal) {
    VDP_setSprite(slot_id++,x,y,SPRITE_SIZE(1,1),TILE_ATTR_FULL(pal,1,0,0,TILE_USER_INDEX+tile));
}
#include "game.h"
int main(bool hard) {
    u16 pad, i, sky=513;
    (void)hard;
    VDP_loadTileData(orchard_tiles,TILE_USER_INDEX,33,CPU);
    PAL_setColor(0,0x200);
    PAL_setColor(1,0x248); PAL_setColor(2,0x2AE); PAL_setColor(3,0xCEE);
    PAL_setColor(17,0x426); PAL_setColor(18,0x64E); PAL_setColor(19,0xEEE);
    PAL_setColor(33,0x644); PAL_setColor(34,0xC86); PAL_setColor(35,0xEEA);
    for (i=0;i<37;i++) {
        sky=sky*109+89;
        VDP_setTileMapXY(BG_B,TILE_ATTR_FULL(PAL2,0,0,0,TILE_USER_INDEX+19+((sky>>4)%5)),sky%40,5+(sky>>9)%18);
    }
    for (i=0;i<9;i++)
        VDP_setTileMapXY(BG_B,TILE_ATTR_FULL(PAL2,0,0,0,TILE_USER_INDEX+24+i),29+i%3,6+i/3);
    reset_round();
    music_start(9,"10305306305030201030503760504302");
    while (TRUE) {
        pad=JOY_readJoypad(JOY_1);
        advance_round(!!(pad&BUTTON_RIGHT)-!!(pad&BUTTON_LEFT),pad&(BUTTON_A|BUTTON_START));
        if (cue_id==1) chime(880,8);
        if (cue_id==2) impact(12);
        music_frame();
        slot_id=0;
        draw_round();
        VDP_linkSprites(0,slot_id);
        VDP_updateSprites(slot_id,DMA_QUEUE);
        SYS_doVBlankProcess();
    }
    return 0;
}

#include "arcade.h"
#include "art.h"
#define COURT 320
#define FLOOR_Y 166
int ink[12]={0,6,14,15,0,4,12,15,0,8,9,11};
void put_tile(int x,int y,int tile,int pal) {
    int i,c;
    for (i=0;i<64;i++) {
        c=orchard_tiles[tile*64+i];
        if (c) fill(x+i%8,y+i/8,1,1,ink[pal*4+c]);
    }
}
#include "game.h"
int main(void) {
    int i,x,y,r;
    setup();
    begin(1,"MOON HARVEST","ARROWS MOVE    SPACE START    ESC EXIT");
    /* Replace the stock skyline with a mountain lake at dusk. */
    fill(0,12,320,178,0);
    r=107;
    for (i=0;i<5;i++) fill(0,45+10*i,320,10,i+1);
    for (i=0;i<45;i++) {
        r=(r*109+89)%251;
        fill(4+(r*13)%310,14+(r*37)%56,1,1,7);
    }
    for (i=0;i<9;i++) put_tile(230+8*(i%3),36+8*(i/3),24+i,2);
    for (x=0;x<320;x++) {
        r=(r*109+89)%251;
        y=limit(58+dist(x-59)/2,0,99);
        if (68+dist(x-136)/3<y) y=68+dist(x-136)/3;
        if (56+dist(x-283)*2/3<y) y=56+dist(x-283)*2/3;
        y+=r%4;
        fill(x,y,1,106-y,1);
    }
    for (i=0;i<35;i++) {
        r=(r*109+89)%251;
        fill(10+(r*41)%290,107+r%50,1+r%10,1,i%3?1:3);
    }
    save_sky();
    reset_round();
    while (playing()) {
        advance_round(steer(),action);
        if (cue_id) effect(cue_id==1);
        prepare();
        draw_round();
        if (phase==2) label(16,14,15,"GAME OVER");
    }
    return 0;
}

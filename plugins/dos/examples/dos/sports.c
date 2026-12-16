/* Solar Rally. Angle a return with the edge of your paddle. */
#define TUNE 385,485,577,485,432,577,726,647,343,432,514,686,385,514,577,485
#define TEMPO 9
#include "arcade.h"
int main(void) {
    int x,y,dx,dy,player,rival,serve,i,oldx,oldy;
    setup();
restart:
    begin(2,"SOLAR RALLY","UP/DOWN SLIDE   SPACE SERVE   FIRST 5");
    player=rival=102; serve=1;
    while(playing()) {
        if(again()) goto restart;
        if(result) continue;
        player=limit(player+4*(held(DOWN)-held(UP)),36,164);
        if(serve) { x=27; y=player; dx=3; dy=-2; if(pressed) serve=0; }
        oldx=x; oldy=y;
        if(!serve) {
            x+=dx; y+=dy;
            if(y<23 || y>178) { dy=-dy; y=limit(y,23,178); }
            if(tick%4 && dist(y-rival)>4) rival=limit(rival+(y>rival?2:-2),36,164);
            if(dx<0 && x<=24 && oldx>24 && dist(y-player)<=20) {
                dx=4; dy=(y-player)/4; if(!dy) dy=1; effect(1);
            }
            if(dx>0 && x>=295 && oldx<295 && dist(y-rival)<=18) {
                dx=-4; dy=(y-rival)/4; if(!dy) dy=-2; effect(1);
            }
            if(x<3 || x>316) {
                if(x>316) score++; else damage++;
                effect(x>316); serve=1;
                if(score>=5 || damage>=5) result=score>=5?1:-1;
            }
        }
        prepare();
        fill(8,17,304,2,11); fill(8,182,304,2,13);
        for(i=23;i<180;i+=10) fill(159,i,2,4,7);
        fill(14,player-17,8,35,8); fill(19,player-16,3,33,11);
        fill(298,rival-16,8,33,5); fill(298,rival-15,3,31,13);
        fill(oldx-3,oldy-3,7,7,6); star(x,y,14);
        meter(4,1,score,5,11); meter(231,1,damage,5,13);
    }
    return 0;
}

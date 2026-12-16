/* Edit game.h first. Hold Right + Space across the islands, then reverse.
   Collect the stars and land on the green dock. Space restarts after release. */
#include "dos.h"
#include "game.h"
#include "art.h"

int main(void) {
    int x,y,vy,i,jump,latch,ground,old,life,tick,tone,count,ending,beat;
    int got[5];
    video(19);
    keys_start();
restart:
    life=LIVES;
    tick=ending=beat=tone=0;
    latch=1;
    scene();
respawn:
    x=START_X; y=DECK-16; vy=0; ground=1; count=0;
    for (i=0;i<5;i++) got[i]=0;
    sound(0);
    for (;;) {
        wait_vga();
        if (held(KEY_ESC)) break;
        jump=held(KEY_SPACE);
        if (ending) {
            if (beat<32) {
                if (!(beat%8)) sound(chord[ending>0 ? beat/8 : 3-beat/8]);
                if (++beat==32) sound(0);
            }
            if (jump && !latch) goto restart;
            latch=jump;
            continue;
        }
        latch=jump;
        tick=(tick+1)%128;
        if (tone && --tone==0) sound(0);
        if (!tone && !(tick%8)) sound(tune[tick/8]);
        if (jump && ground) { vy=-JUMP; sound(3400); tone=3; }
        x+=SPEED*((held(KEY_D)||held(KEY_RIGHT))-(held(KEY_A)||held(KEY_LEFT)));
        if (x<0) x=0;
        if (x>308) x=308;
        old=y;
        y+=++vy;
        ground=0;
        if (old+16<=DECK && y+16>=DECK && vy>0) {
            for (i=0;i<5;i++) {
                if (x+12>ledge[i] && x<ledge[i]+span[i]) {
                    ground=1; vy=0; y=DECK-16;
                }
            }
        }
        if (y>=200) {
            if (--life) goto respawn;
            ending=-1;
            result(0);
            continue;
        }
        restore_sky();
        for (i=0;i<PICKUP_GOAL;i++) {
            if (!got[i] && x+12>star_x[i] && x<star_x[i]+8 &&
                    y+16>star_y[i] && y<star_y[i]+8) {
                got[i]=1; count++; sound(1600); tone=5;
            }
            if (!got[i]) sparkle(star_x[i],star_y[i],tick);
            fill(241+14*i,10,10,4,got[i] ? 14 : 8);
        }
        for (i=0;i<life;i++) fill(144+i*10,10,7,4,13);
        if (count==PICKUP_GOAL) {
            if (!RETURN_HOME || (ground && x<ledge[0]+span[0])) { ending=1; result(1); }
            else fill(8,DECK-34,15,2,14);
        }
        pilot(x,y,tick);
    }
    sound(0);
    keys_stop();
    video(3);
    return 0;
}

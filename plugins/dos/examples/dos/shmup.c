/* Night Orchard. Sweep four waves before three drones get through. */
#define TUNE 343,514,577,514,408,514,612,514,306,458,514,458,385,514,577,647
#define TEMPO 8
#include "arcade.h"
int main(void) {
    int x,bx,by,i,u,v,mask,wave,phase;
    setup();
restart:
    begin(1,"NIGHT ORCHARD","LEFT/RIGHT MOVE    SPACE FIRE");
    x=160; by=0; mask=31; wave=phase=0;
    while(playing()) {
        if(again()) goto restart;
        if(result) continue;
        x=limit(x+steer()*4,12,307);
        if(action && !by) { bx=x; by=161; }
        if(by) { by-=6; if(by<15) by=0; }
        prepare();
        phase++;
        for(i=0;i<5;i++) if(mask&(1<<i)) {
            u=48+i*56+dist(phase%96-48)-24;
            v=21+phase/(4-wave/2)+(i%2)*13;
            if(by && dist(u-bx)<12 && dist(v-by)<10) {
                by=0; mask-=1<<i; score++; effect(1);
                star(u,v,14); continue;
            }
            if(v>162) {
                mask-=1<<i; damage++; effect(0);
                if(damage>=3) result=-1;
                continue;
            }
            fill(u-10,v-2,21,6,5); fill(u-7,v-5,15,7,13);
            fill(u-4,v-4,9,4,1); fill(u-2,v-3,5,2,14);
            fill(u-9,v+3,3,phase%4+1,12); fill(u+7,v+3,3,phase%4+1,12);
        }
        if(!mask && !result) { if(++wave==4) result=1; phase=0; mask=31; }
        if(by) { fill(bx-1,by,3,9,11); fill(bx,by,1,6,15); }
        for(i=0;i<11;i++) fill(x-i,162+i,i*2+1,1,i<6?11:8);
        fill(x-2,165,5,9,15); fill(x-1,174,3,4+tick%5,14);
        meter(4,1,score,20,11); meter(231,1,3-damage,3,13);
    }
    return 0;
}

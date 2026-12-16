/* Causeway 84. Weave between rivals. Brake to line up a clean pass. */
#define TEMPO 7
#include "arcade.h"
void car(int x,int y,int w,int paint) {
    fill(x-w,y-w,w*2,w,0);
    fill(x-w+1,y-w-1,w*2-2,w-2,paint);
    fill(x-w/2,y-w-4,w,5,paint);
    fill(x-w/2+1,y-w-3,w-2,3,1);
    fill(x-w+1,y-w+2,w/2,2,14);
    fill(x+w/2-1,y-w+2,w/2,2,14);
    fill(x-2,y-6,4,2,15);
}
int main(void) {
    int x,y,z,c,road,lane,w,i,angle,speed,clock,passed;
    setup();
restart:
    begin(0,"CAUSEWAY 84","STEER L/R   SPACE BRAKE   PASS 12");
    x=160; z=clock=passed=0;
    while(playing()) {
        if(again()) goto restart;
        if(result) continue;
        speed=action?1:3;
        x=limit(x+steer()*4,40,280);
        clock=(clock+speed)%2880; z+=speed;
        angle=dist(clock/4%160-80)-40;
        prepare();
        for(i=0;i<84;i+=3) {
            c=160+angle*(84-i)/84; road=25+i;
            fill(c-road-5,104+i,2*road+10,3,(i+clock/3)%16<8?13:15);
            fill(c-road,104+i,2*road,3,8);
            if((clock/2-i+96)%18<10) {
                fill(c-road/3,104+i,2,3,15);
                fill(c+road/3,104+i,2,3,15);
            }
        }
        lane=(passed*7+passed/3+1)%3-1;
        y=z/4; w=5+y/7;
        c=160+angle*(84-y)/84+lane*(25+y)*2/3;
        car(c,106+y,w,13);
        car(x,182,16,11);
        if(z>=280 && z-speed<280) {
            if(dist(x-c)<30 || dist(x-160)>85) {
                damage++; effect(0); if(damage==3) result=-1;
            } else { score++; effect(1); if(score==12) result=1; }
        }
        if(z>=330) { passed++; z=0; }
        meter(4,1,score,12,10); meter(231,1,3-damage,3,14);
    }
    return 0;
}

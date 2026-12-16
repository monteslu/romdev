// Cloudbound. Collect five crystals and climb into the gate.
#include "arcade.h"
#define GAME_TITLE "CLOUDBOUND"
#define JUMP 11
static const int ledge[]={0,78,166,102,22,96,185};
static const int floorY[]={367,337,308,278,248,218,184};
static void courier(int x,int y,int dir,int air) {
    box(x-6,y-14,13,10,INK);box(x-5,y-16,11,3,PINK);
    box(x-5,y-13,11,7,GOLD);box(x+dir*2-2,y-12,5,3,INK);
    box(x+dir*2,y-12,2,2,WHITE);box(x-5,y-6,11,4,PINK);
    box(x-5,y-2,4,2,WHITE);box(x+2,y-(air?4:2),4,2,WHITE);
    box(x-(dir>0?12:0),y-7,12,2,PINK);
}
int main(void) {
    setup(GAME_TITLE,"FIVE GEMS THEN THE GATE","STEER   A TO JUMP   OR TAP",1);
    for(int i=0;i<7;i++){
        int x=ledge[i],y=floorY[i],w=i?56:68;
        box(x,y,w,9,BLUE);box(x,y,w,2,ICE);
        for(int k=4;k<w-8;k+=9)box(x+k,y+4,6,3,INK);
        box(x+5,y+9,w-10,3,INK);
    }
    box(204,166,18,18,INK);box(206,168,14,16,BLUE);
    freeze();
    for(;;){
        int x=28,y=367,vy=0,ground=1,dir=1,have=0,score=0,hp=3;
        while(hp){
            frame();
            box(x-12,y-16,25,16,0);
            int run=!!(keys&RIGHT)-!!(keys&LEFT);
            if(pen)run=tx>x+3?1:tx<x-3?-1:0;
            if(run)dir=run;
            if(ground&&((press&A)||tap)){vy=-JUMP;sound(3);}
            x=clamp(x+run*4,12,243);
            int old=y;y+=++vy;ground=0;
            for(int i=0;i<7;i++) {
                if(vy>0&&old<=floorY[i]&&y>=floorY[i]&&x>=ledge[i]-4&&x<ledge[i]+(i?60:72)){
                    y=floorY[i];vy=0;ground=i+1;
                }
            }
            for(int i=1;i<=5;i++){
                int cx=ledge[i]+28,cy=floorY[i]-14;
                if(!(have&(1<<i))){
                    if(dist(cx,x)<13&&dist(cy,y-9)<14){
                        box(cx-6,cy-6,13,13,0);have|=1<<i;score++;sound(1);
                    } else gem(cx,cy,GOLD);
                }
            }
            if(y>405){hp--;x=28;y=367;vy=0;ground=1;sound(2);}
            box(206,168,14,16,score==5?LIME:BLUE);
            meter(score,5,hp);courier(x,y,dir,!ground);
            if(score==5&&ground==7&&dist(x,213)<14)break;
        }
        finish(hp>0);
    }
}

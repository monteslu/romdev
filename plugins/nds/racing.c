// Jet Mile. Each clean overtake brings faster traffic.
#include "arcade.h"
#define GAME_TITLE "JET MILE"
#define TARGET 10
static int lane(int i,int y){return 128+(i-1)*(39+((y-192)>>2));}
static void car(int x,int y,int color) {
    box(x-13,y-14,27,10,INK);box(x-13,y+6,27,10,INK);
    box(x-10,y-18,21,37,color);box(x-8,y-20,17,40,color);
    box(x-2,y-20,4,40,WHITE);box(x-8,y-10,17,16,INK);
    box(x-6,y-8,13,6,BLUE);box(x-6,y-8,6,2,ICE);
    box(x-11,y+11,23,3,INK);
    for(int i=-1;i<=1;i+=2){
        box(x+i*7-2,y-17,5,3,WHITE);box(x+i*7-2,y+15,5,3,PINK);
    }
}
int main(void) {
    setup(GAME_TITLE,"TEN CLEAN PASSES","LEFT RIGHT CHANGE LANE   OR TAP",4);
    for(int y=192;y<384;y++){
        int w=58+(((y-192)*3)>>3);
        box(128-w,y,w*2,1,RGB(5,5,10));
        box(128-w,y,5,1,y&8?WHITE:PINK);
        box(123+w,y,5,1,y&8?WHITE:PINK);
    }
    freeze();
    for(;;){
        int player=1,cpu=0,y=212,hp=3,score=0,flash=0,scroll=0;
        unsigned seed=7;
        while(hp&&score<TARGET){
            frame();
            box(lane(player,351)-14,331,29,46,0);
            box(lane(cpu,y)-14,y-20,29,40,0);
            player=clamp(player+!!(press&RIGHT)-!!(press&LEFT),0,2);
            if(pen)player=tx<86?0:tx>169?2:1;
            int speed=3+(score>>1);
            scroll+=speed;y+=speed;
            if(y>=344){
                if(player==cpu){hp--;flash=12;sound(2);}
                else {score++;sound(1);}
                seed=seed*1664525u+1013904223u;cpu=((seed>>24)*3)>>8;
                y=212;
            }
            for(int j=192;j<384;j++){
                int d=(39+((j-192)>>2))>>1;
                int c=((j-scroll)&31)<14?WHITE:RGB(5,5,10);
                box(127-d,j,2,1,c);box(127+d,j,2,1,c);
            }
            car(lane(cpu,y),y,GOLD);car(lane(player,351),351,flash?PINK:ICE);
            box(lane(player,351)-4,371,8,2+(scroll&3),GOLD);
            if(flash)flash--;
            for(int i=0;i<3;i++)box(17+30*i,90,24,15,i==cpu?GOLD:BLUE);
            meter(score,TARGET,hp);
        }
        finish(score==TARGET);
    }
}

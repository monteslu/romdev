// Reef Rally. Offset a return to put spin on the ball.
#include "arcade.h"
#define GAME_TITLE "REEF RALLY"
#define TARGET 5
static void paddle(int x,int y,int c){
    box(x-25,y,50,9,INK);box(x-23,y+1,46,6,c);
    box(x-16,y+1,32,2,WHITE);box(x-4,y+4,8,3,BLUE);
}
int main(void) {
    setup(GAME_TITLE,"FIVE GOALS   THREE LIVES","SLIDE OR STEER   EDGE HITS ADD SPIN",3);
    for(int y=202;y<376;y++)box(15,y,226,1,RGB(2,8+((y>>4)&3),14));
    for(int i=0;i<2;i++)box(12+229*i,201,3,176,ICE);
    for(int x=20;x<240;x+=12)box(x,286,6,2,ICE);
    for(int y=-26;y<=26;y++)for(int x=-26;x<=26;x++){
        int d=x*x+y*y;if(d>560&&d<640)box(128+x,287+y,1,1,BLUE);
    }
    freeze();
    for(;;){
        int x=128,y=287,dx=2,dy=3,user=128,cpu=128,score=0,hp=3,delay=28,rally=0;
        while(hp&&score<TARGET){
            frame();
            box(x-5,y-5,11,11,0);box(user-25,357,50,9,0);box(cpu-25,208,50,9,0);
            user=pen?clamp(tx,40,216):clamp(user+5*(!!(keys&RIGHT)-!!(keys&LEFT)),40,216);
            cpu=clamp(cpu+clamp(x-cpu,-2,2),40,216);
            if(delay)delay--;
            else {
                x+=dx;y+=dy;
                if(x<=20||x>=236){dx=-dx;x=clamp(x,20,236);sound(3);}
                if(dy>0&&y>=352&&y<360&&dist(x,user)<28){
                    dx=clamp((x-user)>>2,-5,5);if(!dx)dx=1;
                    dy=-3-(rally>2);rally++;sound(1);
                }
                if(dy<0&&y<=222&&y>215&&dist(x,cpu)<28){
                    dy=-dy;dx=clamp(dx,-3,3);sound(3);
                }
                if(y<200||y>378){
                    if(y<200){score++;sound(4);}else{hp--;sound(2);}
                    x=128;y=287;dx=tick&1?2:-2;dy=3;delay=25;rally=0;
                }
            }
            paddle(user,357,ICE);paddle(cpu,208,PINK);
            box(x-4,y-4,9,9,GOLD);box(x-2,y-3,4,4,WHITE);
            meter(score,TARGET,hp);
        }
        finish(score==TARGET);
    }
}

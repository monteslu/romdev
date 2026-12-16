// Nova Wasp. Trace each diving fighter across the hinge and intercept it.
#include "arcade.h"
#define GAME_TITLE "NOVA WASP"
#define TARGET 12
static void fighter(int x,int y,int enemy) {
    int c=enemy?PINK:ICE,d=enemy?-1:1;
    for(int i=-8;i<8;i++){
        int w=3+(i+8)/2;
        box(x-w,y+i*d,2*w+1,1,i>2?c:BLUE);
    }
    box(x-3,y-6,7,12,c);box(x-1,y-4,3,6,WHITE);
    for(int j=-1;j<=1;j+=2){
        box(x+j*10-1,y-2,3,9,c);
        box(x+j*5-1,y+d*8,3,3+(tick&3),GOLD);
    }
}
int main(void) {
    setup(GAME_TITLE,"INTERCEPT THE FLEET","LEFT RIGHT MOVE   HOLD A OR TOUCH",2);
    freeze();
    for(;;){
        int x=128,score=0,hp=3,delay=0,wave=0;
        int bx[4],by[4]={0,0,0,0},ex[3],ey[3]={0,0,0},vx[3];
        unsigned seed=20;
        while(hp>0&&score<TARGET){
            frame();
            box(x-12,337,25,25,0);
            x=pen?clamp(tx,14,241):clamp(x+5*(!!(keys&RIGHT)-!!(keys&LEFT)),14,241);
            if(delay)delay--;
            for(int j=0;j<4;j++){
                if(by[j]){box(bx[j]-2,by[j],5,10,0);by[j]-=10;if(by[j]<0)by[j]=0;}
                if(!by[j]&&!delay&&((keys&A)||pen)){bx[j]=x;by[j]=330;delay=10;sound(3);}
            }
            for(int i=0;i<3;i++){
                if(ey[i])box(ex[i]-12,ey[i]-15,25,25,0);
                if(!ey[i]&&!wave){
                    seed=1664525u*seed+1013904223u;
                    ex[i]=24+((seed>>24)*208>>8);ey[i]=14;vx[i]=(seed&1)?1:-1;wave=42-score;
                }
                if(!ey[i])continue;
                ex[i]+=vx[i];if(ex[i]<16||ex[i]>239)vx[i]=-vx[i];
                ey[i]+=2+(score>>2);
                for(int j=0;j<4;j++)if(by[j]&&dist(bx[j],ex[i])<14&&dist(by[j],ey[i])<13){
                    ey[i]=by[j]=0;score++;sound(1);break;
                }
                if(ey[i]>339){hp--;ey[i]=0;sound(2);}
            }
            if(wave)wave--;
            for(int i=0;i<3;i++)if(ey[i])fighter(ex[i],ey[i],1);
            for(int j=0;j<4;j++)if(by[j]){
                box(bx[j]-2,by[j],5,10,ICE);box(bx[j]-1,by[j],3,8,WHITE);
            }
            meter(score,TARGET,hp);fighter(x,346,0);
        }
        finish(score>=TARGET);
    }
}

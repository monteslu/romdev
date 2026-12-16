/* COMET RUN. Collect blue stars. Dodge orange comets. A/D or arrow keys
   steer while held. Space brakes or retries. F1 shows held keys. Drag to steer. */
#include "dos.h"

unsigned seed = 1729;
int dice(int range) {
    seed = seed * 25173u + 13849u;
    return (seed >> 3) % range;
}

void skyline(void) {
    int i,x,y;
    colors();
    fill(0,0,320,200,0);
    for (i=0;i<70;i++) {
        x=dice(317); y=dice(140);
        fill(x,y,2,1, i%3 ? 8 : 7);
    }
    /* A banded planet, with a ring behind and in front of the disc. */
    for (i=0;i<128;i++) fill(36+i,62-i/4,1,2,3);
    x=0;
    for (y=-35;y<=35;y++) {
        while ((x+1)*(x+1)+y*y<=1225) x++;
        while (x*x+y*y>1225) x--;
        fill(100-x,46+y,2*x+1,1,y< -19 ? 3 : (y< -12 || (y>12 && y<20)) ? 4 : 2);
        if (x>5) fill(100-x,46+y,2,1,7);
    }
    for (i=0;i<128;i++) fill(36+i,69-i/4,1,2,7);
    for (i=0;i<50;i++) {
        x=i*3;
        fill(0,199-i,320,1,i%7 ? 1 : 9);
        fill(x,199-i,320-x*2,1,0);
    }
    /* Silhouetted port, windows and a star lane in perspective. */
    for (i=0;i<32;i++) {
        x=i*10;
        y=107+(i*17)%32;
        fill(x,y,9,43-(y-107),1);
        fill(x,y,9,1,8);
        if (i%3==0) {
            fill(x+4,y-10,1,10,3);
            fill(x+4,y-11,1,1,13);
        }
        for (;y<145;y+=5) fill(x+2,y+2,4,1,(x+y)%3 ? 3 : 11);
    }
    fill(0,149,320,1,13);
    for (y=0;y<50;y++) {
        for (i=-3;i<=3;i++) fill(160+i*(5+y),150+y,1,1,8);
        if (y==3 || y==10 || y==22 || y==42) fill(0,150+y,320,1,3);
    }
    label(16,1,7,"COMET RUN");
    for (i=0;i<3;i++) fill(i*9+3,3,7,5,12);
    for (i=0;i<20;i++) fill(40+i*13,3,11,4,8);
    save_sky();
}

void ship(int x) {
    fill(x,172,20,6,5);
    fill(x,171,2,5,7);
    fill(x+18,171,2,5,7);
    fill(x+3,171,14,6,13);
    fill(x+7,167,6,10,15);
    fill(x+8,169,4,4,11);
    fill(x+2,175,16,3,4);
    fill(x+8,174,4,3,9);
    fill(x+3,179,4,4,12);
    fill(x+13,179,4,4,12);
    fill(x+4,178,2,3,14);
    fill(x+14,178,2,3,14);
}

/* A short bass ostinato. Pickups, damage and end jingles take priority. */
int tune[16] = {7232,0,3616,0,6087,0,4058,0,5419,0,2709,0,4831,0,4058,3616};
int chord[4] = {4560,3616,3044,2280};
void result(int won) {
    fill(70,74,180,51,0);
    fill(70,74,180,2,won ? 10 : 12);
    fill(70,123,180,2,won ? 10 : 12);
    if (won) label(14,11,10,"ROUTE CLEAR!");
    else label(14,11,12,"SHIP LOST!");
    label(12,13,15,"SPACE TO RETRY");
}

int main(void) {
    int x, speed, count, hp, tone;
    int i,m,y[4],lane[4],type[4];
    int tick, ending, brake, latch, left, right;
    video(19);
    asm("xor ax,ax\n int 33h");
    keys_start();
restart:
    tick=0; ending=0; latch=0;
    seed=1729;
    hp=3; count=0; speed=0; x=150; tone=0;
    sound(0);
    skyline();
    for (i=0;i<4;i++) {
        lane[i]=dice(290)+10;
        y[i]=i*35+30;
        type[i]=i%2;
    }
    for (;;) {
        wait_vga();
        if (held(KEY_ESC)) break;
        brake=held(KEY_SPACE);
        if (!hp || count>=20) {
            if (!ending) result(hp);
            if (ending<32) {
                if (!(ending%8)) sound(chord[hp ? ending/8 : 3-ending/8]);
                ending++;
                if (ending==32) sound(0);
            }
            if (brake && !latch) goto restart;
            latch=brake;
            continue;
        }
        latch=brake;
        if (tone && --tone==0) sound(0);
        if (!tone && !(tick%8)) sound(tune[tick/8]);
        tick=(tick+1)%128;
        left=held(KEY_A) || held(KEY_LEFT);
        right=held(KEY_D) || held(KEY_RIGHT);
        speed=brake ? 0 : (right-left)*3;
        restore_sky();
        for (i=hp;i<3;i++) fill(i*9+3,3,7,5,0);
        for (i=0;i<count;i++) fill(40+i*13,3,11,4,11);
        m=mouse();
        if (m>=0) { x=m-10; speed=0; }
        x+=speed;
        if (x<4) x=4;
        if (x>296) x=296;
        for (i=0;i<4;i++) {
            y[i]+=1+i%2+(count>=10);
            if (y[i]>162 && y[i]<181 && x<lane[i]+8 && x+20>lane[i]) {
                if (type[i]) { count++; sound(1300); }
                else { hp--; sound(6500); }
                tone=6;
                y[i]=190;
            }
            if (y[i]>=190) {
                y[i]=30;
                lane[i]=dice(290)+10;
                type[i]=dice(2);
            }
            fill(lane[i],y[i],8,6,type[i] ? 9 : 12);
            fill(lane[i]+2,y[i]-2,4,8,type[i] ? 11 : 6);
            fill(lane[i]+3,y[i],2,4,15);
            if (!type[i]) {
                fill(lane[i]+3,y[i]-6,2,4,14);
                fill(lane[i]+4,y[i]-11,1,5,6);
            } else {
                fill(lane[i]-2,y[i]+2,12,1,11);
                fill(lane[i]+4,y[i]-4,1,12,15);
            }
            if (!hp || count>=20) break;
        }
        ship(x);
        if (tick&2) {
            fill(x+4,181,2,4,14);
            fill(x+14,181,2,4,14);
        }
        if (held(KEY_F1)) {
            /* Three key indicators and a live position marker. */
            fill(6,23,308,11,0);
            fill(10,25,8,5,left ? 11 : 3);
            fill(20,25,8,5,brake ? 14 : 3);
            fill(30,25,8,5,right ? 11 : 3);
            fill(x+10,31,2,2,15);
        }

    }
    sound(0);
    keys_stop();
    video(3);
    return 0;
}

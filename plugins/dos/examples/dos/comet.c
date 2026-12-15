/* COMET RUN. Collect blue stars. Dodge orange comets. A/D or arrow keys
   choose direction, Space brakes, drag with the left mouse button to steer. */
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

int main(void) {
    int x=150, speed=0, count=0, hp=3, tone=0;
    int i,k,m,y[4],lane[4],type[4];
    video(19);
    asm("xor ax,ax\n int 33h");
    skyline();
    for (i=0;i<4;i++) {
        lane[i]=dice(290)+10;
        y[i]=i*39+12;
        type[i]=i%2;
    }
    for (;;) {
        wait_vga();
        k=key();
        if ((k&255)==27) break;
        if (tone && --tone==0) sound(0);
        if (!hp || count>=20) {
            fill(88,91,144,8,hp ? 10 : 12);
            if ((k&255)==32) {
                hp=3; count=0; speed=0; x=150;
                skyline();
            }
            continue;
        }
        if ((k&255)=='a' || (k>>8)==75) speed=-3;
        if ((k&255)=='d' || (k>>8)==77) speed=3;
        if ((k&255)==32) speed=0;
        restore_sky();
        m=mouse();
        if (m>=0) { x=m-10; speed=0; }
        x+=speed;
        if (x<4) x=4;
        if (x>296) x=296;
        for (i=0;i<4;i++) {
            y[i]+=1+i%2;
            if (y[i]>162 && y[i]<181 && x<lane[i]+8 && x+20>lane[i]) {
                if (type[i]) { count++; sound(1300); }
                else { hp--; sound(6500); }
                tone=6;
                y[i]=190;
            }
            if (y[i]>=190) {
                y[i]=18;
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
        fill(3,3,310,5,0);
        for (i=0;i<hp;i++) fill(i*9+3,3,7,5,12);
        if (count) fill(40,3,count*13,4,11);
    }
    sound(0);
    video(3);
    return 0;
}

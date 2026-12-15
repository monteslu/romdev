/* Skybound. Run along one-way islands. Collect all gems for a bonus.
 * Positions are in world pixels. Only the drawing pass subtracts the camera. */
#include "arcade.h"
static const u16 song[]={523,659,784,0,440,523,659,784,349,440,523,659,392,494,587,0};
static const int height[]={202,172,140,174,146,110,145,124,96,134,168,134,110};
enum { COUNT=sizeof(height)/sizeof(height[0]) };
static int x=40,y=202,dy,grace,buffer,home,gems,lives,lap,air=1;
static void spawn(void) { x=home*85+24; y=height[home]; dy=buffer=0; grace=3; air=1; }
static void move(void) {
    int speed=4+lap%2;
    x=clamp(x+speed*(!!(held&DC_BTN_RIGHT)-!!(held&DC_BTN_LEFT)),6,85*(COUNT-1)+50);
    if (pressed&(DC_BTN_A|DC_BTN_B|DC_BTN_UP)) buffer=4;
    if (buffer&&grace) { dy=-12; grace=buffer=0; cue(494); }
    else if (buffer && air && dy>=-3) {
        /* One air jump per landing. Releasing the button also cuts this arc. */
        dy=-10; air=buffer=0; cue(740);
    }
    if (grace) grace--;
    if (buffer) buffer--;
    if (!(held&(DC_BTN_A|DC_BTN_B|DC_BTN_UP)) && dy< -5) dy=-5;
    int old=y;
    y+=++dy;
    if (y<48) { y=48; dy=0; }
    for (int i=0;i<COUNT;i++) {
        int dx=x-i*85;
        if (dx< -4 || dx>62) continue;
        if (old<=height[i] && y>=height[i]) {
            y=height[i]; dy=0; grace=4; home=i; air=1;
            if (i==COUNT-1) {
                score+=500; if (gems==(1<<(COUNT-2))-1) score+=500;
                gems=home=0; lap++; spawn(); cue(988); return;
            }
        }
        if (i>0 && i<COUNT-1 && !(gems&(1<<(i-1))) && mag(dx-30)<12 && mag(y-height[i]+14)<=15) {
            gems|=1<<(i-1); score+=50; cue(784);
        }
    }
    if (y>260) { cue(110); if (--lives) spawn(); else finish(); }
}
/* Faceted cliffs use world-space extents. The top is one-way and the
 * tapered rock below it never catches a jump from underneath. */
static void island(int px,int top,int side) {
    int l=px-160,r=l+58,t=top-horizon;
    Pixel a=project(l,t+7,238), b=project(r,t+7,238);
    Pixel root=project(l+25,t+41,269);
    Pixel split=project(l+18,t+22,241);
    tri(project(l,t+7,302),a,root,0x716d);
    tri(project(r,t+7,302),b,root,0x712c);
    tri(a,split,root,0x92b0);
    tri(a,b,split,0xdea9);
    tri(split,b,root,0xb44b);
    tri(project(r-13,t+7,238),b,root,0x724c);
    solid(l,t+3,238,58,5,64,0x4350);
    solid(l,t,238,58,4,64,0x86a6);
    rect3(l,t,238,58,7,0xe789);
    for (int j=0;j<4;j++) solid(l+3+j*14,t+5,237,4,5+(j&1)*5,4,0x44a7);
    if (side) {
        /* Small flowering trees stand on the back edge. */
        int trunk=l+(side==1?8:50);
        solid(trunk-2,t-23,286,4,25,5,0x89a6);
        for (int j=0;j<3;j++) {
            int h=t-44+j*9;
            Pixel tip=project(trunk,h,286);
            Pixel mid=project(trunk,h+16,271);
            tri(tip,project(trunk-12-j,h+17,286),mid,j==0?0xa724:0x4ee4);
            tri(tip,mid,project(trunk+12+j,h+17,286),j==0?0x66a5:0x1590);
        }
    }
}
static void landscape(int cam) {
    sky(0,122,0x11d7,0xcfff);
    sky(122,240,0xbbff,0x3b16);
    disc(246,49,25,0xffd6);
    for (int i=0;i<6;i++) {
        int cx=i*84-(cam/4+tick/4)%84, cy=34+i%3*24;
        disc(cx,cy,9,ICE); disc(cx+13,cy,14,ICE); box(cx-14,cy,47,9,ICE);
        box(cx-23,cy+9,55,2,0xbfff);
    }
    for (int i=0;i<9;i++) {
        int cx=i*63-(cam/3)%63-32,t=88+i%3*29;
        tri(pixel(cx-64,220),pixel(cx,t),pixel(cx+23,220),0x8e5f);
        tri(pixel(cx+23,220),pixel(cx,t),pixel(cx+79,220),0x64dc);
        tri(pixel(cx-14,t+29),pixel(cx,t),pixel(cx+12,t+20),0xc7ff);
    }
    for (int i=0;i<9;i++) {
        int cx=i*51-(cam/2)%51,t=195-i%4*11;
        tri(pixel(cx-60,240),pixel(cx,t),pixel(cx+50,240),0x2477);
        tri(pixel(cx-4,240),pixel(cx,t),pixel(cx+53,240),0x2352);
    }
    for (int i=0;i<12;i++) disc(i*34-(cam/2)%34,246,18+(i*47)%20,0x2911);
}
static void jewel(int px,int top,int phase) {
    int cy=top-24+wave(phase)/90;
    Pixel a=pixel(px,cy-11),b=pixel(px,cy+10);
    Pixel left=pixel(px-7,cy), right=pixel(px+7,cy);
    Pixel mid=pixel(px+wave(phase*2)/49,cy+3);
    tri(a,left,mid,0xff77); tri(a,mid,right,SUN);
    tri(b,left,mid,0xfc01); tri(b,mid,right,0xfb04);
    box(px-5,cy-5,5,1,WHITE); box(px-3,cy-7,1,5,WHITE);
}
static void courier(int px) {
    int x0=px-160,t=y-horizon;
    int stride=dy?4:((held&(DC_BTN_LEFT|DC_BTN_RIGHT))?wave(tick*5)/64:0);
    if (!dy) rect3(x0-11,t,249,22,16,0x52e4);
    /* Scarf, boots, body and helmet. Keep feet on the z=256 plane. */
    tri(project(x0,t-15,259),project(x0-28,t-17+wave(tick*3)/40,258),
        project(x0-16,t-11,259),0xf9aa);
    solid(x0-7-stride,t-5,255,7,5,6,NIGHT);
    solid(x0+1+stride,t-5,255,7,5,6,NIGHT);
    solid(x0-6,t-15,251,12,11,10,RED);
    solid(x0-9,t-15,249,5,8,9,0xe650);
    solid(x0-7,t-17,249,15,4,10,SUN);
    solid(x0-9,t-30,247,19,14,14,RED);
    solid(x0-7,t-27,246,18,9,4,NIGHT);
    solid(x0-7,t-27,245,17,2,3,0x2dbf);
    for (int i=0;i<2;i++) solid(x0+i*6,t-24,244,2,4,2,WHITE);
    solid(x0-10,t-26,245,4,7,4,0xff8a);
}
static void draw(void) {
    int cam=clamp(x-94,0,(COUNT-1)*85-249);
    landscape(cam);
    for (int i=0;i<COUNT;i++) {
        int left=i*85-cam,top=height[i];
        if (left< -95 || left>350) continue;
        island(left,top,i%3==2?0:i%2+1);
        if (i==COUNT-1) {
            solid(left-130,top-horizon-39,256,3,39,2,ICE);
            box(left+33,top-40,20,13,RED);
        } else if (i && !(gems&(1<<(i-1)))) jewel(left+30,top,tick+i*6);
    }
    courier(x-cam);
    box(232,4,84,15,NIGHT);
    for (int i=0;i<lives;i++) disc(303-14*i,11,4,RED);
    if (air) label(239,9,"AIR",1,MINT);
}
void main(void) {
    setup(); horizon=64; lives=3;
    for (;;) {
        if (controls()) { lap=gems=home=0; lives=3; spawn(); }
        if (playing) move();
        draw();
        present("SKYBOUND","LEFT RIGHT   TAP A AGAIN IN AIR",song,7);
    }
}

/* Star Wake. Pool slots use negative Y to mark inactive shots.
 * Clear three targets in quick succession to unlock twin beams. */
#include "arcade.h"
static const u16 song[]={330,392,494,659,294,440,587,0,262,330,392,523,247,370,494,622};
typedef struct { int x,y; } Point;
static Point foe[8], shot[16];
static int x=160,y=210,lives,combo,fuse,cool,shield,burst,power,nova;
static Point spark;
static void deploy(int i) {
    foe[i].x=20+dice()%278;
    foe[i].y=-12-(int)(dice()%88);
}
static void update(void) {
    x=clamp(x+5*!!(held&DC_BTN_RIGHT)-5*!!(held&DC_BTN_LEFT),12,308);
    y=clamp(y+4*!!(held&DC_BTN_DOWN)-4*!!(held&DC_BTN_UP),30,224);
    if (shield) shield--;
    if (nova) nova--;
    if (power==48 && (pressed&DC_BTN_X)) {
        for (int i=0;i<8;i++) if (foe[i].y>=0) { deploy(i); score+=20; }
        power=0; nova=9; shield=16; cue(122);
    }
    if (fuse) fuse--; else combo=0;
    if (cool) cool--;
    if (burst) burst--;
    if (!cool && (held&(DC_BTN_A|DC_BTN_B))) {
        int beams=combo>=3?2:1;
        for (int i=0;i<16 && beams;i++) if (shot[i].y<0) {
            shot[i].x=x+(combo<3?0:beams==2?-6:6);
            shot[i].y=y-14; beams--;
        }
        cool=5; cue(660);
    }
    for (int i=0;i<16;i++) if (shot[i].y>=0) shot[i].y-=8;
    for (int i=0;i<8;i++) {
        Point *f=&foe[i];
        f->y+=2+(i&1)+clamp(score/4000,0,2);
        if (i&1) f->x=clamp(f->x+wave(tick+i*11)/105,20,300);
        if (f->y>245) { deploy(i); continue; }
        if (f->y<0) continue;
        if (!shield && mag(f->x-x)<14 && mag(f->y-y)<14) {
            shield=52; combo=0; cue(122); deploy(i);
            if (!--lives) { finish(); return; }
        }
        for (int j=0;j<16;j++) {
            Point *b=&shot[j];
            if (b->y>=0 && mag(b->x-f->x)<11 && mag(b->y-f->y)<11) {
                b->y=-1; spark=*f; burst=8; deploy(i);
                combo=clamp(combo+1,1,5); fuse=60; score+=10*combo; power=clamp(power+8,0,48);
                cue(330+80*combo); break;
            }
        }
    }
}
/* Fly over an orbital dock. Models share one sloping flight plane. Game
 * coordinates stay on the plane, including shots and hit boxes. */
static Pixel fly(int u,int v,int lift) {
    return project(u-160,v-horizon-lift,256+(240-v)/2);
}
static void dock(void) {
    sky(0,140,0x1087,0x717a);
    sky(140,240,0x717a,0x10ac);
    for (int i=0;i<116;i++)
        box(i*67%320,(i*37+tick/2)%240,1+i%2,1,i%4?0x648f:WHITE);
    /* A banded gas giant. Layer the near arc of its tilted ring last. */
    int r=0;
    for (int k=-49;k<50;k++) {
        if (k<=0) { while ((r+1)*(r+1)+k*k<=2401) r++; }
        else while (r*r+k*k>2401) r--;
        u16 ink=mix(0xff51,0x8913,(k+49)*2+((k+49)&12)*3);
        box(228-r,68+k,2*r+1,1,ink);
    }
    face(pixel(155,95),pixel(301,41),pixel(253,70),pixel(201,88),0xedae);
    face(pixel(155,95),pixel(201,88),pixel(253,70),pixel(201,90),0xff58);
    /* Scrolling maintenance trusses. Geometry gets larger near the pilot. */
    for (int i=7;i>=0;i--) {
        int row=16+i*32-(int)(tick*2%32);
        int depth=260+row;
        for (int side=-1;side<=1;side+=2) {
            int px=side*167-22;
            solid(px,140-row,depth,44,28,30,0x2130);
            solid(px+4,145-row,depth-3,36,17,22,0x437a);
            solid(px+8,146-row,depth-5,28,11,14,0x10ca);
            solid(px+9,148-row,depth-6,26,3,12,i&1?0x629f:MINT);
            solid(px+(side>0?-5:44),140-row,depth,5,30,12,0x4c19);
        }
    }
}
static void interceptor(int u,int v) {
    int tilt=3*!!(held&DC_BTN_RIGHT)-3*!!(held&DC_BTN_LEFT);
    Pixel nose=fly(u,v-23,2),rear=fly(u,v+9,2),keel=fly(u,v,9);
    for (int side=-1;side<=1;side+=2) {
        Pixel jet=fly(u+side*9,v+12,0),tip=fly(u+side*23,v+14,side*tilt);
        tri(tip,jet,nose,side<0?0x845f:0x459a);
        tri(tip,jet,fly(u+side*7,v-4,4),ICE);
        tri(tip,fly(u+side*17,v+9,0),fly(u+side*18,v+2,6),MINT);
        tri(nose,keel,jet,side<0?WHITE:0x87ff);
        tri(keel,rear,jet,0x6437);
        tri(fly(u+side*7,v+9,0),fly(u+side*12,v+11,0),
            fly(u+side*10,v+21+tick%7,0),MINT);
        disc(jet.x,jet.y,2,WHITE);
    }
    tri(fly(u,v-17,0),fly(u-4,v+2,0),fly(u+4,v+2,0),NAVY);
    tri(fly(u,v-13,0),fly(u-2,v,0),fly(u+2,v,0),MINT);
}
static void drone(int u,int v,int type) {
    Pixel nose=fly(u,v+12,0),tail=fly(u,v-9,0);
    u16 color=type?0xf289:0x9abb;
    for (int side=-1;side<=1;side+=2) {
        Pixel wing=fly(u+side*14,v-6,0);
        Pixel arm=fly(u+side*10,v+7,3);
        tri(nose,wing,tail,side<0?color:tint(color));
        tri(wing,arm,fly(u+side*6,v-4,4),color);
        tri(wing,arm,fly(u+side*12,v+14,0),SUN);
    }
    Pixel eye=fly(u,v,1);
    disc(eye.x,eye.y,5,NIGHT); disc(eye.x,eye.y,3,RED); disc(eye.x,eye.y,2,SUN);
}
static void draw(void) {
    dock();
    if (playing) {
        for (int i=0;i<8;i++) if (foe[i].y>=0) drone(foe[i].x,foe[i].y,i&1);
        if (burst) {
            Pixel center=fly(spark.x,spark.y,0);
            for (int i=0;i<8;i++) {
                int radial=10-burst;
                int px=center.x+wave(i*8)*radial/121,py=center.y+wave(i*8+16)*radial/121;
                disc(px,py,burst/2+1,i%2?RED:SUN);
            }
            disc(center.x,center.y,burst,WHITE);
        }
        for (int i=0;i<16;i++) if (shot[i].y>=0) {
            Pixel p=fly(shot[i].x,shot[i].y,0);
            box(p.x-2,p.y,4,12,0x251b); box(p.x-1,p.y,2,9,WHITE);
        }
        box(113,4,100,15,NIGHT);
        label(118,9,"CHAIN",1,ICE); number(155,6,combo,MINT); box(162,9,fuse,3,MINT);
        for (int i=0;i<lives;i++) box(300-i*12,7,7,7,RED);
        box(8,24,76,9,NIGHT);
        label(11,26,"NOVA",1,ICE); box(33,27,power,3,power==48?SUN:BLUE);
    }
    if (shield&2) {
        Pixel p=fly(x,y,0);
        disc(p.x,p.y,16,0x1e5f); disc(p.x,p.y,14,NAVY);
    }
    interceptor(x,y);
    if (nova) {
        int radius=(10-nova)*23;
        Pixel p=fly(x,y,0);
        for (int i=0;i<32;i++) {
            int a=wave(i*2),b=wave(i*2+16),c=wave(i*2+2),d=wave(i*2+18);
            face(pixel(p.x+a*radius/256,p.y+b*radius/256),
                 pixel(p.x+c*radius/256,p.y+d*radius/256),
                 pixel(p.x+c*(radius+5)/256,p.y+d*(radius+5)/256),
                 pixel(p.x+a*(radius+5)/256,p.y+b*(radius+5)/256),MINT);
        }
    }
}
void main(void) {
    setup(); horizon=88;
    for (;;) {
        if (controls()) {
            lives=3; shield=combo=cool=fuse=burst=nova=0; x=160; y=204; power=48;
            for (int i=0;i<8;i++) { deploy(i); foe[i].y-=i*14; }
            for (int i=0;i<16;i++) shot[i].y=-1;
        }
        if (playing) update();
        draw();
        present("STAR WAKE","A FIRE   X NOVA   CHAIN HITS",song,5);
    }
}

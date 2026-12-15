/* Ion Rally. Map ball and bat positions to a single sloped court. Use
 * a power return once per charge, or save the energy for a tricky shot. */
#include "arcade.h"
static const u16 song[]={392,494,587,0,440,523,659,740,330,392,494,587,370,440,554,0};
static int x=160,z=298,vx,vz,bat=298,cpu=298,rival,charge,rally;
static void serve(int direction) {
    x=160; z=298; vx=direction*4; vz=(dice()&1)?2:-2;
    rally=0;
}
static void update(void) {
    bat=clamp(bat+5*!!(held&DC_BTN_UP)-5*!!(held&DC_BTN_DOWN),238,358);
    int aim=vx>0?z:298;
    cpu=clamp(cpu+clamp(aim-cpu,-3,3),238,358);
    if (charge<90) charge++;
    x+=vx; z+=vz;
    if (z<218 || z>378) { z=clamp(z,218,378); vz=-vz; cue(330); }
    int left=vx<0, offset=z-(left?bat:cpu);
    if ((left?x<=44:x>=276) && x>30 && x<290 && mag(offset)<24) {
        vz=clamp(offset/4,-5,5);
        vx=(left?1:-1)*clamp(mag(vx)+1,4,8);
        rally++; cue(left?740:554);
        if (left && charge==90 && (held&(DC_BTN_A|DC_BTN_B))) {
            vx=11; charge=0; cue(1175);
        }
    }
    if (x<20 || x>300) {
        if (x<20) rival++; else score++;
        cue(x<20?147:988);
        serve(x<20?1:-1);
        if (score==7 || rival==7) finish();
    }
}
static void stadium(void) {
    sky(0,53,0x214e,0xfc96);
    sky(53,240,0x520f,0x0846);
    disc(242,36,24,0xfe8d);
    for (int i=0;i<32;i++) {
        int height=7+((i*71)^i)%26;
        box(i*10,58-height,10,height,0x316f);
        for (int k=1;k<height/6;k++) box(i*10+2,58-height+k*5,5,1,0xc4fe);
    }
    for (int i=0;i<16;i++) {
        int t=57+i*8;
        box(0,t,320,1,0x5954);
        for (int j=0;j<10;j++) box((j*35+i*11)%320,t-4,4,2,(i+j)%3?0x9b1b:SUN);
    }
    horizon=-138;
    /* Rails, team halves, center circle and recessed power strips. */
    solid(-131,296,211,262,18,174,0x324f);
    solid(-131,300,210,131,3,2,MINT);
    solid(0,300,210,131,3,2,RED);
    for (int i=0;i<8;i++) for (int j=0;j<6;j++) {
        u16 floor=mix(j<3?0x19b0:0x596f,j<3?0x04da:0xc299,27*i+((i+j)&1)*19);
        rect3(-126+j*42,296,214+i*21,41,20,floor);
    }
    rect3(-126,295,382,126,3,MINT);
    rect3(0,295,382,126,3,RED);
    rect3(-1,295,214,2,168,ICE);
    for (int i=0;i<32;i++) {
        int a=wave(i*2),b=wave(16+i*2),c=wave(2+i*2),d=wave(18+i*2);
        face(project(a/7,295,298+b/7),project(c/7,295,298+d/7),
             project(c/8,295,298+d/8),project(a/8,295,298+b/8),ICE);
    }
    for (int i=-1;i<=1;i+=2) {
        rect3(i*103-1,295,214,2,168,i<0?MINT:RED);
        for (int j=0;j<4;j++) solid(i*129-3,287,216+42*j,6,13,39,i<0?0x2cd3:0xb1ac);
    }
}
static void paddle(int px,int mid,u16 col) {
    rect3(px-4,294,mid-21,13,45,NIGHT);
    solid(px-7,271,mid-21,14,17,42,col);
    solid(px-5,269,mid-16,10,3,32,NIGHT);
    rect3(px-2,268,mid-13,4,26,WHITE);
}
static void draw(void) {
    stadium();
    paddle(-116,bat,0x5ff9); paddle(116,cpu,0xfc48);
    for (int i=4;i>=0;i--) {
        Pixel a=project(x-160-i*vx,283,z-i*vz);
        if (i) disc(a.x,a.y,5-i,i<3?SUN:0xf481);
        else {
            Pixel shadow=project(x-160,295,z);
            disc(shadow.x,shadow.y,4,NIGHT);
            disc(a.x,a.y,7,0xfac4); disc(a.x,a.y,6,SUN); disc(a.x-1,a.y-2,4,WHITE);
        }
    }
    box(238,4,77,15,NIGHT);
    label(246,9,"CPU",1,ICE); number(301,6,rival,RED);
    box(111,4,97,15,NIGHT); label(119,9,"POWER",1,MINT);
    box(148,9,charge*3/5,5,charge==90?SUN:MINT);
    if (rally) { box(4,220,60,15,NIGHT); label(8,225,"RALLY",1,WHITE); number(52,222,rally,SUN); }
}
void main(void) {
    setup();
    for (;;) {
        if (controls()) { bat=cpu=298; rival=0; charge=90; serve(-1); }
        if (playing) update();
        draw();
        present("ION RALLY",ended?(score==7?"YOU WIN":"CPU WINS"):"UP DOWN   HOLD A POWER RETURN",song,7);
    }
}

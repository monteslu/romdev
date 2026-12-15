/* Sunset GT. Depth increases down the road. All lanes, cars and rails
 * sample the same moving center line. Near misses refill the boost tank. */
#include "arcade.h"
static const u16 song[]={294,440,587,523,349,440,523,0,392,587,784,698,440,554,659,0};
static int pos,lane,offset,traffic[5],route[5],lives,shield,fuel,turbo,streak;
static int bend(int z) {
    int d=clamp(z-240,0,1400);
    return (wave(pos/70+d/74)-wave(pos/70))*d/1024;
}
static Pixel road(int x,int z) { return project(bend(z)+x,114,z); }
static void strip(int x,int w,int z,int end,u16 col) {
    face(road(x,z),road(x+w,z),road(x+w,end),road(x,end),col);
}
static void mountain(int x,int h,u16 sunlit,u16 dark) {
    Pixel peak=pixel(x,85-h),base=pixel(x+8,85);
    tri(pixel(x-h*2,85),peak,base,sunlit);
    tri(peak,base,pixel(x+h*2,85),dark);
    tri(peak,pixel(x-11,95-h),pixel(x-39,110-h),tint(sunlit));
}
static void coast(void) {
    sky(0,96,0x4113,0xfd66);
    disc(218,55,36,0xff79);
    for (int i=0;i<6;i++) box(181,50+6*i,75,1+i/2,0xfc4c);
    for (int i=0;i<6;i++) mountain(73*i-20,21+(i*13)%34,0xc278,0x8136);
    for (int i=0;i<6;i++) mountain(i*68,12+(i*9)%24,0x794f,0x292e);
    sky(85,240,0x073e,0x2834);
    for (int i=0;i<58;i++) {
        int y=86+i*7%126;
        box((i*67+pos/4)%340-20,y,4+i%22,1,mix(0x657f,0xfedf,(i*83)&255));
    }
}
static void lamp(int x,int z) {
    int side=x>0?1:-1;
    solid(x-2,39,z,4,75,5,NAVY);
    solid(x-(side>0?14:0),39,z,15,5,6,0x6d7b);
    solid(x-(side>0?13:-4),43,z-1,10,3,6,SUN);
}
/* Rear-view coupe. Wheel pairs, a sloping rear window, flared fenders,
 * roof stripe, tail lamps and a spoiler all share one local origin. */
static void car(int x,int z,u16 color,int player) {
    int h=114;
    rect3(x-24,h,z-4,48,67,NIGHT);
    solid(x-21,h-11,z,9,11,11,NIGHT);
    solid(x+12,h-11,z,9,11,11,NIGHT);
    solid(x-22,h-17,z,44,13,55,color);
    Pixel a=project(x-18,h-17,z+7),b=project(x+18,h-17,z+7);
    Pixel c=project(x+14,h-28,z+26),d=project(x-14,h-28,z+26);
    face(a,b,c,d,0x1952);
    tri(a,project(x-7,h-17,z+7),d,0x3459);
    tri(c,project(x+3,h-28,z+26),project(x+9,h-17,z+7),0x659d);
    rect3(x-14,h-28,z+26,28,15,tint(color));
    rect3(x-3,h-28,z+26,6,15,WHITE);
    solid(x-21,h-14,z-1,42,6,1,NIGHT);
    for (int i=-1;i<=1;i+=2) {
        solid(x+i*16-4,h-13,z-2,8,3,1,player?0xfc02:RED);
        solid(x+i*16-3,h-13,z-3,6,1,1,ICE);
        solid(x+i*12-1,h-22,z,2,5,2,shade(color));
        solid(x+i*13-2,h-6,z-2,4,3,3,0x526d);
        if (player && turbo) {
            Pixel flame=project(x+i*13,h-4,z-5);
            tri(pixel(flame.x-4,flame.y),pixel(flame.x+4,flame.y),
                pixel(flame.x,flame.y+11+tick%9),MINT);
            disc(flame.x,flame.y,3,WHITE);
        }
    }
    solid(x-5,h-10,z-3,10,5,1,ICE);
    solid(x-23,h-23,z-2,46,2,6,shade(color));
}
static void draw(void) {
    coast();
    /* Stable 64-unit road sections flow past the eye. Partial near
     * sections clip against z=160 instead of jumping out of view. */
    for (int i=21;i>=0;i--) {
        int z=160+i*64-(pos&63),end=z+64;
        if (z<160) z=160;
        int stripe=(i+pos/64)&1;
        strip(-117,234,z,end,mix(0x19ac,0x5395,z/7+stripe*12));
        for (int j=-1;j<=1;j+=2) {
            strip(j*111-6,12,z,end,stripe?RED:ICE);
            strip(j*102-1,2,z,end,SUN);
            if (stripe) strip(j*35-1,2,z,end,ICE);
            int x=bend(z)+j*120;
            solid(x-3,101,z,6,13,64,0x214e);
            solid(x-3,100,z,6,3,64,stripe?MINT:LILAC);
            if (((i+pos/64)&3)==1) lamp(x,z);
        }
    }
    /* Wrap-around keeps the traffic depth order cyclic. Draw the far
     * end of the queue first, even after the lead vehicle respawns. */
    int nearest=0;
    for (int i=1;i<5;i++) if (traffic[i]<traffic[nearest]) nearest=i;
    for (int n=4;n>=0;n--) {
        int i=(nearest+n)%5, z=traffic[i];
        if (z>=150) car(bend(z)+route[i]*70,z,i&1?0x159f:0xcb36,0);
    }
    car(offset,198,(shield&2)?ICE:RED,1);
    box(109,4,100,15,NIGHT); label(114,9,"BOOST",1,ICE);
    box(141,9,fuel/2,5,turbo?SUN:MINT);
    for (int i=0;i<lives;i++) box(297-i*14,8,10,6,RED);
    if (streak) { label(10,29,"CLEAN",1,ICE); number(54,26,streak,SUN); }
}
static void reset(void) {
    lane=offset=shield=streak=0; lives=3; fuel=120;
    for (int i=0;i<5;i++) { traffic[i]=376+i*190; route[i]=(i+1)%3-1; }
}
static void drive(void) {
    turbo=(held&(DC_BTN_A|DC_BTN_B)) && fuel>0;
    int speed=4+turbo*4+clamp(score/2500,0,3);
    if (turbo) fuel--;
    else if (!(held&(DC_BTN_A|DC_BTN_B)) && fuel<120 && !(tick&1)) fuel++;
    pos+=speed;
    lane=clamp(lane+!!(pressed&DC_BTN_RIGHT)-!!(pressed&DC_BTN_LEFT),-1,1);
    offset+=clamp(lane*70-offset,-8,8);
    score+=speed;
    if (shield) shield--;
    for (int i=0;i<5;i++) {
        int z=traffic[i]-=speed;
        if (z>=170 && z<244 && !shield && mag(route[i]*70-offset)<42) {
            cue(98); shield=30; streak=0;
            if (!--lives) { finish(); break; }
        }
        if (z<140) {
            traffic[i]+=950; route[i]=(int)(dice()%3)-1;
            if (!shield) {
                streak++; score+=50*clamp(streak,1,5);
                fuel=clamp(fuel+16,0,120); cue(740);
            }
        }
    }
}
void main(void) {
    setup(); horizon=70; reset();
    for (;;) {
        if (controls()) reset();
        if (playing) drive(); else { pos+=2; turbo=0; }
        draw();
        present("SUNSET GT","STEER LEFT RIGHT   A BOOST",song,6);
    }
}

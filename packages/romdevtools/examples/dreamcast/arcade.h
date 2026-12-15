/* Shared by the five standalone SH-4 projects. No OS or assets required. */
#ifndef ARCADE_H
#define ARCADE_H
/* Keep the bundled SH-4 cc1 away from its crashing temporary expression replacement pass. */
#pragma GCC optimize ("Og","no-tree-ter")
#include "dc.h"

enum { NIGHT=0x0865, NAVY=0x1110, BLUE=0x2a38, LILAC=0x9b7c,
       MINT=0x37b9, RED=0xf269, SUN=0xfe49, ICE=0xdfff, WHITE=0xffff };
static int clamp(int x,int lo,int hi) { return x<lo?lo:x>hi?hi:x; }
static inline int mag(int x) { return x<0?-x:x; }
static unsigned seed=193;
static inline unsigned dice(void) { seed^=seed<<13; seed^=seed>>17; seed^=seed<<5; return seed; }

/* Draw 320x240 logical pixels. A word holds two adjacent RGB565 pixels.
 * Render into the other VRAM page before changing the scanout address. */
static u32 page=0x100000;
static void span(int x,int end,int y,u16 ink);
static void box(int x,int y,int w,int h,u16 ink) {
    int end=clamp(y+h,0,240);
    for (int j=clamp(y,0,240);j<end;j++) span(x,x+w,j,ink);
}
static void disc(int x,int y,int radius,u16 color) {
    int r=radius;
    for (int i=0;i<=radius;i++) {
        while (r*r+i*i>radius*radius) r--;
        box(x-r,y+i,2*r+1,1,color);
        if (i) box(x-r,y-i,2*r+1,1,color);
    }
}

/* Painter's algorithm: submit convex faces from far to near. Integer
 * pinhole projection uses screen units at z=256, positive Y downwards.
 * Keep all vertices in front of the eye (z>0). Changing the horizon
 * tilts the playing surface without changing gameplay coordinates. */
typedef struct { int x,y; } Pixel;
static int horizon=120;
static Pixel pixel(int x,int y) { Pixel p={x,y}; return p; }
static Pixel project(int x,int y,int z) {
    return pixel(160+x*256/z,horizon+y*256/z);
}
static void span(int x,int end,int y,u16 ink) {
    if (x<0) x=0;
    if (end>320) end=320;
    if (x>=end) return;
    volatile u32 *v=(volatile u32 *)(0xa5000000u+page)+y*640;
    u32 pair=ink|((u32)ink<<16);
    /* Write both fields together. Unrolling keeps loop overhead low in
     * the long spans of sky, road and court. */
    v+=x;
    int n=end-x;
    while (n>=8) {
        v[0]=v[320]=pair; v[1]=v[321]=pair;
        v[2]=v[322]=pair; v[3]=v[323]=pair;
        v[4]=v[324]=pair; v[5]=v[325]=pair;
        v[6]=v[326]=pair; v[7]=v[327]=pair;
        n-=8; v+=8;
    }
    while (n-- > 0) { v[0]=v[320]=pair; v++; }
}
/* Top-inclusive, bottom-exclusive edges. Two directed chains, one
 * left and one right. Fold reversed winding by sorting each span. */
static int leftEdge[240],rightEdge[240];
static void edge(Pixel a,Pixel b) {
    int *dst=leftEdge;
    if (a.y>b.y) { Pixel t=a; a=b; b=t; dst=rightEdge; }
    if (a.y==b.y || b.y<=0 || a.y>=240) return;
    int dx=(b.x-a.x)*4096/(b.y-a.y), fx=a.x*4096+2048;
    if (a.y<0) { fx-=a.y*dx; a.y=0; }
    if (b.y>240) b.y=240;
    for (int y=a.y;y<b.y;y++,fx+=dx) dst[y]=fx>>12;
}
static void face(Pixel a,Pixel b,Pixel c,Pixel d,u16 color) {
    int y=a.y,end=a.y;
    if (b.y<y) y=b.y;
    if (c.y<y) y=c.y;
    if (d.y<y) y=d.y;
    if (b.y>end) end=b.y;
    if (c.y>end) end=c.y;
    if (d.y>end) end=d.y;
    if (y<0) y=0;
    if (end>240) end=240;
    if (y>=end) return;
    edge(a,b); edge(b,c); edge(c,d); edge(d,a);
    for (;y<end;y++) {
        int l=leftEdge[y],r=rightEdge[y];
        if (l>r) span(r,l,y,color); else span(l,r,y,color);
    }
}
static inline void tri(Pixel a,Pixel b,Pixel c,u16 color) { face(a,b,c,a,color); }
static inline void rect3(int x,int y,int z,int w,int depth,u16 color) {
    face(project(x,y,z),project(x+w,y,z),project(x+w,y,z+depth),project(x,y,z+depth),color);
}
static u16 shade(u16 a) { return (a&0xf7de)>>1; }
static u16 tint(u16 a) { return shade(a)+0x7bef; }
/* Closed rectangular solid. Position locates the top left near corner. */
static void solid(int x,int y,int z,int w,int h,int depth,u16 ink) {
    Pixel a=project(x,y,z),b=project(x+w,y,z),c=project(x+w,y+h,z),d=project(x,y+h,z);
    int far=z+depth;
    if (x>0) face(a,d,project(x,y+h,far),project(x,y,far),shade(ink));
    if (x+w<0) face(b,c,project(x+w,y+h,far),project(x+w,y,far),shade(ink));
    if (y>0) face(a,b,project(x+w,y,far),project(x,y,far),tint(ink));
    if (y+h<0) face(d,c,project(x+w,y+h,far),project(x,y+h,far),shade(ink));
    face(a,b,c,d,ink);
}
static u16 mix(u16 a,u16 b,int t) {
    int r=(a>>11)*(256-t)+(b>>11)*t;
    int g=((a>>5)&63)*(256-t)+((b>>5)&63)*t;
    int bl=(a&31)*(256-t)+(b&31)*t;
    return ((r>>8)<<11)|((g>>8)<<5)|(bl>>8);
}
static void sky(int y,int end,u16 top,u16 bottom) {
    for (int i=y;i<end;i++) span(0,320,i,mix(top,bottom,(i-y)*256/(end-y)));
}
/* 64 positions around a circle, scaled by 256. */
static int wave(int angle) {
    static const int q[]={0,25,50,74,98,121,142,162,181,198,213,226,237,245,251,255,256};
    int a=angle&31;
    int n=q[a>16?32-a:a];
    return angle&32?-n:n;
}

/* Each glyph is five rows, low three bits first. */
static const u16 letters[]={
    0x5bea,0x3aeb,0x624e,0x3b6b,0x72cf,0x12cf,0x6b4e,0x5bed,0x7497,
    0x2b24,0x5aed,0x7249,0x5bfd,0x5ffd,0x2b6a,0x12eb,0x4d6a,0x5aeb,
    0x388e,0x2497,0x7b6d,0x2b6d,0x5fed,0x5aad,0x24ad,0x72a7,0x7b6f,
    0x749a,0x73e7,0x79e7,0x49ed,0x79cf,0x7bcf,0x4927,0x7bef,0x79ef,
};
static void label(int x,int y,const char *s,int size,u16 color) {
    for (;*s;s++,x+=4*size) {
        int i=*s>='A'?*s-'A':*s-'0'+26;
        if (*s==' ' || i<0 || i>=36) continue;
        unsigned bits=letters[i];
        for (int r=0;r<5;r++,bits>>=3)
            for (int c=0;c<3;c++) if (bits&(1<<c)) box(x+c*size,y+r*size,size,size,color);
    }
}
static void center(int y,const char *s,int size,u16 color) {
    int n=0;
    while (s[n]) n++;
    label(160-(4*n-1)*size/2,y,s,size,color);
}
static void number(int x,int y,unsigned n,u16 ink) {
    char digit[2]={0,0};
    do { digit[0]='0'+n%10; label(x,y,digit,2,ink); x-=8; n/=10; } while (n);
}

/* AICA: a looping PCM16 triangle in sound RAM. Channels 0/1 play lead
 * and bass, 2 plays a short event, 3 adds harmony and 4 plays noise.
 * Attenuation is in the high byte. */
#define AICA(o) (*(volatile u32 *)(0xa0700000u+(o)))
static unsigned cue_hz, tail;
static void cue(unsigned hz) { cue_hz=hz; tail=5; }
static void voice(int channel,unsigned hz,unsigned quiet) {
    unsigned rate=hz*128, octave=0, base=channel*128;
    if (!rate) { AICA(base+40)=0xff20; return; }
    while (rate<44100) { rate*=2; octave--; }
    while (rate>=88200) { rate/=2; octave++; }
    AICA(base+24)=((octave&15)<<11) | ((rate-44100)*1024/44100);
    AICA(base+40)=0x20 | (quiet<<8);
}
static void setup(void) {
    volatile short *pcm=(volatile short *)0xa0810000u;
    dc_video_init();
    AICA(0x2800)=15;
    for (int i=0;i<128;i++) pcm[i]=((i<64?i:127-i)-32)*210;
    /* A second sample bank adds a soft, short noise hat. */
    unsigned noise=557;
    for (int i=0;i<128;i++) {
        noise=noise*1664525+1013904223;
        pcm[128+i]=((int)(noise>>16)-32768)/6;
    }
    for (int c=0;c<5;c++) {
        int b=c*128;
        AICA(b+4)=c==4?256:0; AICA(b+8)=0; AICA(b+12)=128;
        AICA(b+16)=31; AICA(b+20)=31;
        AICA(b+36)=0xf00; AICA(b+40)=0xff20;
        AICA(b)=0xc201;
    }
}

static unsigned tick, held, pressed;
static int playing, ended, score, best;
static int controls(void) {
    unsigned now=dc_pad();
    pressed=now & ~held; held=now;
    if (!playing && (pressed&(DC_BTN_A|DC_BTN_START))) {
        playing=1; ended=score=0; cue(880); return 1;
    }
    return 0;
}
static void finish(void) {
    if (score>best) best=score;
    playing=0; ended=1; cue(130);
}
static void present(const char *title,const char *help,const unsigned short song[16],int beat) {
    if (!playing) {
        int y=ended?84:29;
        face(pixel(28,y),pixel(306,y),pixel(289,y+42),pixel(11,y+42),NIGHT);
        face(pixel(28,y),pixel(130,y),pixel(125,y+4),pixel(23,y+4),MINT);
        face(pixel(131,y),pixel(300,y),pixel(296,y+4),pixel(127,y+4),SUN);
        center(y+13,ended?"GAME OVER":title,5,BLUE);
        center(y+10,ended?"GAME OVER":title,5,ICE);
        box(0,199,320,41,NIGHT);
        box(0,199,320,1,BLUE);
        center(206,help,2,ICE);
        center(223,"PRESS START",2,SUN);
        label(14,226,"BEST",1,MINT); number(73,223,best,ICE);
    }
    box(4,4,86,15,NIGHT);
    label(9,9,"SCORE",1,ICE); number(80,6,score,SUN);
    unsigned step=tick/beat&15, age=tick%beat;
    voice(0,song[step],12+age*5);
    voice(1,song[step&12]/4,17+(tick%(beat*2))*2);
    voice(2,tail?cue_hz:0,8+(5-tail)*7);
    /* Thirds and fifths answer the lead in the second half of the bar.
     * Channel 4 is a gated noise sample with alternating accents. */
    voice(3,(step&2)?song[step]*3/4:0,24+age*3);
    voice(4,age<2?198:0,(step&1?24:34)+age*12);
    if (tail) tail--;
    tick++;
    /* Synchronize to the next scanline wrap before reusing the front page. */
    unsigned last=PVR_REG(0x10c)&1023;
    for (int i=0;i<300000;i++) {
        unsigned line=PVR_REG(0x10c)&1023;
        if (line<last) break;
        last=line;
    }
    PVR_REG(0x050)=page;
    PVR_REG(0x054)=page+1280;
    page^=0x100000;
}
#endif

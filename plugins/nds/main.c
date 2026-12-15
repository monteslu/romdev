// STARFALL - catch stars across the two displays. Steer or touch to warp.
typedef unsigned short u16;
typedef unsigned int u32;
#define H(a) (*(volatile u16 *)(a))
#define W(a) (*(volatile u32 *)(a))
#define RGB(r,g,b) (0x8000 | (r) | ((g)<<5) | ((b)<<10))
#define GOLD RGB(31,23,6)
#define MINT RGB(4,31,27)
#define WHITE RGB(31,31,30)
static volatile u16 *const top = (u16 *)0x06000000;
static volatile u16 *const bot = (u16 *)0x06200000;
static void display(u32 addr) {
    W(addr) = 0x10805; // BG3 extended affine
    H(addr+14) = 0x4084;
    H(addr+0x30) = H(addr+0x36) = 256;
    H(addr+0x32) = H(addr+0x34) = 0;
    W(addr+0x38) = W(addr+0x3c) = 0;
}
static u16 sky(int x,int y) {
    unsigned seed = x*971u + y*647u;
    if ((seed & 511) == 0) return RGB(16,20,31);
    int band = (y < 192 ? y : 383-y) >> 4;
    int glow = ((x+(y>>1))&127);
    if (glow > 63) glow = 127-glow;
    return RGB(2+band,2+(glow>>4),8+band+(glow>>3));
}
static u16 background[384*256];
static void box(int x,int y,int w,int h,int c) {
    for (int i=y;i<y+h;i++) {
        volatile u16 *dst = i<192 ? top+(i<<8) : bot+((i-192)<<8);
        if (c) for (int j=x;j<x+w;j++) dst[j]=c;
        else for (int j=x;j<x+w;j++) dst[j]=background[(i<<8)+j];
    }
}
int main(void) {
    H(0x04000304)=0x820f;
    *(volatile unsigned char*)0x04000240=0x81;
    *(volatile unsigned char*)0x04000242=0x84;
    display(0x04000000);
    display(0x04001000);
    for (int row=0;row<384;row++) {
        for (int col=0;col<256;col++) background[(row<<8)+col]=sky(col,row);
    }
    box(0,0,256,384,0);
    int x=128, sx=128, y=22, lives=3, score=0, speed=3;
    unsigned rng=47;
    for (;;) {
        while (H(0x04000006)>=192) {}
        while (H(0x04000006)<192) {}
        unsigned keys=~H(0x04000130);
        if (!lives) {
            if (!(keys&9)) continue;
            lives=3; score=0; speed=3;
        }
        int old=x;
        box(sx-8,y-15,17,24,0);
        x+=((keys&16)?5:0)-((keys&32)?5:0);
        unsigned touch=W(0x023b0000);
        if (touch>>31) x=touch&255;
        if (x<20) x=20;
        if (x>235) x=235;
        y+=speed;
        if (y>=346) {
            if (sx>=x-23 && sx<=x+23) {
                W(0x023b0004)=1;
                score++;
                if (!(score&3) && speed<10) speed++;
            } else { W(0x023b0004)=2; lives--; }
            rng=rng*1664525u+1013904223u;
            sx=24+((rng>>24)*208>>8); y=26;
        }
        box(sx-1,y-15,3,21,GOLD);
        box(sx-7,y-1,15,3,GOLD);
        box(sx-4,y-4,9,9,GOLD);
        box(sx-2,y-2,5,5,WHITE);
        if (old!=x) box(old-20,347,41,26,0);
        for(int i=0;i<10;i++) box(x-i-2,347+i,5+i*2,1,MINT);
        box(x-20,357,41,4,MINT);
        box(x-4,353,9,6,WHITE);
        box(x-8,361,4,9,GOLD); box(x+5,361,4,9,GOLD);
        for(int i=0;i<3;i++) box(220+10*i,7,7,7,i<lives?MINT:0);
        for(int i=0;i<16;i++) box(8+10*i,7,7,7,i<(score&15)?GOLD:0);
        if (!lives) box(x-20,357,41,4,RGB(31,3,10));
    }
}

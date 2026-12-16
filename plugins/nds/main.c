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
    // Banded planet, halo and an inclined ring behind the falling stars.
    int a=x-174, b=y-81;
    int r=a*a+b*b, ring=4*b+a;
    if (ring>=-17 && ring<=0 && a>-76 && a<76 && (r>1681 || ring>-10))
        return ring<-12 ? RGB(15,7,21) : RGB(30,16,19);
    if (r<1681) {
        if (a+b>22) return RGB(10,5,17);
        int stripe=((y+(x>>2))&15)>>2;
        return RGB(28-stripe*2,7+stripe,13+stripe);
    }
    if (r<1920) return RGB(15,6,22);
    // Silhouetted skyline and a broken reflection on the water.
    if (y>=334) return ((x*3+y*17)&63)<6 ? RGB(9,9,20) : RGB(3,3,11);
    unsigned tower=(x>>4)*167u;
    if (y>264+(int)(tower&47)) {
        if ((x&3)<2 && (y&7)<3 && ((x*7+y*31)&16)) return RGB(14,11,23);
        return RGB(5,3,13);
    }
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
// Draw the decimal score without division helpers or a text library.
static void digit(int x,int d) {
    static const u16 bits[]={0x7b6f,0x2492,0x73e7,0x73cf,0x5bc9,0x79cf,0x79ef,0x7249,0x7bef,0x7bcf};
    int mask=1<<14;
    for(int r=0;r<5;r++) for(int c=0;c<3;c++,mask>>=1)
        box(x+c*3,7+r*3,3,3,bits[d]&mask ? WHITE : RGB(2,2,8));
}
static void star(int x,int y) {
    box(x-1,y-20,3,10,RGB(18,6,20));
    box(x-2,y-13,5,12,RGB(31,12,6));
    for(int i=-8;i<=8;i++) {
        int d=i<0?-i:i;
        int w=d<2?8:d<4?4:d<6?2:1;
        box(x-w,y+i,w*2+1,1,GOLD);
    }
    box(x-2,y-2,5,5,WHITE);
}
static void ship(int x,unsigned tick) {
    for(int i=0;i<10;i++) box(x-i-2,347+i,5+i*2,1,MINT);
    box(x-20,357,41,4,MINT);
    box(x-15,361,31,3,RGB(5,12,24));
    box(x-4,351,9,6,RGB(5,10,19));
    box(x-2,352,5,5,WHITE);
    for(int i=-1;i<=1;i+=2) {
        box(x+i*17-2,352,5,5,WHITE);
        box(x+i*10-3,363,7,5,RGB(5,21,30));
        box(x+i*10-2,368,5,7,GOLD);
        box(x+i*10-1,368,3,4+((tick>>1)&7),WHITE);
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
    int x=128, sx=128, y=26, lives=3, speed=3;
    int points[3]={0,0,0}, chain=0, pulse=0;
    unsigned tick=0;
    box(4,4,69,21,RGB(2,2,8));
    unsigned rng=47;
    for (;;) {
        while (H(0x04000006)>=192) {}
        while (H(0x04000006)<192) {}
        unsigned keys=~H(0x04000130);
        if (!lives) {
            if (!(keys&9)) continue;
            lives=3; speed=3; chain=0;
            points[0]=points[1]=points[2]=0;
            box(x-20,347,41,33,0);
            box(sx-8,y-20,17,29,0);
            x=sx=128; rng=47; y=26;
        }
        int old=x;
        box(sx-8,y-20,17,29,0);
        x+=((keys&16)?5:0)-((keys&32)?5:0);
        unsigned touch=W(0x023b0000);
        if (touch>>31) x=touch&255;
        if (x<20) x=20;
        if (x>235) x=235;
        y+=speed;
        if (y>=346) {
            if (sx>=x-23 && sx<=x+23) {
                W(0x023b0004)=1;
                for(int i=0;i<3;i++) {
                    if (++points[i]<10) break;
                    points[i]=0;
                }
                if (++chain==4) {
                    if (speed<8) speed++;
                    if (lives<3) lives++;
                    chain=0;
                }
                pulse=12;
            } else { W(0x023b0004)=2; lives--; chain=0; pulse=-12; }
            rng=rng*1664525u+1013904223u;
            sx=24+((rng>>24)*208>>8); y=26;
        }
        star(sx,y);
        box(old-20,347,41,33,0);
        ship(x,tick++);
        for(int i=0;i<3;i++) {
            digit(33-12*i,points[i]);
            box(211+14*i,9,10,7,i<lives?MINT:RGB(10,4,17));
            box(45+6*i,11,4,7,i<chain?GOLD:RGB(9,6,16));
        }
        if (pulse) {
            box(x-15,361,31,3,pulse>0?WHITE:RGB(31,3,10));
            pulse+=pulse>0?-1:1;
        }
        if (!lives) {
            box(x-20,357,41,4,RGB(31,3,10));
            // A play arrow on the disabled ship prompts a retry.
            for(int i=-7;i<=7;i++) box(x-4,361+i,10-(i<0?-i:i),1,WHITE);
        }
    }
}

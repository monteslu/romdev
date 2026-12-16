// Common DS board. Y 0..191 is the upper display, 192..383 the touch display.
// Draw scenery, call freeze(), then erase moving objects with box(...,0).
typedef unsigned short u16;
typedef unsigned int u32;
#define H(a) (*(volatile u16 *)(a))
#define W(a) (*(volatile u32 *)(a))
#define RGB(r,g,b) (0x8000 | (r) | ((g)<<5) | ((b)<<10))
#define INK RGB(2,2,7)
#define WHITE RGB(31,31,29)
#define ICE RGB(6,29,31)
#define PINK RGB(31,7,17)
#define GOLD RGB(31,24,4)
#define LIME RGB(12,31,16)
#define BLUE RGB(8,9,23)
enum { A=1,B=2,START=8,RIGHT=16,LEFT=32,UP=64,DOWN=128 };
static int keys,press,pen,tap,tx,ty;
static unsigned tick;
static u16 scene[384][256];
static volatile u16 *line(int y) {
    return (volatile u16 *)(y<192 ? 0x06000000+512*y : 0x06200000+512*(y-192));
}
static int clamp(int x,int low,int high) { return x<low?low:x>high?high:x; }
static int dist(int a,int b) {return a>b?a-b:b-a;}
static void box(int x,int y,int w,int h,int color) {
    int right=clamp(x+w,0,256),end=clamp(y+h,0,384);
    if(x<0)x=0;
    if(y<0)y=0;
    for(;y<end;y++){
        volatile u16 *out=line(y);
        if(color)for(int j=x;j<right;j++)out[j]=color;
        else for(int j=x;j<right;j++)out[j]=scene[y][j];
    }
}
static void freeze(void) {
    for(int y=0;y<384;y++){
        volatile u16 *src=line(y);
        for(int x=0;x<256;x++)scene[y][x]=src[x];
    }
}
static void frame(void) {
    while(H(0x04000006)>=192){}
    while(H(0x04000006)<192){}
    int now=~H(0x04000130)&1023;
    press=now&~keys; keys=now;
    unsigned touch=W(0x023b0000);
    tap=(touch>>31)&&!pen;pen=touch>>31;
    tx=touch&255;ty=192+((touch>>8)&255);
    tick++;
}
static void sound(int cue) { W(0x023b0004)=cue; }
// Sparse bitmap font, 5x7, one column per byte.
static const unsigned char letters[][5]={
 {126,9,9,9,126},{127,73,73,73,54},{62,65,65,65,34},{127,65,65,34,28},
 {127,73,73,73,65},{127,9,9,9,1},{62,65,73,73,122},{127,8,8,8,127},
 {65,65,127,65,65},{32,64,65,63,1},{127,8,20,34,65},{127,64,64,64,64},
 {127,2,12,2,127},{127,4,8,16,127},{62,65,65,65,62},{127,9,9,9,6},
 {62,65,81,33,94},{127,9,25,41,70},{38,73,73,73,50},{1,1,127,1,1},
 {63,64,64,64,63},{31,32,64,32,31},{127,32,24,32,127},{99,20,8,20,99},
 {7,8,112,8,7},{97,81,73,69,67}
};
static void text(int x,int y,const char *s,int scale,int color) {
    for(;*s;s++,x+=6*scale)if(*s>='A'&&*s<='Z')
        for(int i=0;i<5;i++)for(int j=0;j<7;j++)
            if(letters[*s-'A'][i]&(1<<j))box(x+i*scale,y+j*scale,scale,scale,color);
}
static void gem(int x,int y,int c) {
    for(int i=-6;i<=6;i++) {int w=6-dist(i,0);box(x-w,y+i,2*w+1,1,c);}
    box(x-2,y-2,4,3,WHITE);
}
static void display(u32 a) {
    W(a)=0x10805; H(a+14)=0x4084;
    H(a+0x30)=H(a+0x36)=256;H(a+0x32)=H(a+0x34)=0;
    W(a+0x38)=W(a+0x3c)=0;
}
static void setup(const char *title,const char *goal,const char *control,int theme) {
    H(0x04000304)=0x820f;
    *(volatile unsigned char*)0x04000240=0x81;
    *(volatile unsigned char*)0x04000242=0x84;
    display(0x04000000);display(0x04001000);
    W(0x023b0008)=theme;
    for(int y=0;y<384;y++){
        int k=(y<192?y:383-y)>>4;
        box(0,y,256,1,RGB(2+k,2+theme,8+k));
    }
    for(int i=0;i<200;i++)box((i*71)&255,(i*i*29)&383,2,1,BLUE);
    // Each game gets a different landmark and horizon.
    for(int y=-38;y<=38;y++){
        int w=0;while(w*w+y*y<1444)w++;
        int c=RGB(31,9+((y+38)>>2),7+theme);
        if(theme==2)c=RGB(9+((y+38)>>2),14,31);
        if(theme==3)c=RGB(29,31,21);
        if(theme==5){w=38-dist(y,0);c=y<0?ICE:BLUE;}
        box(185-w,85+y,w*2,1,c);
    }
    if(theme==1){
        for(int i=0;i<6;i++){
            int x=i*40,y=105+((i*29)&31);
            box(x,y,53,8,RGB(17,19,28));box(x+10,y-6,24,7,WHITE);
            box(x+3,y,44,4,WHITE);
        }
    } else if(theme==2){
        for(int i=0;i<126;i++)box(122+i,109-(i>>2),1,3,ICE);
        for(int i=0;i<52;i++)box(i*37&255,79+(i*23&63),1,1,WHITE);
    } else if(theme==3){
        for(int y=109;y<146;y++){
            box(0,y,256,1,y&4?RGB(3,14,20):RGB(3,17,20));
            box(159+(y*13&31),y,26,1,y&2?GOLD:WHITE);
        }
        for(int i=0;i<40;i++)box(49,106-i,i,1,WHITE);
        for(int i=0;i<9;i++)box(38+i,107+i,55-2*i,1,INK);
    } else if(theme==4){
        for(int x=0;x<256;x+=8){
            int h=12+((x*47>>3)&31);
            box(x,146-h,8,h,INK);
            for(int i=4;i<h;i+=7)box(x+2,146-i,3,2,i&4?BLUE:RGB(17,8,20));
        }
    } else {
        for(int y=48;y<=122;y++)box(185,y,38-dist(y,85),1,y<85?WHITE:PINK);
        for(int i=0;i<4;i++)gem(134+32*i,134,i&1?GOLD:ICE);
    }
    box(0,146,256,46,INK);box(0,146,256,2,ICE);
    text(14,16,title,3,INK);text(12,14,title,3,WHITE);
    text(12,49,goal,1,GOLD);
    text(12,176,control,1,WHITE);
    text(12,156,"GOAL",1,ICE);
}
static void meter(int points,int target,int hearts) {
    int w=target<=8?15:9;
    for(int i=0;i<target;i++)box(48+i*w,155,w-2,9,i<points?GOLD:BLUE);
    for(int i=0;i<3;i++)box(209+12*i,155,9,9,i<hearts?PINK:BLUE);
}
static void finish(int win) {
    sound(win?4:2);
    box(25,248,206,78,INK);
    box(25,248,206,4,win?LIME:PINK);
    text(59,265,win?"YOU WIN":"YOU LOST",3,win?LIME:PINK);
    text(54,303,"PRESS START OR TAP TO PLAY",1,WHITE);
    do {frame();} while(!(press&(A|START))&&!tap);
    box(0,0,256,384,0);
}

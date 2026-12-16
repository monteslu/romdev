// PSP hardware layer. Keep rendering, input and audio independent of game rules.
typedef unsigned int Color;
typedef struct { unsigned stamp, buttons; unsigned char rest[8]; } Pad;
extern int set_mode(int,int,int), set_buffer(void *,int,int,int), wait_vblank(void);
extern int peek(Pad *,int), reserve(int,int,int), output(int,int,int,const short *);
#define RGB(r,g,b) (0xff000000u | ((b)<<16) | ((g)<<8) | (r))
#define ICE RGB(122,247,255)
#define GOLD RGB(255,217,108)
#define PINK RGB(255,86,139)
#define WHITE RGB(255,249,253)
#define INK RGB(16,13,49)
#define WIDTH 480
#define HEIGHT 272
#define VRAM ((Color (*)[512])0x44000000)
static Color scene[HEIGHT][512];
static Color (*screen)[512];
static int channel, music;
static short notes[4096] __attribute__((aligned(64)));
static short samples[2048] __attribute__((aligned(64)));
enum { UP=16,RIGHT=32,DOWN=64,LEFT=128,CIRCLE=8192,CROSS=16384,START=8 };
static int tick, held, tap;
static int clamp(int v,int a,int b) { return v<a?a:v>b?b:v; }
static int dist(int a,int b) {return a>b?a-b:b-a;}
static void rect(int x,int y,int w,int h,Color c) {
  int r=clamp(x+w,0,480), b=clamp(y+h,0,272);
  for(int j=y<0?0:y;j<b;j++) for(int i=x<0?0:x;i<r;i++) screen[j][i]=c;
}
static void restore(int x,int y,int w,int h) {
  int r=clamp(x+w,0,480), b=clamp(y+h,0,272);
  for(int j=y<0?0:y;j<b;j++) for(int i=x<0?0:x;i<r;i++) VRAM[j][i]=scene[j][i];
}
static void disc(int x,int y,int r,Color c){
  int edge=0;
  for(int j=r;j>=0;j--){
    while((edge+1)*(edge+1)+j*j<=r*r)edge++;
    rect(x-edge,y-j,edge*2+1,1,c);
    if(j)rect(x-edge,y+j,edge*2+1,1,c);
  }
}
static const unsigned char font[][7]={
  {14,17,19,21,25,17,14},{4,12,4,4,4,4,14},{14,17,1,2,4,8,31},
  {30,1,1,14,1,1,30},{2,6,10,18,31,2,2},{31,16,16,30,1,1,30},
  {14,16,16,30,17,17,14},{31,1,2,4,8,8,8},{14,17,17,14,17,17,14},
  {14,17,17,15,1,1,14},
  {14,17,17,31,17,17,17},{30,17,17,30,17,17,30},{15,16,16,16,16,16,15},
  {30,17,17,17,17,17,30},{31,16,16,30,16,16,31},{31,16,16,30,16,16,16},
  {15,16,16,23,17,17,15},{17,17,17,31,17,17,17},{14,4,4,4,4,4,14},
  {7,2,2,2,18,18,12},{17,18,20,24,20,18,17},{16,16,16,16,16,16,31},
  {17,27,21,21,17,17,17},{17,25,25,21,19,19,17},{14,17,17,17,17,17,14},
  {30,17,17,30,16,16,16},{14,17,17,17,21,18,13},{30,17,17,30,20,18,17},
  {15,16,16,14,1,1,30},{31,4,4,4,4,4,4},{17,17,17,17,17,17,14},
  {17,17,17,17,17,10,4},{17,17,17,21,21,27,17},{17,17,10,4,10,17,17},
  {17,17,10,4,4,4,4},{31,1,2,4,8,16,31}
};
static void glyph(int x,int y,int code,int scale,Color c) {
  for(int j=0;j<7;j++) for(int i=0;i<5;i++)
    if(font[code][j]&(16>>i)) rect(x+i*scale,y+j*scale,scale,scale,c);
}
static void text(int x,int y,const char *str,int scale,Color c) {
  for (;*str;str++,x+=6*scale){
    if(*str>='A'&&*str<='Z')glyph(x,y,*str-'A'+10,scale,c);
    else if(*str>='0'&&*str<='9')glyph(x,y,*str-'0',scale,c);
    else if(*str=='-')rect(x,y+3*scale,5*scale,scale,c);
  }
}
static void number(int x,int y,int value,int n,int scale,Color c) {
  for(int i=n-1;i>=0;i--,value/=10) glyph(x+i*6*scale,y,value%10,scale,c);
}
static void cue(int pitch,int sweep) {
  unsigned phase=0;
  for(int i=0;i<2048;i++) {
    phase+=pitch+(sweep*i>>8);
    int v=(phase>>7)&511;
    if(v>255)v=511-v;
    samples[i]=(short)(((v-128)*(2048-i))>>5);
  }
  output(channel,24576,24576,samples);
}
// Eight frames per step. A second channel keeps impacts audible over the arpeggio.
static void soundtrack(void) {
  static const int lead[32]={
    654,777,980,1308, 980,777,1165,980,
    582,734,873,1165, 873,734,1308,1165,
    490,618,734,980, 1235,980,1467,1235,
    549,693,823,1099, 1385,1099,823,693
  };
  static const int bass[4]={164,146,123,137};
  static unsigned beat;
  if(music<0||(beat++&7))return;
  unsigned step=(beat>>3)&31, phase=0, low=0;
  for(int i=0;i<4096;i++){
    phase+=lead[step]*(TUNE+8)/10;low+=bass[step/8]*(TUNE+8)/10;
    int v=(phase>>7)&511;
    if(v>255)v=511-v;
    int b=(low>>7)&511;
    if(b>255)b=511-b;
    int envelope=i<128?i*31:4096-i;
    notes[i]=(short)(((v-128+b-128)*envelope)>>6);
  }
  output(music,6800,6800,notes);
}
static int wave(int x,int mask) { int v=x&mask; return x&(mask+1)?mask-v:v; }
static void backdrop(Color accent) {
  screen=scene;
  for(int y=0;y<272;y++) {
    int a=y*110/272;
    rect(0,y,480,1,RGB(9+a*TUNE/5,10+a/2,38+a));
  }
  unsigned seed=8192*TUNE;
  for(int i=0;i<174;i++){
    seed=seed*1664525+1013904223;
    int x=(seed>>11)%480,y=(seed>>23)%212;
    if(i%13==0){rect(x-2,y,5,1,accent);rect(x,y-2,1,5,accent);}
    rect(x,y,1,1,WHITE);
  }
  rect(0,0,480,25,INK); rect(0,24,480,1,accent);
  if(sizeof(GAME_TITLE)>13)text(10,8,GAME_TITLE,1,WHITE);
  else text(10,5,GAME_TITLE,2,WHITE);
  rect(0,252,480,20,INK); rect(0,252,480,1,accent);
  text(12,259,HINT,1,accent);
}
static void show(void) {
  screen=VRAM;
  restore(0,0,480,272);
}
static void banner(const char *line,int width,Color c) {
  rect(99,100,282,72,INK);rect(99,100,282,3,c);rect(99,169,282,3,c);
  text(240-width*9,114,line,3,c);text(195,150,"CROSS TO REPLAY",1,WHITE);
}
static void reset(void);
static void frame(void);
void _start(void) {
  Pad pad={0};
  set_mode(0,480,272);set_buffer(VRAM,512,3,0);
  channel=reserve(-1,2048,16);
  music=reserve(-1,4096,16);
  reset();
  for(;;){
    wait_vblank();
    peek(&pad,1);
    tap=pad.buttons&~held;
    held=pad.buttons;
    soundtrack();
    tick++;
    if(tap&START)reset(); else frame();
  }
}

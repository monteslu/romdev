// Sunset Rush. Freestanding PSP MIPS II, no system headers or C runtime.
// Build with romdev's PSP plugin. D-pad steers, Cross launches or retries.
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
static int bat, bx, by, vx, vy, lives, points, best, level, combo, remaining, state;
static int energy, wing;  // Hold Circle for a wider hitbox. Bricks restore charge.
static int bricks[4][10];
static Color behind[4][10][15][41];
static int trailX[5],trailY[5],flame,flashX,flashY;
static int channel, music;
static short notes[4096] __attribute__((aligned(64)));
static short samples[2048] __attribute__((aligned(64)));
enum { SERVE, LIVE, LOST, CLEAR };

static void rect(int x, int y, int w, int h, Color c) {
  for (int j=y;j<y+h;j++) for (int i=x;i<x+w;i++) screen[j][i]=c;
}
// Restore just the pixels uncovered by a moving object, preserving the scenery.
static void restore(int x,int y,int w,int h) {
  for (int j=y;j<y+h;j++) for (int i=x;i<x+w;i++) VRAM[j][i]=scene[j][i];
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
  for (;*str;str++,x+=6*scale)
    if(*str!=' ') glyph(x,y,*str-'A'+10,scale,c);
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
    phase+=lead[step];low+=bass[step/8];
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
static void sky(void) {
  unsigned seed=1986;
  for(int y=0;y<HEIGHT;y++){
    Color c=y<190?RGB(23+y/2,13+y/8,56+y/2):RGB(27,11,54+(272-y)/2);
    rect(0,y,WIDTH,1,c);
  }
  for(int i=0;i<200;i++) {
    seed=seed*1664525+1013904223;
    int x=10+((seed>>8)%460), y=25+((seed>>18)%145);
    if(i%13==0) {rect(x-2,y,5,1,PINK);rect(x,y-2,1,5,PINK);}
    screen[y][x]=WHITE;
  }
  // Dusk halo with a bright inner rim, drawn once into the background.
  for(int y=-55;y<=55;y++) for(int x=-55;x<=55;x++){
    int d=x*x+y*y;
    if(d<3025 && d>=1369){
      int t=(3025-d)/16;
      screen[159+y][240+x]=RGB(110+t,38+t/2,134+t/4);
    }
  }
  for(int y=-37;y<=37;y++) for(int x=-37;x<=37;x++)
    if(x*x+y*y<1369 && (y<0 || (y%7)>y/14))
      screen[y+159][x+240]=RGB(255,157-2*y,99+y);
  for(int x=0;x<480;x++) {
    int h=wave(x+15,63)/2+wave(x+3,15)/2;
    int k=wave(x+40,127)/3+wave(x,31)/3;
    rect(x,190-h,1,h,RGB(85,29,111));
    rect(x,190-h,1,1,RGB(212,62,151));
    rect(x,190-k,1,k,RGB(37,19,79));
    rect(x,190-k,1,1,RGB(133,54,172));
  }
  // Backlit waterfront. Offset the towers on each new wave.
  seed+=level*227u;
  for(int x=10;x<470;x+=12){
    seed=seed*1664525+1013904223;
    int roof=184-(int)(seed>>27);
    if(x>190&&x<282)roof+=12;
    if(roof>184)roof=184;
    rect(x,roof,11,190-roof,INK);
    rect(x,roof,10,1,PINK);
    rect(x+9,roof+1,2,189-roof,RGB(61,35,112));
    if(seed&8){rect(x+4,roof-6,1,6,INK);rect(x+4,roof-7,1,1,WHITE);}
    for(int y=roof+3;y<189;y+=4) for(int w=1;w<=7;w+=3){
      seed=seed*1664525+1013904223;
      if(seed&0x80000000u)rect(x+w,y,2,2,seed&4?PINK:RGB(125,143,251));
    }
  }
  rect(0,190,480,2,PINK);
  for(int i=0;i<8;i++)rect(0,193+i*i*3/2,480,1,RGB(77,34,124));
  for(int y=0;y<80;y++) for(int i=-16;i<=16;i++){
    int x=240+i*(16+y)/2;
    if(x>=0&&x<480) screen[y+192][x]=RGB(85,39,140);
  }
  for(int side=0;side<2;side++){
    int x=side?470:0;
    rect(x,20,10,252,INK);
    rect(x+3,20,4,252,RGB(63,45,145));
    for(int y=29;y<270;y+=17) rect(x+4,y,2,9,ICE);
  }
  rect(0,0,480,26,INK); rect(0,25,480,1,ICE);
  text(176,7,"SUNSET RUSH",2,PINK); text(176,5,"SUNSET RUSH",2,GOLD);
  text(12,9,"SCORE",1,ICE);text(373,9,"BEST",1,ICE);
  text(16,259,"WAVE",1,ICE);
  text(393,259,"LIVES",1,ICE);
  rect(149,256,182,13,INK);
  text(154,259,"CIRCLE WIDE",1,GOLD);
}
static void stage(void) {
  screen=scene;
  sky();
  const Color shades[4]={PINK,RGB(255,151,81),GOLD,ICE};
  remaining=40;
  for(int j=0;j<4;j++) for(int i=0;i<10;i++){
    int x=20+44*i,y=39+17*j;
    bricks[j][i]=1;
    for(int v=0;v<15;v++) for(int u=0;u<41;u++)
      behind[j][i][v][u]=scene[y+v][x+u];
    Color c=shades[(j+level-1)%4];
    rect(x,y+2,41,13,INK);
    rect(x,y,41,12,c);
    rect(x+2,y,37,1,WHITE);
    rect(x+2,y+2,5,2,WHITE);
    rect(x+1,y+9,39,3,((c>>1)&0x007f7f7f)|0xff000000);
    rect(x+34,y+2,3,5,((c>>1)&0x007f7f7f)|0xff000000);
  }
  number(45,259,level,2,1,GOLD);
  restore(0,0,480,272);
  screen=VRAM;
  energy=120;wing=0;
  bat=240; state=SERVE; combo=0;
}
static void hud(void){
  rect(46,4,60,17,INK);rect(407,4,60,17,INK);
  number(46,5,points,5,2,WHITE);number(407,5,best,5,2,WHITE);
  for(int i=0;i<3;i++){
    int x=429+i*13;
    Color c=i<lives?PINK:INK;
    rect(x,259,4,3,c);rect(x+5,259,4,3,c);
    for(int j=0;j<5;j++) rect(x+j,262+j,9-j*2,1,c);
  }
}
static void prompt(const char *msg){
  rect(149,197,182,28,INK);
  rect(149,197,182,1,ICE);rect(149,224,182,1,ICE);
  text(163,204,msg,2,WHITE);
}
static void reset(void){
  points=0;level=1;lives=3;
  stage();hud();prompt("CROSS TO PLAY");
}
static void play(int pad){
  int oldx=bx,oldy=by;
  bx+=vx;by+=vy;
  if(bx<15||bx>464){vx=-vx;bx=oldx;cue(490,-23);}
  if(by<31){vy=-vy;by=oldy;cue(630,22);}
  int x=(bx-20)/44,y=(by-39)/17;
  if(bx>=20&&by>=39&&x<10&&y<4&&bricks[y][x]){
    bricks[y][x]=0;
    int tx=20+x*44,ty=39+y*17;
    for(int v=0;v<15;v++)for(int u=0;u<41;u++)
      scene[ty+v][tx+u]=behind[y][x][v][u];
    flashX=tx+20;flashY=ty+7;flame=12;
    restore(tx,ty,41,15);
    if(oldy<ty||oldy>=ty+17)vy=-vy;else vx=-vx;
    if(combo<9)combo++;
    points+=combo*10;
    energy=energy>96?120:energy+24;
    if(points>best)best=points;
    cue(650+combo*100,87);
    hud();
    if(!--remaining){state=CLEAR;prompt(" NEXT WAVE X ");return;}
  }
  if(vy>0&&oldy<237&&by>=237&&bx>=bat-38-wing&&bx<=bat+38+wing) {
    by=236;vy=-vy;
    vx=(bx-bat)/(wing?13:8);
    if(vx==0)vx=(pad&128)?-1:1;
    if((pad&32)&&vx<4)vx++;
    if((pad&128)&&vx>-4)vx--;
    if(vx==0)vx=(pad&128)?-1:1;
    combo=0;cue(430,52);
  }
  if(by>=252){
    energy=120;wing=0;
    lives--;combo=0;cue(330,-35);
    hud();state=lives?SERVE:LOST;
    prompt(lives?"X TO RELAUNCH":" GAME OVER X ");
  }
}
// Keep the trail inside the side rails. The burst is confined to the playfield.
static void effects(int erase) {
  if(flame) {
    int radius=13-flame;
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)if(i||j) {
      int x=flashX+i*radius*2,y=flashY+j*radius;
      if(erase)restore(x-1,y-1,3,3);
      else rect(x-1,y-1,3,3,flame>7?WHITE:flame>4?GOLD:PINK);
    }
  }
  for(int i=4;i>=0;i--) if(trailX[i]){
    int r=i<2?3:i<4?2:1;
    if(erase)restore(trailX[i]-r,trailY[i]-r,2*r+1,2*r+1);
    else rect(trailX[i]-r,trailY[i]-r,2*r+1,2*r+1,i<2?RGB(255,148,59):i<4?PINK:RGB(204,96,255));
  }
}
void _start(void){
  Pad pad={0};
  int prev=0;
  set_mode(0,480,272);set_buffer(VRAM,512,3,0);
  channel=reserve(-1,2048,16);
  music=reserve(-1,4096,16);
  reset();
  bx=240;by=235;
  for(;;){
    wait_vblank();
    soundtrack();
    peek(&pad,1);
    int keys=pad.buttons;
    int launch=(keys&~prev)&0x4008;
    prev=keys;
    effects(1);
    if(flame)flame--;
    for(int i=4;i>0;i--){trailX[i]=trailX[i-1];trailY[i]=trailY[i-1];}
    trailX[0]=state==LIVE?bx:0;trailY[0]=by;
    restore(bat-34-wing,241,68+2*wing,11);
    wing=state==LIVE && (keys&8192) && energy>0 ? 20 : 0;
    if(wing)energy--;
    restore(bx-5,by-5,11,11);
    if(keys&128)bat-=6;
    if(keys&32)bat+=6;
    if(bat<44+wing)bat=44+wing;
    if(bat>436-wing)bat=436-wing;
    if(state==LIVE)play(keys);
    else if(launch){
      if(state==LOST)reset();
      if(state==CLEAR){level++;stage();hud();}
      restore(149,197,182,28);
      state=LIVE;vx=(keys&128)?-2:2;vy=level<3?-3:-4;
      bx=bat;by=235;cue(440,73);
    }
    if(state!=LIVE){
      bx=bat;by=235;
      for(int i=0;i<5;i++)trailX[i]=0;
      flame=0;
    }
    effects(0);
    rect(223,260,100,5,RGB(65,37,108));
    rect(223,260,energy*5/6,5,wing?ICE:GOLD);
    if(wing)for(int side=-1;side<=1;side+=2){
      int x=bat+side*44-10;
      rect(x,242,20,8,INK);
      rect(x,243,20,5,GOLD);
      rect(x,243,20,1,WHITE);
      for(int i=0;i<4;i++)rect(x+2+5*i,245,2,3,PINK);
    }
    rect(bat-34,241,68,10,INK);
    rect(bat-32,241,64,7,ICE);rect(bat-29,241,58,2,WHITE);
    rect(bat-24,245,48,3,RGB(27,113,194));
    rect(bat-32,242,5,5,PINK);rect(bat+27,242,5,5,PINK);
    rect(bx-3,by-5,7,11,INK);rect(bx-5,by-3,11,7,INK);
    rect(bx-2,by-4,5,9,GOLD);rect(bx-4,by-2,9,5,GOLD);
    rect(bx-2,by-3,4,4,WHITE);
  }
}

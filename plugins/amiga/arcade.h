// PAL A500. Include once after defining the 16 hardware colors.
typedef unsigned short U;
typedef unsigned long L;
#define REG(n) (*(volatile U *)(0xdff000+(n)))
#define PTR(n) (*(volatile L *)(0xdff000+(n)))
static unsigned char screen[4][8000] __attribute__((aligned(2)));
static U copper[18];
static const signed char wave[] __attribute__((aligned(2))) =
 {0,29,54,73,85,91,92,91,88,86,83,78,70,58,42,22,
  0,-22,-42,-58,-70,-78,-83,-86,-88,-91,-92,-91,-85,-73,-54,-29};
static U seed=371;
static U rnd(void){ seed=seed*25173u+13849u; return seed; }
static void pixel(int x,int y,U c){
  int off=y*40+(x>>3);
  U m=128>>(x&7);
  for(int p=0;p<4;p++,c>>=1){
    unsigned char *b=&screen[p][off];
    if(c&1)*b|=m; else *b&=~m;
  }
}
static void line(int x,int y,int w,U c){
  // Write whole spans one byte per plane. Keep the two edge masks.
  int end=x+w-1;
  for(int i=x>>3;i<=(end>>3);i++){
    U mask=255;
    if(i==(x>>3))mask>>=x&7;
    if(i==(end>>3))mask&=255<<(7-(end&7));
    int off=40*y+i;
    for(int p=0;p<4;p++){
      unsigned char *b=&screen[p][off];
      if(c&(1<<p))*b|=mask;else *b&=~mask;
    }
  }
}
static void init(void){

  REG(0x8e)=0x2c81; REG(0x90)=0xf4c1;
  REG(0x92)=0x38; REG(0x94)=0xd0;
  REG(0x100)=0x4200; REG(0x102)=REG(0x104)=REG(0x108)=REG(0x10a)=0;
  for(int i=0;i<16;i++)REG(0x180+2*i)=palette[i];
  for(int p=0;p<4;p++){
    copper[4*p]=0xe0+p*4; copper[4*p+1]=(L)screen[p]>>16;
    copper[4*p+2]=0xe2+p*4; copper[4*p+3]=(U)(L)screen[p];
  }
  copper[16]=0xffff;copper[17]=0xfffe;
  PTR(0x80)=(L)copper; REG(0x88)=0;
  PTR(0xa0)=(L)wave; REG(0xa4)=16; REG(0xa6)=423; REG(0xa8)=0;
  REG(0x96)=0x8381;
}
static void frame(void){
  while(((PTR(4)>>8)&511)>=250){}
  while(((PTR(4)>>8)&511)<250){}
}

// A clean backdrop lets us erase a handful of small sprites without
// redrawing 32 KB every frame. Restore whole bytes before drawing any.
static unsigned char clean[4][8000];
static void freeze(void){
  for(int p=0;p<4;p++)for(int i=0;i<8000;i++)clean[p][i]=screen[p][i];
}
static void erase(int x,int y,int w,int h){
  for(int j=y;j<y+h;j++) for(int i=x>>3;i<=(x+w-1)>>3;i++)
    for(int p=0;p<4;p++)screen[p][40*j+i]=clean[p][40*j+i];
}
static void box(int x,int y,int w,int h,int c){
  for(int i=0;i<h;i++)line(x,y+i,w,c);
}
static void disc(int x,int y,int r,int c){
  for(int j=-r;j<=r;j++)for(int i=-r;i<=r;i++)
    if(i*i+j*j<=r*r)pixel(x+i,y+j,c);
}
static void sky(int horizon,int sun){
  for(int y=0;y<200;y++){
    int color=y<horizon/3?0:y<horizon*2/3?1:y<horizon?2:3;
    for(int p=0;p<4;p++)for(int i=0;i<40;i++)screen[p][y*40+i]=(color>>p&1)?255:0;
  }
  for(int i=0;i<64;i++)pixel(32+(rnd()>>8),10+(rnd()>>11),i%3?4:7);
  disc(sun,horizon-24,19,6);
  int h=horizon-12;
  for(int x=0;x<320;x++){
    h+=(int)(rnd()>>14)-1-(x%3==0);
    if(h<horizon-33)h+=2;
    if(h>horizon)h-=2;
    for(int y=h;y<=horizon;y++)pixel(x,y,4);
  }
}
static int left,right,up,down,fire,press,score,lives,mode,tick,volume;
static void note(int period){
  REG(0xa6)=period;
  volume=34;
}
static void controls(void){
  U joy=REG(12);
  left=!!(joy&512); right=!!(joy&2);
  up=left^!!(joy&256); down=right^!!(joy&1);
  int now=!( *(volatile unsigned char*)0xbfe001 & 128);
  press=now&&!fire; fire=now;
  REG(0xa8)=volume;
  if(volume)volume-=2;
}
static void meter(void){
  for(int i=0;i<10;i++)box(8+9*i,5,6,3,i<score?6:4);
  for(int i=0;i<3;i++)box(282+10*i,5,7,3,i<lives?13:4);
}
static void finish(int won){
  mode=won?3:2;
  REG(0x180)=won?0x164:0x601;
  note(won?268:784);
  // Gold tick or red cross, then a fresh fire press to play again.
  box(140,80,40,40,0);
  for(int i=0;i<23;i++){
    if(won)box(147+i,99+(i<7?i:14-i),3,4,6);
    else {box(148+i,88+i,3,3,13);box(170-i,88+i,3,3,13);}
  }
}
static void scene(void),reset(void),play(void);
static int x,y;
int main(void){
  volatile U *ram=(void*)0x30000;
  scene(); freeze(); init();
  for(;;){
    mode=1; score=tick=0; lives=3;
    REG(0x180)=palette[0];
    reset(); meter(); note(532);
    // Draw the initial positions and wait for the first input.
    left=right=down=up=press=fire=0;
    play();
    for(;;){
      frame(); controls();
      if(mode==1){ if(tick||left||right||up||down||fire){ if(tick<32000)tick++; play(); } }
      else if(press)break;
      ram[1]=tick; ram[2]=x; ram[3]=y; ram[4]=score;
      ram[5]=lives; ram[6]=mode; ram[7]=fire; ram[0]=0xa500;
    }
    for(int p=0;p<4;p++)for(int i=0;i<8000;i++)screen[p][i]=clean[p][i];
  }
}

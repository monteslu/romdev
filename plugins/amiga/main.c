// Star Ferry • A500 PAL. Steer left/right to catch ten falling stars.
// Press fire after three misses or a win. No OS after the boot block.
typedef unsigned short U;
typedef unsigned long L;
#define REG(n) (*(volatile U *)(0xdff000+(n)))
#define PTR(n) (*(volatile L *)(0xdff000+(n)))
static unsigned char screen[4][8000] __attribute__((aligned(2)));
static U copper[18];
static const signed char wave[] __attribute__((aligned(2))) =
 {0,29,54,73,85,91,92,91,88,86,83,78,70,58,42,22,
  0,-22,-42,-58,-70,-78,-83,-86,-88,-91,-92,-91,-85,-73,-54,-29};
static const U palette[]={0x102,0x215,0x327,0x548,0xa59,0xf87,0xfc8,0xffe,
                          0x113,0x236,0x349,0x5ce,0xaff,0xd35,0x52a,0xfac};
static volatile struct {U marker,tick,x,y,score,miss,joy,fire;} *const state=(void*)0x30000;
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
  while(w-->0)pixel(x++,y,c);
}
static void landscape(void){
  for(int y=0;y<200;y++){
    int col=y<24?0:y<55?1:y<74?2:y<87?3:y<101?4:y<124?5:y<150?10:9;
    for(int p=0;p<4;p++)for(int i=0;i<40;i++)screen[p][40*y+i]=(col>>p&1)?255:0;
  }
  for(int i=0;i<84;i++) pixel(8+(rnd()>>8),12+(rnd()>>10),i&1?3:7);
  for(int y=-29;y<=29;y++)for(int x=-29;x<=29;x++)
    if(x*x+y*y<=841 && (y<9 || (y&7)>1))pixel(222+x,98+y,y<0?7:6);
  int h=78,near=105;
  for(int x=0;x<320;x++){
    int goal=x<54?76+x/8:x<125?83+(x-54)/2:x<180?119-(x-125)/4:x<207?105+(x-180)/3:114-(x-207)/4;
    h+=(goal>h)-(goal<h)+(int)(rnd()>>14)-1;
    near+=((x<96?110+x/6:126-(x-96)/10)>near?1:-1)+(int)(rnd()>>14)-1;
    for(int y=h;y<132;y++)pixel(x,y,2);
    for(int y=near;y<132;y++)pixel(x,y,8);
  }
  for(int i=0;i<136;i++){
    int y=131+(rnd()>>10);
    line((rnd()>>8)+(rnd()>>11),y,1+(rnd()>>12),y<150?11:10);
    if(i<48)line(189+(rnd()>>10),y,2+(rnd()>>12),i&1?5:6);
  }
}
static void init(void){
  landscape();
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
// Save only the pixels covered by the two moving objects.
static unsigned char under[512];
static int count;
static void rect(int x,int y,int w,int h,int restore){
  for(int j=y;j<y+h;j++)for(int i=x/8;i<=(x+w-1)/8;i++)
    for(int p=0;p<4;p++){
      unsigned char *b=screen[p]+40*j+i;
      if(restore)*b=under[count++];else under[count++]=*b;
    }
}
static void background(int x,int sx,int y,int restore){
  count=0;
  rect(x-15,169,31,12,restore);
  rect(sx-5,y-5,11,11,restore);
}
int main(void){
  init();
  int x=160,sx=160,y=20,score=0,miss=0,vol=0,shown=0;
  state->tick=0;
  state->marker=0xf3aa;
  for(;;){
    frame();
    if(shown)background(x,sx,y,1);
    U joy=REG(12), fire=!( *(volatile unsigned char*)0xbfe001 & 128);
    if(score==10 || miss==3){
      if(fire){ score=miss=0; x=sx=160; y=20; }
    }else{
      if((joy&512)&&x>17)x-=3;
      if((joy&2)&&x<302)x+=3;
      if(++y>=166){
        if(sx>=x-16 && sx<=x+16){score++; REG(0xa6)=422-score*19;}
        else {miss++; REG(0xa6)=751;}
        vol=42; sx=26+(rnd()>>8); y=20;
      }
    }
    REG(0xa8)=vol; if(vol)vol--;
    background(x,sx,y,0); shown=1;
    for(int i=-5;i<=5;i++){
      int a=i<0?-i:i,w=a==0?5:a==1?2:a==2?1:0;
      line(sx-w,y+i,2*w+1,a<2?7:6);
    }
    for(int i=0;i<10;i++){
      int w=i<5?5+i:19-i;
      line(x-w,170+i,2*w+1,i<4?12:i<6?14:i==6?7:13);
    }
    line(x-4,173,9,11); line(x-6,180,13,6);
    if(y==20 || (y==21 && !score && !miss)){
      for(int i=0;i<10;i++)for(int j=5;j<9;j++)line(8+i*11,j,8,i<score?6:2);
      for(int i=0;i<3;i++)for(int j=5;j<9;j++)line(282+i*11,j,8,i<miss?2:13);
    }
    REG(0x180)=score==10?0x175:miss==3?0x601:palette[0];
    state->tick++; state->x=x; state->y=y; state->score=score; state->miss=miss;
    state->joy=joy; state->fire=fire;
  }
}

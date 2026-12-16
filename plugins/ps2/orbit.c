/* Orbit Run. Left/right to steer, catch gold, dodge rocks. Cross to restart. */
typedef unsigned int u32;
#define CSR (*(volatile u32*)0x12001000)
#define CLOCK (*(volatile u32*)0x200000)
#define PILOT (*(volatile u32*)0x200004)
#define GOLD (*(volatile u32*)0x200008)
#define HULL (*(volatile u32*)0x20000c)
#define CHAIN (*(volatile u32*)0x200010)
#define PAD ((volatile unsigned char*)0x20014a)
#define RGB(r,g,b) ((u32)(r)|((u32)(g)<<8)|((u32)(b)<<16)|0x80000000u)
static u32 screen[96][128] __attribute__((aligned(16)));
static void qword(u32 a, u32 b, u32 c, u32 d) {
  volatile u32* fifo = (volatile u32*)0x10006000;
  fifo[0]=a; fifo[1]=b; fifo[2]=c; fifo[3]=d;
}
static void present(void) {
  qword(4, 1u<<28, 14, 0);
  qword(0, 2u<<16, 0x50, 0);
  qword(0, 0, 0x51, 0);
  qword(128, 96, 0x52, 0);
  qword(0, 0, 0x53, 0);
  qword(0x8000 | 3072, 2u<<26, 0, 0);
  for (int y=0;y<96;y++) for (int x=0;x<128;x+=4) {
    u32 *p=&screen[y][x];
    qword(p[0],p[1],p[2],p[3]);
  }
  CSR=8;
  while (!(CSR&8)) {}
}
static const u32 ink[] = {
  0, RGB(19,12,48), RGB(60,49,108), RGB(150,122,173), RGB(247,212,225),
  RGB(255,151,55), RGB(255,227,99), RGB(255,255,230), RGB(230,52,104),
  RGB(64,238,240), RGB(25,122,188), RGB(131,54,125)
};
static const char *ship[]={
  "      7      ","     474     ","     494     ","  4 49a94 4  ",
  " 4744aaa4474 "," 78477777487 ","7443344433447","12 9291929 21"
};
static const char *rock[]={
  "  3333  "," 344433 ","34322332","33222332","13333222"," 2222b1 ","  1111  "
};
static const char *gem[]={
  "   7   ","  767  "," 76556 ","7667567"," 65556 ","  565  ","   5   "
};
static void sprite(int x,int y,const char **s,int h) {
  for(int j=0;j<h;j++) if((unsigned)(y+j)<96)
    for(int i=0;s[j][i];i++) {
      int c=s[j][i];
      if(c!=' ' && (unsigned)(x+i)<128) screen[y+j][x+i]=ink[c>='a'?c-'a'+10:c-'0'];
    }
}
static void digits(int x,int y,int value) {
  const unsigned glyphs[]={0x7b6f,0x2492,0x73e7,0x73cf,0x5bc9,0x79cf,0x79ef,0x7249,0x7bef,0x7bcf};
  for(int i=0;i<4;i++,x-=5,value/=10){
    unsigned bits=glyphs[value%10];
    for(int k=0;k<15;k++) if(bits&(1u<<(14-k))) screen[y+k/3][x+k%3]=ink[7];
  }
}
/* Two ADPCM loops and an independent stereo pickup/damage voice. */
#define SPU ((volatile u32*)0x200200)
static void instrument(void) {
  for(int voice=0;voice<3;voice++) {
    volatile unsigned char *wave=(volatile unsigned char*)(SPU+20+4*voice);
    wave[0]=1; wave[1]=3;
    for(int j=0;j<14;j++) {
      int a=j<4?2*j:j<11?14-2*j:2*j-28;
      int b=a+(j<4 || j>=11?1:-1);
      wave[2+j]=(a&15)|((b&15)<<4);
    }
    SPU[6+voice*4]=0x1fc92a4f;
  }
  SPU[0]=0x32555053;
}
static void note(int v,int pitch,int level,int pan,int start) {
  SPU[4+4*v]=pitch;
  SPU[5+4*v]=((level*(64-pan))>>6)|((u32)((level*(64+pan))>>6)<<16);
  if(start) SPU[1]|=1u<<v;
}
static void music(unsigned t,int cue,int x) {
  static const int bass[]={235,313,209,263};
  static const int riff[]={939,1403,1873,2103,1575,1250,1669,1250,
                           1669,2103,1250,1669,1575,1873,1403,1183};
  int beat=(t>>4)&15;
  note(0,bass[beat>>2],5100-(t&31)*130,-10,!(t&31));
  note(1,riff[beat],3100-(t&15)*200,beat&1?22:-22,!(t&15));
  int age=cue<0?-cue:cue;
  note(2,cue>0?(cue>5?2500:3150):120+age*41,age*470,(x-64)/2,age==12);
}
static void burst(int x,int y,int age,int color) {
  for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++) {
    int xx=x+i*age, yy=y+j*age;
    if((i||j) && (unsigned)xx<128 && (unsigned)yy<96) screen[yy][xx]=ink[color];
  }
}
static void space(unsigned t) {
  for(int y=0;y<96;y++) {
    u32 sky=RGB(10+y/3,10+y/8,39+y/2);
    for(int x=0;x<128;x++) screen[y][x]=sky;
  }
  for(int i=1;i<93;i++) {
    int x=(i*67)&127, y=((i*i*13)+(t*(1+(i%3))>>1))%96;
    screen[y][x]=ink[i%7==0?7:i%3==1?3:2];
  }
  for(int y=0;y<44;y++) for(int x=0;x<44;x++) {
    int a=x-22,b=y-22;
    if(a*a+b*b<484) screen[y+13][x+83]=RGB(88-y,44-y/2,144-y);
    if(a*a+b*b<441) {
      int band=(y+x/4)&7;
      screen[y+13][x+83]=(a+2*b>22)?ink[2]:band==1?ink[8]:RGB(253-y*3,93-y,95+y);
    }
  }
  for(int i=0;i<65;i++) {
    int y=39-i/4;
    screen[y-2][63+i]=ink[11];
    screen[y][63+i]=ink[3];
    screen[y+1][63+i]=ink[4];
  }
}
int main(void) {
  int x=64,score=0,hp=3,flash=0, row[6],col[6],kind[6];
  unsigned seed=27,t=0,age=0;
  int chain=0,cue=0,hitX=64;
  instrument();
  for(int i=0;i<6;i++) row[i]=100;
  for(;;) {
    CLOCK=++t;
    if(hp==0 && !(PAD[1]&64)) {
      hp=3; x=64; score=0;
      cue=flash=chain=0; seed=27; age=0;
      for(int i=0;i<6;i++) row[i]=100;
    }
    if(hp && !(PAD[0]&128) && x>7) x-=2;
    if(hp && !(PAD[0]&32) && x<121) x+=2;
    PILOT=x;
    if(hp) age++;
    space(t);
    for(int i=0;i<6;i++) {
      if(row[i]>=99) {
        if(age>1 && kind[i]) chain=0;
        seed=seed*1664525u+1013904223u;
        col[i]=6+((seed>>16)%116);
        row[i]=age==1?-i*18:-10;
        kind[i]=(i%3==0);
      }
      int y=row[i], dx=col[i]-x;
      if(hp && (score>=80 || (age&1))) row[i]++;
      if(hp && dx>-9 && dx<9 && y>=72 && y<=82) {
        if(kind[i]) {
          if(chain<4) chain++;
          score+=10*chain;
          cue=12; hitX=col[i];
        } else if(!flash) { hp--; flash=24; chain=0; cue=-12; hitX=col[i]; }
        kind[i]=0; row[i]=100;
        continue;
      }
      if(kind[i] && y>=6) {
        screen[y-2][col[i]]=ink[6];
        screen[y-5][col[i]]=ink[5];
      }
      sprite(col[i]-3,y,kind[i]?gem:rock,7);
    }
    GOLD=score; HULL=hp; CHAIN=chain;
    music(t-1,cue,x);
    if(cue) {
      burst(hitX,77,14-(cue<0?-cue:cue),cue<0?8:6);
      cue+=cue<0?1:-1;
    }
    if(flash) flash--;
    if(hp && !(flash&2)) {
      for(int j=0;j<6+(int)(t&3);j++) screen[84+j][x]=ink[j<3?7:j<5?9:10];
      sprite(x-6,77,ship,8);
    }
    if(!hp) {
      for(int j=37;j<57;j++) for(int i=35;i<93;i++) screen[j][i]=ink[j==37||j==56?8:1];
      digits(68,44,score);
      for(int i=-3;i<=3;i++) screen[46+i][80+i]=screen[46+i][80-i]=ink[9];
    }
    for(int j=0;j<10;j++) for(int i=0;i<128;i++) screen[j][i]=ink[1];
    digits(122,2,score);
    for(int i=0;i<4;i++) for(int j=0;j<5;j++)
      screen[5][37+i*7+j]=ink[i<chain?6:2];
    for(int i=0;i<hp;i++) for(int j=3;j<7;j++) for(int k=0;k<6;k++) screen[j][4+8*i+k]=ink[j==3?4:8];
    present();
  }
}

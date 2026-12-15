/* Orbit Run. Left/right to steer, catch gold, dodge rocks. Cross to restart. */
typedef unsigned int u32;
#define CSR (*(volatile u32*)0x12001000)
#define CLOCK (*(volatile u32*)0x200000)
#define PILOT (*(volatile u32*)0x200004)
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
    if(a*a+b*b<441) {
      int band=(y+x/4)&7;
      screen[y+13][x+83]=(a+2*b>22)?ink[2]:band==1?ink[8]:RGB(253-y*3,93-y,95+y);
    }
  }
  for(int i=0;i<65;i++) {
    int y=39-i/4;
    screen[y][63+i]=ink[3];
    screen[y+1][63+i]=ink[4];
  }
}
int main(void) {
  int x=64,score=0,hp=3,flash=0, row[6],col[6],kind[6];
  unsigned seed=27,t=0;
  for(int i=0;i<6;i++) row[i]=100;
  for(;;) {
    CLOCK=++t;
    if(hp==0 && !(PAD[1]&64)) {
      hp=3; x=64; score=0;
      for(int i=0;i<6;i++) row[i]=100;
    }
    if(hp && !(PAD[0]&128) && x>7) x-=2;
    if(hp && !(PAD[0]&32) && x<121) x+=2;
    PILOT=x;
    space(t);
    for(int i=0;i<6;i++) {
      if(row[i]>=99) {
        seed=seed*1664525u+1013904223u;
        col[i]=6+((seed>>16)%116);
        row[i]=t==1?-i*18:-10;
        kind[i]=(i%3==0);
      }
      int y=row[i], dx=col[i]-x;
      if(hp && (score>=80 || (t&1))) row[i]++;
      if(hp && dx>-9 && dx<9 && y>=72 && y<=82) {
        if(kind[i]) score+=10;
        else if(!flash) { hp--; flash=24; }
        row[i]=100;
      }
      sprite(col[i]-3,y,kind[i]?gem:rock,7);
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
    for(int i=0;i<hp;i++) for(int j=3;j<7;j++) for(int k=0;k<6;k++) screen[j][4+8*i+k]=ink[j==3?4:8];
    present();
  }
}

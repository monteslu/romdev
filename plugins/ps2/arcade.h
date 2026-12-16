/* PS2 game kit. Include from one C file. Edit the game first and leave
 * register writes here. Draw back to front in 320 x 240 pixel coordinates. */
typedef unsigned int u32;
typedef struct { int x, y; } Point;
#define CSR (*(volatile u32*)0x12001000)
#define STATE ((volatile u32*)0x200000)
#define PAD ((volatile unsigned char*)0x20014a)
#define RGB(r,g,b) (0x80000000u|(u32)(r)|((u32)(g)<<8)|((u32)(b)<<16))
#define WHITE RGB(255,248,232)
#define ICE RGB(68,247,244)
#define GOLD RGB(255,206,56)
#define PINK RGB(255,53,111)
#define NAVY RGB(18,14,52)
static void qword(u32 a, u32 b, u32 c, u32 d) {
  volatile u32 *fifo=(volatile u32*)0x10006000;
  fifo[0]=a; fifo[1]=b; fifo[2]=c; fifo[3]=d;
}

/* Path 3 PACKED A+D packets. Each tag carries one primitive or state group.
   Vertices are signed 12.4 screen points biased by XYOFFSET_1. */
static void begin(int n) { qword(0x8000|n,1u<<28,14,0); }
static void ad(int reg,u32 low,u32 high) { qword(low,high,reg,0); }
static void setup(void) {
  begin(4);
  ad(0x1a,1,0);
  ad(0x4c,5<<16,0);           /* FRAME_1 PSMCT32, 320-pixel pitch */
  ad(0x40,319<<16,239<<16);   /* SCISSOR_1 */
  ad(0x18,16384,16384);       /* XYOFFSET_1 */
}
static void vertex(Point p) {
  ad(5,(u32)(p.x+16384)|((u32)(p.y+16384)<<16),0);
}
static void rect(int x,int y,int w,int h,u32 color) {
  begin(4); ad(0,6,0); ad(1,color,0x3f800000);
  vertex((Point){x*16,y*16});
  vertex((Point){(x+w)*16,(y+h)*16});
}
static void tri(Point a,Point b,Point c,u32 color) {
  begin(5); ad(0,3,0); ad(1,color,0x3f800000);
  vertex(a); vertex(b); vertex(c);
}
static void shaded(Point a,Point b,Point c,u32 ca,u32 cb,u32 cc) {
  begin(7); ad(0,11,0);
  ad(1,ca,0x3f800000); vertex(a);
  ad(1,cb,0x3f800000); vertex(b);
  ad(1,cc,0x3f800000); vertex(c);
}
static const int sine[16]={0,98,181,237,256,237,181,98,0,-98,-181,-237,-256,-237,-181,-98};
/* Four independent ADPCM voices through the probe's high-level IOP service.
   One 28-sample loop per voice. Pitch = frequency * 4096 * 28 / 48000.
   Bass, arpeggio and kick play under a separate event cue. */
#define SPU ((volatile u32*)0x200200)
static void musicInit(void) {
  static const signed char waves[][28]={
    {0,1,2,3,4,5,6,7,6,5,4,3,2,1,0,-1,-2,-3,-4,-5,-6,-7,-6,-5,-4,-3,-2,-1},
    {0,3,5,6,7,6,5,4,3,3,4,4,3,2,0,-3,-5,-6,-7,-6,-5,-4,-3,-3,-4,-4,-3,-2},
    {0,2,3,4,5,6,7,7,7,6,5,4,3,2,0,-2,-3,-4,-5,-6,-7,-7,-7,-6,-5,-4,-3,-2},
    {0,2,4,6,6,7,7,7,7,7,6,6,4,2,0,-2,-4,-6,-6,-7,-7,-7,-7,-7,-6,-6,-4,-2}
  };
  for (int c=0;c<4;c++) {
    volatile unsigned char *dst=(volatile unsigned char*)(SPU+20+4*c);
    dst[0]=1; dst[1]=3;
    for(int i=0;i<14;i++) dst[2+i]=(waves[c][i*2]&15) | ((waves[c][i*2+1]&15)<<4);
    SPU[6+4*c]=0x1fc92a4f; /* ADSR2, ADSR1 */
  }
  SPU[0]=0x32555053;
}
static void note(int c,int pitch,int volume,int pan,int attack) {
  SPU[4+4*c]=pitch;
  SPU[5+4*c]=(u32)(volume*(64-pan)/64)|((u32)(volume*(64+pan)/64)<<16);
  if (attack) SPU[1]|=1u<<c;
}
static void music(unsigned t,int flash,int x) {
  static const int bass[]={263,209,313,235};
  static const int melody[]={
    1051,1575,1873,1575,2103,1873,1575,1250,
    995,1250,1575,1250,2103,1575,1250,995,
    1250,1575,1873,2500,1873,1575,1250,1575,
    939,1183,1403,1873,1403,1183,939,1403
  };
  int step=(t/TEMPO + 8*KEY)%32, phase=t%TEMPO, beat=t%(2*TEMPO);
  // Keep the lead and bass in the same key. Alternate games use a falling riff.
  int index=KEY%2 ? (step&24)+(7-step%8) : step;
  int pitch=melody[index] * (12+KEY)/12;
  note(0,bass[step/8]*(12+KEY)/12*(step%4==3?2:1),5100-beat*4200/(2*TEMPO),-6,beat==0);
  note(1,pitch,2950-phase*2800/TEMPO,step%2?19:-19,phase==0);
  note(2,beat<5?420-beat*75:120,beat<9?7800-860*beat:0,0,beat==0);
  if (flash>0) note(3,flash>4?2500:3150,flash*620,x,flash==8);
  else if (flash<0) note(3,110-52*flash,-flash*850,x,flash==-8);
  else note(3,0,0,0,0);
}

#define UP 16
#define RIGHT 32
#define DOWN 64
#define LEFT 128
#define CROSS 0x4000
#define MINT RGB(85,238,177)
#define INK RGB(8,10,31)
#define LILAC RGB(173,152,253)
#define BLUE RGB(51,85,174)
static int tick, age, held, tap, result, fx, pan;
static int clamp(int x,int lo,int hi){ return x<lo?lo:x>hi?hi:x; }
static int ab(int v){ return v<0?-v:v; }
static int axis(int key,int a,int b){ return !!(key&b)-!!(key&a); }
static void cue(int good,int x){ fx=good?8:-8; pan=clamp((x-160)/5,-32,32); }

static Point pixel(int x,int y){ return (Point){x*16,y*16}; }
static void gradient(int x,int y,int w,int h,u32 top,u32 bottom) {
  Point a=pixel(x,y), b=pixel(x+w,y), c=pixel(x+w,y+h), d=pixel(x,y+h);
  shaded(a,b,c,top,top,bottom);
  shaded(a,c,d,top,bottom,bottom);
}
static void disk(int x,int y,int r,u32 col) {
  int half=r;
  for(int j=0;j<=r;j++) {
    while(half*half+j*j>r*r) half--;
    rect(x-half,y+j,2*half+1,1,col);
    if(j) rect(x-half,y-j,2*half+1,1,col);
  }
}
static void jewel(int x,int y,int r,u32 col) {
  Point a=pixel(x,y-r), b=pixel(x+r,y), c=pixel(x,y+r), d=pixel(x-r,y);
  shaded(a,b,d,WHITE,col,col); shaded(c,d,b,NAVY,col,col);
  rect(x-2,y-2,3,2,WHITE);
}
static void glint(int x,int y,int size,u32 col) {
  rect(x-size,y,2*size+1,1,col);
  rect(x,y-size,1,2*size+1,col);
  rect(x,y,1,1,WHITE);
}
static void stars(int speed,int n) {
  for(int i=1;i<=n;i++) {
    int x=(i*211+i*i*13)%315,y=((i*91+tick*speed/(1+i%3))%220)+12;
    if((i+tick/9)%11==0) glint(x,y,2,ICE);
    else rect(x,y,1,1,i%2?WHITE:LILAC);
  }
}
/* Three by five uppercase font, packed row-major. */
static void text(int x,int y,const char *s,int scale,u32 color) {
  static const unsigned short font[]={
    0x7b6f,0x2492,0x73e7,0x73cf,0x5bc9,0x79cf,0x79ef,0x7249,0x7bef,0x7bcf,
    0x2bed,0x6bae,0x3923,0x6b6e,0x79e7,0x79e4,0x396b,0x5bed,0x7497,
    0x124a,0x5bad,0x4927,0x5fed,0x5f7d,0x7b6f,0x7be4,0x7b7b,0x6bad,
    0x79cf,0x7492,0x5b6f,0x5b6a,0x5bfd,0x5aad,0x5a92,0x72a7
  };
  for(;*s;s++,x+=4*scale) {
    int id=*s>='A'&&*s<='Z'?*s-'A'+10:*s>='0'&&*s<='9'?*s-'0':-1;
    if(id<0) continue;
    for(int k=0;k<15;k++)
      if(font[id]&(1<<(14-k))) rect(x+k%3*scale,y+k/3*scale,scale,scale,color);
  }
}
static void center(int y,const char *s,int scale,u32 col) {
  int len=0; while(s[len]) len++;
  text(160-(4*len-1)*scale/2,y,s,scale,col);
}
static void number(int x,int y,int n,u32 col) {
  char digits[]={'0'+n/10%10,'0'+n%10,0};
  text(x,y,digits,2,col);
}
static void banner(const char *name,const char *hint) {
  rect(0,0,320,19,INK); rect(0,18,320,1,LILAC);
  center(4,name,2,WHITE);
  rect(0,220,320,20,INK); center(225,hint,2,ICE);
}
static void reset(void);
static void update(void);
static void paint(void);
int main(void) {
  int prev=0;
  setup(); musicInit(); reset();
  for(;;) {
    held=(~(PAD[0]|(PAD[1]<<8))) & (LEFT|RIGHT|UP|DOWN|CROSS);
    if(tick<3) held=0;
    tap=held & ~prev; prev=held;
    if(result && (tap&CROSS)) { result=age=fx=0; reset(); }
    else if(!result) { if(age||held) age++; update(); }
    paint();
    if(result) {
      u32 tone=result>0?MINT:PINK;
      rect(73,86,174,69,INK); rect(73,86,174,3,tone); rect(73,152,174,3,tone);
      center(97,result>0?"YOU WIN":"TRY AGAIN",4,tone);
      center(130,"CROSS TO REPLAY",2,WHITE);
    }
    music(tick,fx,pan);
    if(fx) fx+=fx>0?-1:1;
    STATE[0]=++tick; STATE[4]=result; STATE[5]=age;
    CSR=8; while(!(CSR&8)) {}
  }
}

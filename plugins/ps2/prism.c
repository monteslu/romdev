/* Prism Relay. EE geometry with GS commands and SPU2 voices. Fly through 12
   rotating hoops. Left/right steer. Cross restarts after a win or crash. */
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
static int cam;

static void qword(u32 a, u32 b, u32 c, u32 d) {
  volatile u32 *fifo=(volatile u32*)0x10006000;
  fifo[0]=a; fifo[1]=b; fifo[2]=c; fifo[3]=d;
}

/* Path 3 PACKED A+D packets. Each tag carries one primitive or state group.
   Vertices are signed 12.4 screen points biased by XYOFFSET_1. */
static void begin(int n) { qword(0x8000|n,1u<<28,14,0); }
static void ad(int reg,u32 low,u32 high) { qword(low,high,reg,0); }
/* One repeating 64x64 road tile in GS RAM at byte offset 0x80000.
   An EE-generated image goes through the GIF before any texture sampling. */
static u32 panel(int x,int y) {
  int side=x<32?x:63-x, row=y&15;
  if (side<2) return RGB(22,18,56);
  if (side==2 || side==12 || side==24) return RGB(68,59,124);
  if (side<7 && (y&7)<3) return RGB(148,82,185);
  if (y==0 || (row==0 && side<24)) return RGB(26,21,70);
  if (side<22 && row==1) return RGB(79,72,129);
  if (side<11) return RGB(51,39,102);
  if (side>24 && ((y+side-5)&15)<3) return RGB(90,96,159);
  return RGB(40+side/3,32+side/4,84+side/2);
}
static void upload(void) {
  begin(4);
  ad(0x50,0,0x10800);        /* BITBLTBUF, PSMCT32, width 64 */
  ad(0x51,0,0);
  ad(0x52,64,64);
  ad(0x53,0,0);
  qword(0x8000|1024,2u<<26,0,0);
  for (int y=0;y<64;y++) for (int x=0;x<64;x+=4)
    qword(panel(x,y),panel(x+1,y),panel(x+2,y),panel(x+3,y));
  begin(3);
  ad(0x3f,0,0);              /* TEXFLUSH */
  ad(6,0x4800|(6u<<26)|(2u<<30),1); /* TEX0_1 64x64 PSMCT32 */
  ad(8,0,0);                 /* CLAMP_1 repeat */
}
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
/* Sprite HUD in 128x96 logical units aligned to real pixel boundaries. */
static void span(int y,int left,int right,u32 color) {
  int x=left*5/2, top=y*5/2;
  rect(x,top,(right+1)*5/2-x,(y+1)*5/2-top,color);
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
/* World coordinates use +Y up and +Z forward. All z are positive. */
static Point project(int x,int y,int z) {
  return (Point){2560+(x-cam)*3200/z,1280+(32-y)*3200/z};
}
static void quad(Point a,Point b,Point c,Point d,u32 color) {
  tri(a,b,c,color);
  tri(a,c,d,color);
}
static void panelVertex(Point p,int u,int v,u32 tint) {
  ad(1,tint,0x3f800000);
  ad(3,(u*16)|((u32)v<<20),0);
  vertex(p);
}
/* Divide nearby panels into short strips. This keeps the affine UV
   approximation close to perspective interpolation at the camera. */
static void roadway(int z,int far,int phase) {
  int edge=48-16*(phase&3);
  int step=z<90?6:24;
  int light=z<280?128:99;
  for(int b=far;b>z;b-=step) {
    int a=b-step<z?z:b-step;
    int v0=edge+(far-a)*2/3, v1=edge+(far-b)*2/3;
    int w=a<90?24:48;
    for(int x=-48;x<48;x+=w) {
      Point p=project(x,0,a), q=project(x+w,0,a);
      Point r=project(x+w,0,b), s=project(x,0,b);
      int u0=(x+48)*2/3, u1=(x+w+48)*2/3;
      u32 front=RGB(light,light,145), back=RGB(light,light,138);
      begin(19);
      ad(0,3|8|16|256,0); /* TRIANGLE, IIP, TME, FST */
      panelVertex(p,u0,v0,front); panelVertex(q,u1,v0,front); panelVertex(r,u1,v1,back);
      panelVertex(p,u0,v0,front); panelVertex(r,u1,v1,back); panelVertex(s,u0,v1,back);
    }
  }
}
static void strip(int x,int w,int z,int far,u32 col) {
  quad(project(x,0,z),project(x+w,0,z),project(x+w,0,far),project(x,0,far),col);
}
static const int sine[16]={0,98,181,237,256,237,181,98,0,-98,-181,-237,-256,-237,-181,-98};
static void sky(void) {
  rect(0,96,320,144,RGB(20,15,44));
  for (int y=0;y<96;y++) {
    rect(0,y,320,1,RGB(32+2*y,14+y/2,83+y));
    int dy=y-65;
    if (dy>=-31 && dy<=31 && (y<62 || (y%9)<6)) {
      int x=0;
      while ((x+1)*(x+1)+dy*dy<=961) x++;
      rect(207-x,y,x*2+1,1,RGB(255,250-(dy+31)*3,108));
    }
  }
  for(int i=1;i<69;i++) {
    int x=(i*i*17+3*i)%320,y=18+i*7%50;
    rect(x,y,1,1,RGB(255,166,223));
    if (i%7==0) {rect(x-1,y,3,1,WHITE); rect(x,y-1,1,3,WHITE);}
  }
  for(int i=0;i<46;i++){
    int x=i*7-4-(cam>>1), y=68+(i*13%22);
    rect(x,y,7,96-y,RGB(81,41,123));
    rect(x,y,6,1,RGB(166,73,184));
    for (int j=y+4;j<96;j+=4) rect(x+2,j,2,1,RGB(192,93,154));
  }
}
static void track(int t) {
  for (int i=20;i>=0;i--) {
    int far=60+24*i-(t%24), z=far-24;
    if(z<36) z=36;
    if(z==far) continue;
    int phase=(i+t/24);
    roadway(z,far,phase);
    strip(-49,98,z,z+2,RGB(75,57,141));
    for(int side=-1;side<=1;side+=2) {
      strip(48*side,side*3,z,far,(phase&1)?PINK:WHITE);
      strip(45*side,side,z,far,ICE);
      strip(15*side,side,z,far,RGB(84,72,161));
      if ((phase&3)==0) {
        int x=side*59, h=22+((phase*17+side*9)&31);
        Point p=project(x,0,z),q=project(x,h,z);
        quad(p,q,project(x,h,far),project(x,0,far),RGB(88,52,138));
        quad(p,q,project(x+side*13,h,z),project(x+side*13,0,z),RGB(31,24,72));
        rect(q.x/16-3,q.y/16,6,1,ICE);
        for(int y=q.y/16+4;y<p.y/16;y+=5) rect(q.x/16-2,y,5,2,PINK);
      }
    }
  }
}
static void hoop(int x,int z,int t) {
  /* Rotate the rim about Y and roll its contrasting facets about Z. */
  Point outer[16],inner[16];
  int yaw=sine[(t>>3)&15]/2, cs=256-yaw*yaw/512;
  for(int i=0;i<16;i++) {
    int u=sine[i], v=sine[(i+4)&15];
    int dz=16*u*yaw/65536;
    outer[i]=project(x+16*u*cs/65536,11+16*v/256,z+dz);
    inner[i]=project(x+13*u*cs/65536,11+13*v/256,z+dz);
  }
  for(int i=0;i<16;i++) {
    int j=(i+1)&15, k=(i+(t>>2))&3;
    u32 glow=k==0?WHITE:k==1?GOLD:RGB(255,121,35);
    shaded(outer[i],outer[j],inner[j],glow,glow,WHITE);
    shaded(outer[i],inner[j],inner[i],glow,WHITE,GOLD);
  }
  Point p=project(x,11,z);
  rect(p.x/16-3,p.y/16,7,1,GOLD);
  rect(p.x/16,p.y/16-3,1,7,WHITE);
}
static void craft(int x,int bank,int t) {
  /* Each row is X,Y,Z relative to the fuselage. Rotate about the
     longitudinal axis as the pilot banks, then project each vertex. */
  static const signed char mesh[][3]={
    {0,0,18},{-14,-2,-5},{14,-2,-5},{-5,0,-6},{5,0,-6},
    {0,4,0},{0,-2,-8},{-3,2,3},{3,2,3},{0,3,10},{0,3,-5}
  };
  Point p[11];
  for(int i=0;i<11;i++){
    int u=mesh[i][0],v=mesh[i][1];
    p[i]=project(x+u+(v*bank>>5),7+v-(u*bank>>5),60+mesh[i][2]);
  }
  tri(project(x,0,75),project(x-13,0,54),project(x+13,0,54),NAVY);
  for(int i=1;i<=2;i++) {
    int side=i==1?-1:1;
    shaded(p[0],p[i],p[i+2],WHITE,PINK,RGB(145,29,122));
    tri(p[i],p[i+2],project(x+side*10,7-(side*10*bank>>5),62),PINK);
    Point tail=project(x+side*12,12-(side*12*bank>>5),53);
    shaded(p[i],tail,p[i+2],PINK,WHITE,RGB(112,42,139));
    tri(p[i],tail,project(x+side*12,7-(side*12*bank>>5),54),NAVY);
    rect(tail.x/16-2,tail.y/16-1,5,2,ICE);
    shaded(p[0],p[i+2],p[5],WHITE,i==1?RGB(162,146,241):RGB(84,77,183),WHITE);
    tri(p[i+2],p[5],p[6],i==1?RGB(65,78,153):RGB(43,40,97));
  }
  shaded(p[7],p[8],p[9],ICE,RGB(37,117,234),WHITE);
  tri(p[7],p[8],p[5],RGB(43,91,161));
  tri(p[3],p[4],p[6],NAVY);
  tri(p[3],p[4],p[10],RGB(111,127,201));
  for(int j=0;j<3;j++) rect(p[10].x/16-4-j,p[10].y/16+4+2*j,8+2*j,1,NAVY);
  int cx=p[6].x,cy=p[6].y;
  for(int n=0;n<2;n++){
    int ex=cx+(n?120:-120);
    shaded((Point){ex-80,cy-80},(Point){ex+80,cy-80},(Point){ex,cy+320+(t&3)*40},WHITE,ICE,RGB(77,56,244));
    rect(ex/16-3,cy/16-3,6,2,WHITE);
  }
}

/* A 5x5 finish legend plus the Cross button and replay arrow. */
static void finish(int won) {
  static const unsigned char glyphs[][5]={
    {17,17,21,21,10}, {31,4,4,4,31}, {17,25,21,19,17},
    {14,17,17,17,14}, {17,17,17,17,14}, {31,4,4,4,4}
  };
  for(int j=36;j<57;j++) span(j,40,87,j==36||j==56?(won?ICE:PINK):NAVY);
  for(int i=0;i<3;i++) for(int y=0;y<5;y++) for(int x=0;x<5;x++)
    if (glyphs[i+(won?0:3)][y] & (16>>x)) span(39+y,55+7*i+x,55+7*i+x,WHITE);
  for(int j=-3;j<=3;j++) {
    span(50+j,56+j,57+j,ICE);
    span(50+j,56-j,57-j,ICE);
    span(50+j,68,74-(j<0?-j:j)*2,WHITE);
  }
}

/* Four independent ADPCM voices through the probe's high-level IOP service.
   One 28-sample loop per voice. Pitch = frequency * 4096 * 28 / 48000.
   Bass, arpeggio and kick play under a separate gate cue. */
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
  int step=(t/15)%32, beat=t%30, phase=t%15;
  note(0,bass[step/8]*(step%4==3?2:1),5100-beat*120,-6,beat==0);
  note(1,melody[step],2950-phase*191,step%2?19:-19,phase==0);
  note(2,beat<5?420-beat*75:120,beat<9?7800-860*beat:0,0,beat==0);
  if (flash>0) note(3,flash>4?2500:3150,flash*620,x,flash==8);
  else if (flash<0) note(3,110-52*flash,-flash*850,x,flash==-8);
  else note(3,0,0,0,0);
}

int main(void) {
  static const int lanes[]={0,-24,23,0,24,0,-22,21,-24,22,0,-23,0,24};
  int x=0,bank=0,dist=0,score=0,hp=3,flash=0,gate=0;
  unsigned tick=0;
  setup();
  upload();
  musicInit();
  for (;;) {
    int ended=!hp || score==12;
    if (ended && !(PAD[1]&64)) {
      x=bank=dist=score=flash=gate=ended=0; hp=3;
    }
    if (!ended) {
      int dir=(!(PAD[0]&32))-(!(PAD[0]&128));
      if ((dir>0 && x<32) || (dir<0 && x>-32)) x+=dir;
      bank=(3*bank+12*dir)/4;
      dist+=2;
      if (dist>=180) {
        int dx=x-lanes[gate%14];
        if (dx>=-11 && dx<=11) {score++; flash=8;}
        else {hp--; flash=-8;}
        gate++; dist-=180;
      }
    }
    music(tick,flash,x);
    STATE[0]=++tick; STATE[1]=x+32; STATE[2]=score; STATE[3]=hp;
    cam=x/3;
    sky();
    track(gate*180+dist);
    for(int i=2;i>=0;i--) hoop(lanes[(gate+i)%14],240+i*180-dist,tick+i*29);
    craft(x,bank,tick);
    for(int j=0;j<7;j++) span(j,0,127,NAVY);
    for(int i=0;i<3;i++) for(int y=2;y<5;y++) span(y,4+7*i,8+7*i,i<hp?PINK:RGB(79,51,91));
    for(int i=0;i<12;i++) for(int y=2;y<5;y++) span(y,54+i*6,57+i*6,i<score?ICE:RGB(75,73,123));
    if (flash) {
      for (int j=92;j<96;j++) span(j,0,127,flash>0?ICE:PINK);
      flash+=flash>0?-1:1;
    }
    if (ended) finish(hp);
    CSR=8;
    while (!(CSR&8)) {}
  }
}

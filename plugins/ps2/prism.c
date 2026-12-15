/* Prism Relay. A freestanding EE software rasterizer. Fly through 12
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
static u32 fb[96][128] __attribute__((aligned(16)));
static int cam;

static void qword(u32 a, u32 b, u32 c, u32 d) {
  volatile u32 *fifo=(volatile u32*)0x10006000;
  fifo[0]=a; fifo[1]=b; fifo[2]=c; fifo[3]=d;
}
static void flip(void) {
  qword(4,1u<<28,14,0);
  qword(0,2u<<16,0x50,0); /* PSMCT32, 128 pixels per row */
  qword(0,0,0x51,0);
  qword(128,96,0x52,0);
  qword(0,0,0x53,0);
  qword(0x8000|3072,2u<<26,0,0);
  for (int i=0;i<96;i++) for (int j=0;j<128;j+=4) {
    u32 *p=&fb[i][j];
    qword(p[0],p[1],p[2],p[3]);
  }
  CSR=8;
  while (!(CSR&8)) {}
}

/* World coordinates use +Y up and +Z forward. The nearest track vertex
   is at z=36. None of the triangles can cross the camera plane. */
static Point project(int x,int y,int z) {
  return (Point){64+(x-cam)*80/z,32+(32-y)*80/z};
}
static void span(int y,int x0,int x1,u32 color) {
  if ((unsigned)y>=96) return;
  if (x0<0) x0=0;
  if (x1>127) x1=127;
  for (int x=x0;x<=x1;x++) fb[y][x]=color;
}
static void tri(Point a,Point b,Point c,u32 color) {
  Point tmp;
  if (b.y<a.y) {tmp=a; a=b; b=tmp;}
  if (c.y<b.y) {tmp=c; c=b; b=tmp;}
  if (b.y<a.y) {tmp=a; a=b; b=tmp;}
  if (c.y<0 || a.y>95 || c.y==a.y) return;
  int dx=(c.x-a.x)*256/(c.y-a.y), x=a.x*256;
  for (int i=0;i<2;i++) {
    if (a.y!=b.y) {
      int ds=(b.x-a.x)*256/(b.y-a.y), s=a.x*256;
      for (int y=a.y;y<b.y;y++,s+=ds,x+=dx)
        span(y,(x<s?x:s)>>8,(x<s?s:x)>>8,color);
    }
    a=b; b=c;
  }
}
static void quad(Point a,Point b,Point c,Point d,u32 color) {
  tri(a,b,c,color);
  tri(a,c,d,color);
}
static void strip(int x,int w,int z,int far,u32 col) {
  quad(project(x,0,z),project(x+w,0,z),project(x+w,0,far),project(x,0,far),col);
}
static const int sine[16]={0,98,181,237,256,237,181,98,0,-98,-181,-237,-256,-237,-181,-98};
static void sky(void) {
  for (int y=0;y<39;y++) {
    span(y,0,127,RGB(32+5*y,14+y,83+2*y));
    int dy=y-26;
    if (dy<13 && dy>-13 && (y<25 || (y&3))) {
      int x=0;
      while ((x+1)*(x+1)+dy*dy<=156) x++;
      span(y,83-x,83+x,RGB(255,250-6*(dy+12),108));
    }
  }
  for(int i=1;i<37;i++) fb[7+i*7%19][i*i*17%128]=RGB(255,166,223);
  for(int i=0;i<23;i++){
    int x=i*6-3-(cam>>2), h=29+(i*7%9);
    for(int y=h;y<39;y++) span(y,x,x+4,y==h?RGB(166,73,184):RGB(81,41,123));
  }
  for (int y=39;y<96;y++) span(y,0,127,RGB(20,15,44));
}
static void track(int t) {
  for (int i=20;i>=0;i--) {
    int far=60+24*i-(t%24), z=far-24;
    if(z<36) z=36;
    if(z==far) continue;
    int phase=(i+t/24);
    strip(-49,98,z,far,(phase&1)?RGB(45,38,94):RGB(42,34,86));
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
        span(q.y,q.x-2,q.x+2,ICE);
        for(int y=q.y+3;y<p.y;y+=3) span(y,q.x-1,q.x+1,PINK);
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
    quad(outer[i],outer[j],inner[j],inner[i],k==0?WHITE:k==1?GOLD:RGB(255,121,35));
  }
  Point p=project(x,11,z);
  span(p.y,p.x-1,p.x+1,GOLD);
  span(p.y-1,p.x,p.x,WHITE);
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
    tri(p[0],p[i],p[i+2],i==1?RGB(232,77,142):RGB(160,41,112));
    tri(p[i],p[i+2],project(x+side*10,7-(side*10*bank>>5),62),PINK);
    span(p[i].y-1,p[i].x-1,p[i].x+1,ICE);
    tri(p[0],p[i+2],p[5],i==1?WHITE:RGB(159,168,231));
    tri(p[i+2],p[5],p[6],i==1?RGB(65,78,153):RGB(43,40,97));
  }
  tri(p[7],p[8],p[9],ICE);
  tri(p[7],p[8],p[5],RGB(43,91,161));
  tri(p[3],p[4],p[6],NAVY);
  tri(p[3],p[4],p[10],RGB(111,127,201));
  int cx=p[6].x,cy=p[6].y;
  for(int n=0;n<2;n++){
    int ex=cx+(n?3:-3);
    tri((Point){ex-2,cy-2},(Point){ex+2,cy-2},(Point){ex,cy+8+(t&3)},ICE);
    span(cy-1,ex-1,ex+1,WHITE);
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
    if (glyphs[i+(won?0:3)][y] & (16>>x)) fb[39+y][55+7*i+x]=WHITE;
  for(int j=-3;j<=3;j++) {
    span(50+j,56+j,57+j,ICE);
    span(50+j,56-j,57-j,ICE);
    span(50+j,68,74-(j<0?-j:j)*2,WHITE);
  }
}

int main(void) {
  static const int lanes[]={0,-24,23,0,24,0,-22,21,-24,22,0,-23,0,24};
  int x=0,bank=0,dist=0,score=0,hp=3,flash=0,gate=0;
  unsigned tick=0;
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
    flip();
  }
}

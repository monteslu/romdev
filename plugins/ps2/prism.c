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
  if (side==25) return RGB(110,105,190);
  if (side>25 && y<32 && y>27) return RGB(72,66,141);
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
static Point px(int x,int y) { return (Point){x*16,y*16}; }
static void glint(Point p,int r,u32 tint) {
  int x=p.x/16,y=p.y/16;
  rect(x-r,y,2*r+1,1,tint);
  rect(x,y-r/2,1,r+1,WHITE);
  rect(x-1,y,3,1,WHITE);
}
static void sky(void) {
  rect(0,96,320,144,RGB(20,15,44));
  /* Sunset with a warm band of haze over the distant ridge. */
  for (int y=17;y<96;y++) {
    int h=y-17,dy=y-62;
    rect(0,y,320,1,RGB(41+(h>69?209:h*3),19+h*h/53,99+h-h*h/80));
    if (dy>=-33 && dy<=33 && (y<60 || (y%9)<6)) {
      int x=0;
      while ((x+1)*(x+1)+dy*dy<=1089) x++;
      rect(205-x,y,x*2+1,1,RGB(255,250-(dy+33)*2,174-2*(dy+33)));
    }
  }
  for(int i=1;i<44;i++) {
    int x=(i*i*17+3*i)%320,y=18+i*7%35;
    if(x>171 && x<239) continue;
    if (i%9==0) glint(px(x,y),2,ICE);
    else rect(x,y,1,1,RGB(225,155,224));
  }
  for(int i=0;i<15;i++){
    int x=i*25-15-cam/2,y=55+(i*i*13%21);
    shaded(px(x-32,96),px(x,y),px(x+42,96),PINK,RGB(147,57,143),RGB(246,121,132));
  }
  for(int i=0;i<41;i++){
    int x=i*9-16-cam,y=69+(i*13%19);
    rect(x,y,10,96-y,RGB(97,49,129));
    rect(x,y,8,1,RGB(246,126,172));
  }
}

/* Pairs of elevated banks scroll past at road speed. The station index
   determines the roof silhouette, terraces, light strips and antennae. */
static void tower(int side,int z,int far,unsigned seed) {
  int x=side*(62+(seed&15)), w=side*(12+((seed>>4)&15));
  int h=27+((seed>>8)%49);
  Point a=project(x,h,z),b=project(x+w,h,z),c=project(x,h,far);
  Point d=project(x,0,z),e=project(x+w,0,z),f=project(x,0,far);
  u32 light=seed&64?ICE:RGB(255,86,170);
  u32 dark=z>240?RGB(71,38,107):RGB(24,18,66);
  u32 rim=z>240?RGB(141,59,151):RGB(91,53,154);
  if(h<32)quad(a,b,project(x+w,h,far),c,rim);
  shaded(a,c,f,rim,RGB(220,90,156),dark);
  shaded(a,f,d,rim,dark,dark);
  shaded(a,b,e,RGB(65,38,112),dark,NAVY);
  shaded(a,e,d,RGB(65,38,112),NAVY,dark);
  if(seed&128){
    Point top=project(x+w/2,h+12,z);
    tri(a,b,top,dark);
    rect(top.x/16,top.y/16-7,1,8,NAVY);
    glint((Point){top.x,top.y-112},2,PINK);
  }
  quad(a,c,project(x,h-1,far),project(x,h-1,z),light);
  /* Recessed service shafts and lit floor bands on the track side. */
  if(z<220){
    int mid=z+(far-z)/2;
    quad(project(x,h,mid),project(x,h,mid+3),project(x,0,mid+3),project(x,0,mid),dark);
    for(int y=h-4;y>2;y-=7){
      int end=(seed&(1u<<(y%31)))?far-2:mid-1;
      quad(project(x,y,z+1),project(x,y,end),project(x,y-1,end),project(x,y-1,z+1),
           y%3?rim:light);
    }
  }
  int X=a.x/16,Y=a.y/16,W=b.x/16-X;
  if(W<0){X+=W;W=-W;}
  if(W<4 || X>319 || X+W<0)return;
  rect(X+1,Y+2,W-2,1,light);
  if(W>8){
    rect(X+W/3,Y+4,2,d.y/16-Y-4,RGB(100,56,146));
    for(int y=Y+6;y<d.y/16;y+=5){
      seed=1664525*seed+1013904223;
      if(y<18 || (seed>>30)==0)continue;
      rect(X+W/2,y,W/3,2,(seed&8)?light:rim);
      if(seed&16)rect(X+1,y,2,1,GOLD);
    }
  }
}
static void track(int t) {
  for (int i=20;i>=0;i--) {
    int far=60+24*i-(t%24), z=far-24;
    if(z<36) z=36;
    if(z==far) continue;
    int phase=(i+t/24);
    roadway(z,far,phase);
    if (!(phase&3)) strip(-49,98,z,z+1,RGB(75,57,141));
    for(int side=-1;side<=1;side+=2) {
      strip(48*side,side*3,z,far,(phase&1)?PINK:WHITE);
      strip(45*side,side,z,far,ICE);
      if ((phase&7)==2 || (phase&7)==3) {
        int u=side*29;
        quad(project(u,0,z),project(u+side*3,0,z),project(u,0,z+8),project(u-side*3,0,z+8),ICE);
      }
      if ((phase&1)==0) tower(side,z,far,((unsigned)phase+side*47u)*2654435761u);
      int rail=side*51;
      Point a=project(rail,6,z),b=project(rail,6,far);
      quad(a,b,project(rail,0,far),project(rail,0,z),NAVY);
      quad(a,b,project(rail,5,far),project(rail,5,z),(phase&3)?ICE:WHITE);
      if((phase&3)==0)glint(a,5,ICE);
    }
  }
}
static void hoop(int x,int z,int t) {
  /* Project both faces of the gate. The approaching rim has extra
     segments while distant gates use a cheaper silhouette. */
  static const int arc[]={0,50,98,142,181,213,237,251,256,251,237,213,181,142,98,50,
    0,-50,-98,-142,-181,-213,-237,-251,-256,-251,-237,-213,-181,-142,-98,-50};
  Point outer[32],inner[32],back[32];
  int yaw=arc[(t>>2)&31]/3, cs=256-yaw*yaw/512;
  int step=z>245?4:z>160?2:1;
  for(int i=0;i<32;i+=step) {
    int u=arc[i]*cs/256,v=arc[(i+8)&31],d=z*256+16*arc[i]*yaw/256;
    #define R(r,depth) (Point){2560+((x-cam)*256+u*(r))*3200/(d+depth*256),1280+(4864-v*(r))*3200/(d+depth*256)}
    outer[i]=R(16,0);inner[i]=R(14,0);back[i]=R(16,5);
    #undef R
  }
  for(int i=0;i<32;i+=step){
    int j=(i+step)&31;
    quad(back[i],back[j],inner[j],inner[i],RGB(187,55,87));
  }
  for(int i=0;i<32;i+=step){
    int j=(i+step)&31,k=(i+(t>>1))&7;
    u32 a=k<2?WHITE:k<5?GOLD:RGB(255,107,35);
    shaded(outer[i],outer[j],inner[j],a,a,WHITE);
    shaded(outer[i],inner[j],inner[i],a,WHITE,GOLD);
    if(z<160 && k==0)glint(outer[i],650/z,GOLD);
  }
  Point p=project(x,13,z);
  rect(p.x/16-3,p.y/16,7,1,GOLD);
  rect(p.x/16,p.y/16-3,1,7,WHITE);
}
/* Quarter-unit model coordinates keep the canopy and nozzle bevels
   stable during roll. Positive depth points towards the nose. */
static int pilot,roll,lift;
static Point hull(int u,int v,int depth) {
  int z=240+depth;
  return (Point){2560+((pilot-cam)*12800+u*3200+v*roll*100)/z,
                1280+((100-v)*3200+u*roll*100)/z+lift};
}
static void engine(int s,int t) {
  Point center=hull(s*24,1,-25);
  Point rim[8],inner[8];
  for(int j=0;j<8;j++){
    int dx=sine[j*2],dy=sine[(j*2+4)&15];
    rim[j]=hull(s*24+dx*10/256,1+dy*10/256,-25);
    inner[j]=hull(s*24+dx*7/256,1+dy*7/256,-26);
  }
  for(int j=0;j<8;j++){
    int k=(j+1)&7;
    quad(rim[j],rim[k],inner[k],inner[j],j==0||j==7?WHITE:j==1||j==6?RGB(98,121,203):NAVY);
    shaded(inner[j],inner[k],center,RGB(39,76,254),ICE,WHITE);
  }
  int len=52+sine[(t+s*3)&15]/50;
  Point tip=hull(s*27,1,-25-len);
  shaded(inner[6],inner[2],tip,ICE,ICE,RGB(106,37,247));
  shaded(inner[7],inner[1],hull(s*26,1,-18-len),WHITE,WHITE,ICE);
  glint(center,12,ICE);
  for(int i=0;i<6;i++){
    int a=(t*3+i*13)&63;
    Point p=hull(s*25+sine[(i*3+t/6)&15]/24,-2-i,-28-a);
    rect(p.x/16,p.y/16,1,1+(a&3),i&1?ICE:WHITE);
  }
}
static void craft(int x,int bank,int t) {
  pilot=x; roll=bank; lift=sine[(t/3)&15]/10;
  Point shadowTip=project(x,0,82);
  for(int side=-1;side<=1;side+=2){
    Point wing=project(x+side*15,0,55),tail=project(x,0,52);
    shaded(shadowTip,wing,tail,RGB(47,38,94),RGB(36,29,79),NAVY);
  }
  Point nose=hull(0,2,96),peak=hull(0,23,31),keel=hull(0,-11,-32);
  for(int s=-1;s<=1;s+=2) {
    #define H(u,v,d) hull(s*(u),v,d)
    u32 silver=s<0?RGB(145,152,227):RGB(255,191,186);
    u32 shadow=RGB(62,52,126),violet=RGB(127,35,137);
    /* Swept wings, dark trailing edges and raised navigation lights. */
    Point root=H(11,2,43),tip=H(72,0,-23),edge=H(43,0,-19);
    tri(root,tip,H(18,-6,-20),NAVY);
    shaded(root,tip,edge,WHITE,silver,shadow);
    shaded(root,edge,H(19,0,-14),WHITE,PINK,violet);
    tri(H(32,2,19),H(64,1,-16),H(54,1,-16),PINK);
    shaded(tip,H(69,13,-29),H(54,1,-20),violet,WHITE,PINK);
    glint(H(69,13,-29),4,ICE);
    /* Twin stabilizers rise out of the engine fairings. */
    Point fin=H(40,38,-24),base=H(31,5,-16);
    shaded(H(24,3,28),fin,base,PINK,WHITE,violet);
    tri(H(29,10,14),H(39,34,-22),H(32,11,-14),PINK);
    tri(fin,H(40,21,-26),base,NAVY);
    quad(H(35,26,-12),H(39,29,-23),H(38,24,-22),H(34,21,-10),WHITE);
    Point scoop=H(23,6,38),lip=H(24,12,-25);
    shaded(scoop,H(34,1,-25),lip,silver,shadow,WHITE);
    shaded(scoop,lip,H(13,1,-25),WHITE,silver,shadow);
    tri(H(23,9,13),H(27,12,-21),H(21,12,-21),PINK);
    /* Faceted spine and cockpit with a reflected horizon. */
    Point side=H(15,2,-12),glass=H(11,7,11);
    shaded(nose,side,peak,WHITE,silver,WHITE);
    shaded(peak,side,H(0,9,-22),WHITE,shadow,silver);
    shaded(H(0,8,69),glass,peak,WHITE,RGB(28,76,190),ICE);
    shaded(glass,peak,H(0,10,0),NAVY,ICE,RGB(16,120,226));
    tri(H(0,22,33),H(8,12,19),H(0,19,27),WHITE);
    shaded(side,H(0,9,-22),keel,shadow,silver,NAVY);
    tri(H(12,0,-19),H(0,2,-25),keel,NAVY);
    engine(s,t);
    #undef H
  }
  /* The rear glass covers both halves of the spine. */
  Point top=hull(0,21,33),left=hull(-9,9,11),right=hull(9,9,11),base=hull(0,9,0);
  shaded(top,left,base,WHITE,RGB(21,163,246),RGB(14,35,118));
  shaded(top,right,base,ICE,RGB(23,79,177),NAVY);
  tri(top,hull(-8,10,12),hull(0,16,21),ICE);
  for(int i=0;i<3;i++){
    Point a=hull(-7+i,6-3*i,-24),b=hull(7-i,6-3*i,-24);
    quad(a,b,(Point){b.x,b.y+22},(Point){a.x,a.y+22},i==2?PINK:NAVY);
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
    rect(0,0,320,17,NAVY);
    rect(0,16,320,1,RGB(107,59,153));
    for(int i=0;i<3;i++) {
      int u=9+i*19;
      quad(px(u,4),px(u+15,4),px(u+11,12),px(u-4,12),i<hp?PINK:RGB(79,51,91));
      if(i<hp)rect(u,5,13,1,RGB(255,160,184));
    }
    for(int i=0;i<12;i++){
      int u=136+i*15;
      quad(px(u,5),px(u+12,5),px(u+9,11),px(u-3,11),i<score?ICE:RGB(75,73,123));
      if(i==score)rect(u,5,11,1,GOLD);
    }
    if (flash) {
      for (int j=92;j<96;j++) span(j,0,127,flash>0?ICE:PINK);
      flash+=flash>0?-1:1;
    }
    if (ended) finish(hp);
    CSR=8;
    while (!(CSR&8)) {}
  }
}

/* NEON PASS — collect twelve amber prisms on a three-lane skyway.
 * Left/right steer, Start or A begins a run. Freestanding big-endian SH-2.
 * VDP2 supplies the bitmap, VDP1 draws polygons and the HUD. */
typedef unsigned short u16;
typedef unsigned char u8;
#define MEM(a) ((volatile u16 *)(a))
#define REG(a) (*MEM(a))
#define BYTE(a) (*(volatile u8 *)(a))
#define V2(i) REG(0x25f80000+(i))
#define RGB(r,g,b) (0x8000|(r)|((g)<<5)|((b)<<10))
#define ICE RGB(14,31,31)
#define INDIGO RGB(6,5,16)
#define GOLD RGB(31,21,4)
#define CHERRY RGB(31,3,9)
#define WHITE RGB(31,31,31)
static volatile u16 *cmd;
static int tick, mode, score, shields, x, lane, prev, spawn, serial;
static unsigned seed;
struct drop {int z,lane,red;};
static struct drop items[4];

static unsigned random8(void){
  seed=seed*1664525u+1013904223u;
  return seed>>24;
}
static void rect(int x0,int y0,int w,int h,int c){
  for (int y=y0;y<y0+h;y++){
    volatile u16 *row=MEM(0x25e00000)+y*512+x0;
    for(int i=0;i<w;i++) row[i]=c;
  }
}
static void sunset(void){
  V2(0x110)=0; V2(0x20)=0;
  V2(0x28)=0x32; V2(0xf8)=1;
  V2(0xe0)=0x20; V2(0xf0)=6;
  V2(0xac)=0; V2(0xae)=0;
  for(int y=0;y<224;y++){
    int c=y<96 ? RGB(5+(y>>2),3+(y>>3),17+(y>>4)) : INDIGO;
    rect(0,y,320,1,c);
  }
  for(int i=0;i<96;i++)rect(30+random8(),random8()>>2,1,1,WHITE);
  for(int i=-31;i<=31;i++){
    int w=0;
    while(w*w+i*i<961)w++;
    if(i<0 || (i&3)!=0)rect(160-w,61+i,w*2,1,RGB(31,21-(i>>2),7+(i>>3)));
  }
  for(int i=0;i<320;i++){
    int h=(i&63)-32; if(h<0)h=-h;
    rect(i,64+h,1,39-h,RGB(12,6,21));
  }
  for(int i=0;i<320;i+=8){
    int h=9+(random8()&31);
    rect(i,106-h,8,h,RGB(4,4,13));
    for(int j=3;j<h;j+=5)if(random8()&1)rect(i+2,106-h+j,3,1,RGB(27,13,24));
  }
  for(int y=106;y<224;y++){
    int d=y-106, w=d+26;
    rect(160-w,y,w*2,1,RGB(3+(d>>5),3,10+(d>>5)));
    for(int k=-1;k<=1;k+=2){
      rect(160+k*w-1,y,3,1,RGB(31,7,22));
      rect(160+k*((w*85)>>8),y,1,1,RGB(11,8,23));
    }
  }
  V2(0x20)=1;
}
static void quad(int top,int y,int a,int bottom,int v,int b,int color){
  cmd[0]=4; cmd[2]=0xc0; cmd[3]=color;
  cmd[6]=top-a; cmd[7]=y; cmd[8]=top+a; cmd[9]=y;
  cmd[10]=bottom+b; cmd[11]=v; cmd[12]=bottom-b; cmd[13]=v;
  cmd+=16;
}
static void box(int cx,int y,int w,int h,int color){quad(cx,y,w,cx,y+h,w,color);}
static void gem(int cx,int y,int w,int red){
  quad(cx,y-w,0,cx,y,w,red?CHERRY:GOLD);
  quad(cx,y,w,cx,y+w,0,red?RGB(18,1,8):RGB(31,10,3));
  if(red)box(cx,y-1,w>>1,2,WHITE);
  else {
    quad(cx,y-(w>>1),0,cx,y,w>>1,WHITE);
    quad(cx,y,w>>1,cx,y+(w>>1),0,RGB(31,29,11));
  }
}
/* Packed 3x5 uppercase forms. Upload as 8x12 transparent RGB glyphs. */
static const u16 font[]={
  075557,026227,071747,071717,055711,074717,074757,071111,075757,075717,
  025755,065656,034443,065556,074647,074644,034553,055755,072227,011152,
  055655,044447,057555,057755,025552,075744,025573,065655,074217,072222,
  055557,055552,055775,055255,055222,071247
};
static void letters(void){
  volatile u16 *p=MEM(0x25c10000);
  for(int i=0;i<36;i++)for(int y=0;y<12;y++)for(int col=0;col<8;col++){
    int on=y<10 && col<6 && ((font[i]>>(14-(y>>1)*3-(col>>1)))&1);
    *p++=on?(y<6?WHITE:ICE):INDIGO;
  }
}
static void glyph(int ax,int y,int id){
  cmd[0]=0;cmd[2]=0x68;cmd[3]=0;cmd[4]=0x2000+id*24;cmd[5]=0x10c;
  cmd[6]=ax;cmd[7]=y;cmd+=16;
}
static void text(int ax,int y,const char *s){
  for(;*s;s++,ax+=8)if(*s!=' ')glyph(ax,y,*s-'A'+10);
}
static int buttons(void){
  BYTE(0x20100079)=0x60; BYTE(0x20100075)=0x20;
  int d=(~BYTE(0x20100075))&15;
  BYTE(0x20100075)=0x40;
  return d|(((~BYTE(0x20100075))&15)<<4);
}
/* One looping triangular wavetable shared by two SCSP voices. */
static void sound(void){
  REG(0x25a00000)=7; REG(0x25a00002)=0xfffc;
  REG(0x25a00004)=0; REG(0x25a00006)=8; REG(0x25a00008)=0x60fe;
  BYTE(0x20100063)=1; BYTE(0x2010001f)=6;
  REG(0x25b00400)=0x20f;
  for(int i=0;i<64;i++) MEM(0x25a01000)[i]=((i<32?i:63-i)-16)*320;
  for(int i=0;i<2;i++){
    volatile u16 *s=MEM(0x25b00000)+i*16;
    s[1]=0x1000; s[2]=0; s[3]=64; s[4]=31; s[5]=31;
    s[6]=0x200; s[9]=0; s[11]=0xe000;
  }
}
static void note(int id,int pitch){
  volatile u16 *s=MEM(0x25b00000)+id*16;
  s[0]=0x1020;
  if(pitch){s[8]=pitch;s[0]=0x1820;}
}
static void advance(void){
  static const u16 arp[]={0x7600,0x7900,0x7a00,0x7d00,0x7540,0x7800,0x7900,0x7a00,
    0x7400,0x7600,0x7800,0x7a00,0x7480,0x7600,0x7900,0x7800};
  if(!(tick&7))note(0,arp[(tick>>3)&15]);
  if((tick&7)==6)note(0,0);
  if(!(tick&15))note(1,0);
  int b=buttons(), edge=b&~prev;
  prev=b;
  if(mode!=1){
    if(edge&0xf0){
      mode=1;score=serial=spawn=lane=x=0;shields=3;seed=123;
      for(int i=0;i<4;i++)items[i].z=0;
    }
    return;
  }
  if((edge&4)&&lane>-1)lane--;
  if((edge&8)&&lane<1)lane++;
  x+=(lane*76-x)>>2;
  if(spawn==0){
    struct drop *it=&items[serial&3];
    it->z=1; it->lane=((random8()*3)>>8)-1; it->red=serial&1;
    spawn=48-score; serial++;
  }
  spawn--;
  for(int i=0;i<4;i++)if(items[i].z){
    struct drop *it=items+i;
    if(++it->z==96){
      int delta=x-it->lane*76;
      if(delta>-28 && delta<28){
        if(it->red){shields--;note(1,0x6c80);}
        else {score++;note(1,0x0380);}
        it->z=0;
      }
    }
    if(it->z>110)it->z=0;
  }
  if(!shields)mode=2;
  if(score==12)mode=3;
}
static void draw(void){
  cmd=MEM(0x25c00000);
  cmd[0]=9;cmd[10]=319;cmd[11]=223;cmd+=16;
  cmd[0]=10;cmd[6]=0;cmd[7]=0;cmd+=16;
  for(int i=0;i<6;i++){
    int d=(i*20+tick*2)&127;
    d=(d*d)>>7;
    int w=d+26;
    if(d<115)quad(160,d+106,w,160,d+107,w,RGB(9,5,20));
  }
  for(int i=0;i<4;i++)if(items[i].z){
    int z=items[i].z,d=(z*z)>>7;
    gem(160+items[i].lane*(18+((d*13)>>4)),106+d,3+(d>>3),items[i].red);
  }
  int cx=160+x;
  quad(cx,185,14,cx,202+(tick&7),1,RGB(10,13,31));
  quad(cx,182,9,cx,199,1,ICE);
  quad(cx,166,1,cx,190,22,RGB(5,8,18));
  quad(cx,166,1,cx,185,22,ICE);
  quad(cx,162,1,cx,189,9,WHITE);
  quad(cx,168,1,cx,183,5,RGB(7,8,26));
  box(cx,189,7,2,GOLD);
  if(mode==1){
    box(44,7,38,15,INDIGO);
    text(11,10,"GEMS"); glyph(54,10,score>=10);glyph(62,10,score>=10?score-10:score);
    for(int i=0;i<shields;i++)gem(300-i*17,15,6,0);
  } else {
    box(160,18,69,21,INDIGO);
    text(125,24,mode==2?"GAME OVER":mode==3?"PASS WON":"NEON PASS");
    box(160,115,84,40,INDIGO);
    text(109,121,"COLLECT GOLD");
    text(125,138,"PRESS A");
    gem(91,126,7,0);gem(225,126,7,0);
  }
  cmd[0]=0x8000;
}
void main(void){
  sunset();letters();sound();
  REG(0x25d00006)=0; REG(0x25d00008)=0; REG(0x25d0000a)=0x50df;
  draw();REG(0x25d00004)=2;
  for(;;){
    while(V2(4)&8){}
    while(!(V2(4)&8)){}
    tick=(tick+1)&32767;
    advance();draw();
    volatile u16 *status=MEM(0x060ff800);
    status[0]=0xbeef; status[1]=mode; status[2]=tick; status[3]=x;
    status[4]=score; status[5]=shields; status[6]=lane;
  }
}

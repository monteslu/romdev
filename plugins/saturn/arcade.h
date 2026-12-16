/* Shared Saturn hardware for a single-file game. Keep this header next to main.c.
 * VDP2 holds the static scene. The VDP1 draw list is rebuilt at VBlank.
 * Define backdrop, reset, update and render in main.c. */
#ifndef ARCADE_H
#define ARCADE_H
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

enum { UP=1, DOWN=2, LEFT=4, RIGHT=8, ACTION=0x70, START=128 };
enum { TITLE, PLAY, LOSS, WIN };
static int tick, mode, score, shields, x, lane, pad, edge, elapsed;
static unsigned seed;
static void backdrop(void), reset(void), update(void), render(void);
static int clamp(int v,int lo,int hi){return v<lo?lo:v>hi?hi:v;}
static int mag(int v){return v<0?-v:v;}
/* Triangle wave, -16 to 16. */
static int wave(int phase){return mag((phase&63)-32)-16;}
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

/* Bitmap primitives only run at boot. Clip at the visible edges. */
static void paint(int l,int t,int w,int h,int c){
  int r=clamp(l+w,0,320), b=clamp(t+h,0,224);
  l=clamp(l,0,320);t=clamp(t,0,224);
  if(l<r && t<b)rect(l,t,r-l,b-t,c);
}
static void disc(int cx,int cy,int r,int c){
  for(int i=-r;i<=r;i++){
    int w=0;
    while(w*w+i*i<r*r)w++;
    paint(cx-w,cy+i,2*w+1,1,c);
  }
}
/* VDP1 polygon widths are half-widths. */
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
/* Packed 3x5 uppercase forms. Upload as 8x12 RGB glyphs on indigo. */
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
  for(;*s;s++,ax+=8)if(*s!=' ')glyph(ax,y,*s<'A'?*s-'0':*s-'A'+10);
}
static void center(int y,const char *s){
  int l=0;
  while(s[l])l++;
  text(161-l*4,y,s);
}
static void number(int ax,int y,int n){
  int tens=0;
  while(n>=10){n-=10;tens++;}
  glyph(ax,y,tens);glyph(ax+8,y,n);
}
static void panel(int cx,int top,int w,int h,int trim){
  quad(cx,top+3,w+3,cx,top+h+3,w-3,RGB(1,1,6));
  quad(cx,top,w+3,cx,top+h,w-3,trim);
  quad(cx,top+2,w+1,cx,top+h-2,w-5,INDIGO);
}
static int buttons(void){
  BYTE(0x20100079)=0x60; BYTE(0x20100075)=0x20;
  int d=(~BYTE(0x20100075))&15;
  BYTE(0x20100075)=0x40;
  return d|(((~BYTE(0x20100075))&15)<<4);
}
/* One looping triangular wavetable shared by three SCSP voices. */
static void sound(void){
  REG(0x25a00000)=7; REG(0x25a00002)=0xfffc;
  REG(0x25a00004)=0; REG(0x25a00006)=8; REG(0x25a00008)=0x60fe;
  BYTE(0x20100063)=1; BYTE(0x2010001f)=6;
  REG(0x25b00400)=0x20f;
  for(int i=0;i<64;i++) MEM(0x25a01000)[i]=((i<32?i:63-i)-16)*320;
  for(int i=0;i<3;i++){
    volatile u16 *s=MEM(0x25b00000)+i*16;
    s[1]=0x1000; s[2]=0; s[3]=64; s[4]=31; s[5]=31;
    s[6]=i==2?0x200:i==1?0x210:0x209; s[9]=0; s[11]=0xe000;
  }
}
static void note(int id,int pitch){
  volatile u16 *s=MEM(0x25b00000)+id*16;
  s[0]=0x1020;
  if(pitch){s[8]=pitch;s[0]=0x1820;}
}
/* Pitch indices are scale degrees over two octaves. Slot 2 is for effects. */
static const u16 notes[]={
  0x7000,0x7080,0x70c2,0x7156,0x7200,0x7259,0x7320,
  0x7800,0x7880,0x78c2,0x7956,0x7a00,0x7a59,0x7b20,
  0x0001,0x0080,0x00c2,0x0156,0x0200,0x0259,0x0320
};
static int effect;
static void chime(int pitch,int length){note(2,pitch);effect=length;}
static void music(void){
  static const u8 bass[]={0,0,5,5,2,2,4,3};
  static int beat,phase;
  if(!phase){
    if(!(beat&3))note(1,notes[bass[beat>>2]]);
    int n=melody[beat&15];
    note(0,n?notes[n+(beat>=16?2:0)]:0);
    beat=(beat+1)&31;
  }
  if(++phase==TEMPO-2)note(0,0);
  if(phase==TEMPO)phase=0;
  if(effect && !--effect)note(2,0);
}
static void draw(void){
  cmd=MEM(0x25c00000);
  cmd[0]=9;cmd[10]=319;cmd[11]=223;cmd+=16;
  cmd[0]=10;cmd[6]=0;cmd[7]=0;cmd+=16;
  render();
  if(mode!=PLAY){
    panel(160,7,78,22,ACCENT);
    center(13,mode==WIN?"YOU WIN":mode==LOSS?"GAME OVER":NAME);
    panel(160,168,126,48,ACCENT);
    center(173,GOAL);
    center(187,CONTROLS);
    center(201,mode==TITLE?"PRESS START":"START TO RETRY");
    gem(65,206,4+(tick>>4&1),0);
    gem(255,206,4+(tick>>4&1),0);
  }
  cmd[0]=0x8000;
}
void main(void){
  V2(0x110)=0; V2(0x20)=0;
  V2(0x28)=0x32; V2(0xf8)=1;
  V2(0xe0)=0x20; V2(0xf0)=6;
  V2(0xac)=0; V2(0xae)=0;
  backdrop();V2(0x20)=1;
  letters();sound();
  REG(0x25d00006)=0; REG(0x25d00008)=0; REG(0x25d0000a)=0x50df;
  reset();draw();REG(0x25d00004)=2;
  for(;;){
    while(V2(4)&8){}
    while(!(V2(4)&8)){}
    tick=(tick+1)&32767;
    music();
    int next=buttons();
    edge=next&~pad;pad=next;
    if(mode!=PLAY){
      if(edge&(START|ACTION)){
        mode=PLAY;elapsed=score=shields=x=lane=0;seed=123;
        reset();chime(notes[14],9);
      }
    }else{
      elapsed=(elapsed+1)&0x7fffff;
      update();
      if(mode!=PLAY)chime(mode==WIN?notes[18]:0x69a0,36);
    }
    draw();
    volatile u16 *status=MEM(0x060ff800);
    status[0]=0xbeef; status[1]=mode; status[2]=tick; status[3]=x;
    status[4]=score; status[5]=shields; status[6]=lane;
  }
}
#endif

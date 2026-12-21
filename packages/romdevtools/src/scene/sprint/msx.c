typedef unsigned char u8;
typedef unsigned int u16;
__sfr __at(0xa8) slots;
__sfr __at(0x99) ctrl;
__sfr __at(0x98) data;
__sfr __at(0x9a) color;
__sfr __at(0xa0) psg;
__sfr __at(0xa1) audio;
__sfr __at(0xa2) joy;
#define BANK (*(volatile u8*)0x7000)

static void reg(u8 n,u8 v){ctrl=v;ctrl=n|128;}
static void port(u16 a){ctrl=(u8)a;ctrl=(a>>8)|64;}
/* n counts 32-byte groups. Use OUTI plus a spacer on the TMS9918. */
static void stream(const u8* p,u16 n){
 __asm
 ld c,#0x98
001$:
 ld b,#32
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop
 outi
 nop

 dec de
 ld a,d
 or e
 jr nz,001$
 __endasm;
}
#define XMIN 12
#define XMAX 244
#define YMIN 86
#define YMAX 180
#define BPP 1
/*PAD*/
volatile __at(0xc020) u8 pulse;
void wait(void){while(!(ctrl&128)){}}
void init(void){
 __asm di __endasm;
 slots=(slots&0xcf)|((slots&12)<<2);
 reg(1,0x82);reg(0,2);reg(2,6);reg(3,255);reg(4,3);
 reg(5,54);reg(6,7);reg(7,1);
#if PLUS
 reg(16,0);for(u8 i=0;i<32;i++)color=palette[i];
#endif
 BANK=61;port(0);stream((const u8*)0x8000,192);
 port(8192);stream((const u8*)0x9800,192);
 BANK=1;
 port(0x1800);stream((const u8*)0x8000,8);
 port(0x1c00);stream((const u8*)0x8000,8);
 port(0x1b00);data=208;
 psg=7;audio=0xb8;psg=15;audio=3;
}
static const u16 lead[]={427,339,285,254,285,339,0,380,427,339,285,226,254,0,285,339,
 380,320,254,213,254,320,380,0,452,380,302,254,285,339,380,0};
static const u16 bass[]={855,678,761,904};
void tone(u8 channel,u16 n,u8 v){
 psg=2*channel;audio=n;psg=2*channel+1;audio=n>>8;
 psg=8+channel;audio=n?v:0;
}
void main(void){
 u8 i,j,k;
 init();reset();pulse=0;
 for(;;){
  psg=14;swim((~joy)&63);BANK=tick+1;
  compose();
  wait();
  port(0x3800+192*flip);stream((const u8*)0x8400+192*step,6);
  BANK=1+azimuth;port(0x1800+1024*flip);stream((const u8*)0x8000,8);
  port(0x1900+1024*flip);stream(screen+256,16);
  wait();
  port(0x1b00);
  for(i=0;i<6;i++){
   k=i%3;
   data=y-22+(i>=3?16:0);data=x-8;data=24*flip+4*i;
   data=k==0?(PLUS?15:1):k==1?(PLUS?14:9):dive?(PLUS?6:7):(PLUS?9:15);
  }
  data=208;reg(2,6+flip);reg(1,0xc2);
  j=pulse>>3;
  tone(0,lead[j],11-((pulse&7)>>1));tone(1,bass[j>>3],8);
  tone(2,age<4?380-60*age:0,8);
  pulse+=2;
 }
}

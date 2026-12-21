typedef unsigned char u8;
typedef unsigned int u16;
__sfr __at 0xbf ctrl;
__sfr __at 0xbe data;
__sfr __at 0xdc joy;
__sfr __at 0x7f sound;
volatile __at (0xffff) u8 page;
#define BPP 2
#define XMIN (GEAR?60:14)
#define XMAX (256-XMIN)
#define YMIN (GEAR?85:88)
#define YMAX (GEAR?161:183)
#define BANK page
/*PAD*/
static const u8 regs[]={6,128,253,255,255,255,255,0,0,0,255};
static void reg(u8 r,u8 v){ctrl=v;ctrl=128|r;}
static void dest(u16 a){ctrl=(u8)a;ctrl=0x40|(a>>8);}
static void wait(void){while(!(ctrl&128)){}}
static void block(const u8 *p) __naked {
 p;
 __asm
 ld c,#0xbe
 .rept 64
 outi
 nop
 nop
 nop
 .endm
 ret
 __endasm;
}
static const u16 lead[]={427,339,285,254,285,339,0,380,427,339,285,226,254,0,285,339,
 380,320,254,213,254,320,380,0,452,380,302,254,285,339,380,0};
static const u16 bass[]={855,678,761,904};
static void tone(u8 channel,u16 n,u8 volume){
 sound=channel|(n&15);sound=n>>4;sound=channel|16|volume;
}
volatile __at (0xc01a) u8 pulse;
#if !GEAR
static const u8 shineX[]={165,181,151,176,158,172};
static const u8 shineY[]={64,111,81,102,91,74};
#endif
void main(void){
 u8 i,j;
 __asm di __endasm;
 for(i=0;i<11;i++)reg(i,regs[i]);
 ctrl=0;ctrl=192;
 for(i=0;i<sizeof colors;i++)data=colors[i];
 page=GEAR?51:59;dest(0);
 for(i=0;i<189;i++)block((const u8*)0x8000+64*i);
#if !GEAR
 dest(0x3600);
 for(i=0;i<8;i++)block((const u8*)0xb600+64*i);
#endif
 dest(0x3e00);
 for(i=0;i<4;i++)block((const u8*)0xbe00+64*i);
 page=2;
 for(j=0;j<2;j++){
  dest(12288+j*2048);
  for(i=0;i<8;i++)block((const u8*)0x8000+64*i);
 }
 sound=0xff;sound=0xdf;reset();pulse=0;
 for(;;){
  swim((~joy)&63);page=tick+2;
  compose();
  wait();
  page=azimuth+2;
  dest(flip?14336:12288);
  for(i=0;i<8;i++)block((const u8*)0x8000+i*64);
  for(i=8;i<24;i++)block(screen+i*64);
  wait();
  dest(12096);
  for(i=0;i<3;i++)block(craft+step*192+i*64);
  dest(0x3f00);
  for(i=0;i<6;i++)data=y-22+(i>>1)*8;
#if !GEAR
  if(!dive){data=140;data=140;}
  if(!air && age<8){
    static const u8 arc[]={8,14,18,20,20,17,12,6};
    data=y-arc[age];data=y-arc[age]+3;
  }
  data=shineY[tick>>3];
#endif

  data=208;
  dest(0x3f80);
  for(i=0;i<6;i++){data=x-8+(i&1)*8;data=122+i;}
#if !GEAR
  if(!dive){
    j=176+((tick>>2)%6)*2;
    data=x-8;data=j;data=x;data=j+1;
  }
  if(!air && age<8){
    j=188+(age>>1);
    data=(x<18?18:x)-10-age;data=j;data=(x>236?236:x)+3+age;data=j;
  }
  data=shineX[tick>>3];data=240+(tick&3);
#endif

  reg(2,flip?255:253);reg(1,192);
  j=pulse>>3;
  if(!(pulse&7)){tone(128,lead[j],lead[j]?5:15);tone(160,bass[j>>3],6);}
  if((pulse&7)==4)sound=0x9b;
  if(age<3)tone(192,370-age*60,7+age*2);else sound=0xdf;
  pulse+=2;
 }
}

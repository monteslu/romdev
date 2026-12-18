/* Ridge for TMS9918 MSX and V9938 MSX2. The fixed ASCII16 page is
 * code; banks 1..60 hold views, and bank 61 supplies the shared patterns. */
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
#define X ((const u8*)0x9000)
#define Y ((const u8*)0x9400)
#define OCC ((const u8*)0x9800)
#define H ((const u8*)0xa400)
#define ACT ((const u8*)0xa800)
volatile __at(0xc000) u8 yaw;
volatile __at(0xc001) u8 score;
volatile __at(0xc002) u16 cell;
volatile __at(0xc004) u8 pad;
volatile __at(0xc005) u8 tick;
volatile __at(0xc006) u8 leap;
volatile __at(0xc007) u8 wet;
volatile __at(0xc008) u8 walk;
volatile __at(0xc009) u8 face;
volatile __at(0xc00a) u8 page;
volatile __at(0xc00b) u8 cx;
volatile __at(0xc00c) u8 cy;
volatile __at(0xc00d) u8 pulse;
volatile __at(0xc00e) u8 sound;
volatile __at(0xc00f) u8 sn;
__at(0xc100) u8 list[128];
__at(0xc200) u8 frame[192];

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
const u8 palette[]={
0,0,0x11,0,0x12,3,0x23,5,0x03,1,0x15,3,0x17,5,0x37,7,
0x72,5,0x71,2,0x44,6,0x64,7,0x11,2,0x25,5,0x76,7,0x77,7};
const u8 jewel[]={0,0,0,1,3,7,15,31,15,7,3,1,0,0,0,0,0,0,0,128,192,224,240,248,240,224,192,128,0,0,0,0};
#ifdef FOX_HOLLOW
const u8 bat[]={0,0,0,128,192,225,255,127,62,23,3,1,0,0,0,0,0,0,0,1,3,135,255,254,124,232,192,128,0,0,0,0};
const u8 gate[]={7,12,24,48,48,48,49,49,49,49,48,48,48,24,12,7,224,48,24,12,12,12,140,140,140,140,12,12,12,24,48,224};
#endif
void init(void){
 u8 i,j;
 __asm di __endasm;
 slots=(slots&0xcf)|((slots&12)<<2);
 reg(1,0x82);reg(0,2);reg(2,6);reg(3,255);reg(4,3);
 reg(5,54);reg(6,7);reg(7,1);
#if PLUS
 reg(16,0);for(i=0;i<32;i++)color=palette[i];
#endif
 BANK=61;
 for(j=0;j<=PLUS;j++){
#if PLUS
 reg(14,j);
#endif
 for(i=0;i<3;i++){
 port(i*2048);stream((const u8*)0x8000,64);
 port(i*2048+8192);stream((const u8*)0x8800,64);
 }
 }
#if PLUS
 reg(14,0);
#endif
 port(0x1b00);data=208;
 port(0x3800+384);stream(jewel,1);
#ifdef FOX_HOLLOW
 stream(bat,1);stream(gate,1);
#endif
 psg=7;audio=0xb8;psg=15;audio=3;
}
void wait(void){
 while(!(ctrl&128)){}
}
void sprite(u8 x,u8 y,u8 p,u8 ink){
 list[sn++]=y-1;list[sn++]=x;list[sn++]=p;list[sn++]=ink;
}
const u8 arc[8]={0,6,11,15,16,14,10,5};
const u8 bands[]={1,1,1,1,1,1,2,2,2,2,2,2,4,4,4,4,4,4,8,8,8,8,8,8,16,16,16,16,16,16,32,32,32,32,32,32,64,64,64,64,64,64,128,128,128,128,128,128};
void actors(void){
 u8 i,j,k,a,l,v;
 a=arc[leap];
 k=face+(leap?16:walk?8:0);
 __builtin_memcpy(frame,ACT+192*k,192);
 for(i=0;i<2;i++){
 v=OCC[cell+2048*i]|OCC[cell+1024];
 if(v){
 for(j=0;j<32;j++){
 if(v&bands[31-j+a]){
 l=(j&15)+(j>=16?96:0)+16*i;
 frame[l]=frame[l+32]=frame[l+64]=0;
 }
 }
 }
 }
 if(wet&&!leap)for(i=108;i<192;i+=16){
 frame[i]=frame[i+1]=frame[i+2]=frame[i+3]=0;
 }
 port(0x3800+192*page);stream(frame,6);
}
void jewels(void){
 u8 i,x,y,a;u16 g;
 sn=0;x=(X[cell]-cx*4)*2;y=(Y[cell]-cy*4)*2;
 a=arc[leap];
 for(i=0;i<6;i++)sprite(x-8,y-a-32+(i>=3?16:0),i*4+24*page,(i%3==0)?1:(i%3==1?9:15));
 for(i=0;i<7;i++){
#ifdef FOX_HOLLOW
 if(hidden(i))continue;
 g=perch[i];
#else
 if(score&(1<<i))continue;
 g=gems[i];
#endif
 if(OCC[g+1024]&3)continue;
 x=X[g]-cx*4;y=Y[g]-cy*4;
#ifdef FOX_HOLLOW
 if(x>3&&x<125&&y>6&&y<96){
   sprite(x*2-8,y*2-14+(tick&1),i<3?48:i<6?52:56,i<3?10:i<6?8:15);
   if(i==6&&area==2)sprite(x*2-8,y*2-24,52,8);
 }
#else
 if(x>3&&x<125&&y>6&&y<96)sprite(x*2-8,y*2-14+(tick&1),48,PLUS?8:10);
#endif
 }
#ifdef FOX_HOLLOW
 if(ended())for(i=0;i<3;i++)sprite(96+i*24,28,hearts?56:52,hearts?15:8);
#endif
 list[sn]=208;
}
void landscape(void){
 u8 i;const u8* map;
 cx=(X[cell]>>2);cx=cx<16?0:cx>48?32:cx-16;
 cy=(Y[cell]>>2);cy=cy<14?0:cy>34?20:cy-14;
 map=(const u8*)0x8000+64*cy+cx;
 port(page?0x1c00:0x1800);
 for(i=0;i<24;i++){stream(map,1);map+=64;}
 port(page?0x1c00:0x1800);
#ifdef FOX_HOLLOW
 for(i=0;i<area+1;i++)data=255;
 data=254;
 for(i=0;i<hearts;i++)data=shield&&tick&1?254:255;
 port((page?0x1c00:0x1800)+23);
#endif
 for(i=0;i<7;i++)data=254+((score>>i)&1);
}
void reset(void){
#ifdef FOX_HOLLOW
 beginHollow();
#endif
 cell=498;yaw=score=tick=walk=page=face=pulse=wet=sound=leap=0;
 BANK=1;
}
void update(void){
 u8 dir;u16 next;
#ifndef FOX_HOLLOW
 u8 i;
#endif
 psg=14;pad=(~joy)&63;
 tick++;
 if(leap)leap--;
 if((pad&48)==48){reset();return;}
#ifdef FOX_HOLLOW
 if(ended())return;
#endif
 if(pad&32){yaw=(yaw+(pad&4?59:1))%60;BANK=yaw+1;walk=0;return;}
 if((pad&16)&&!leap){leap=7;sound=2;}
 if(walk){walk=0;return;}
 if(!(pad&15))return;
 dir=pad&1?0:pad&2?1:pad&4?2:3;
 face=dir==0?4:dir==1?0:dir==2?6:2;
 next=cell+delta[yaw*4+dir];
 if(H[next]==255 || (u8)(H[next]-H[cell]+9)>18)return;
 cell=next;walk=1;wet=!H[cell];
#ifndef FOX_HOLLOW
 for(i=0;i<7;i++)if(gems[i]==cell&&!(score&(1<<i))){score|=1<<i;sound=5;}
#endif
}
// PSG melody, bass and counterpoint. Update between VRAM uploads.
// Volume tapers over each sixteenth and pickups take over channel C.
const u16 lead[]={
 285,0,254,226,190,0,226,254,285,338,380,0,338,285,254,0,
 226,0,190,169,190,226,254,0,285,0,338,285,380,0,0,0,
 338,285,254,226,0,254,226,190,169,190,226,0,254,285,338,0,
 285,0,254,226,213,226,254,0,285,338,380,338,285,0,0,0
};
const u16 bass[]={570,676,760,507,570,676,760,570,676,570,507,760,570,507,760,570};
const u16 harp[]={285,226,190,226,338,285,226,285,380,285,226,285,254,213,169,213};
const u16 chime[]={0,190,213,169,190,226};
void tone(u8 channel,u16 period,u8 volume){
 if(period){psg=2*channel;audio=period;psg=2*channel+1;audio=period>>8;}
 psg=8+channel;audio=period?volume+2:0;
}
void music(void){
 u8 note=(pulse>>1)&63;
 tone(0,lead[note],(pulse&1)?6:9);
 tone(1,bass[note>>2],9-((pulse&7)>>1));
 if(sound){tone(2,chime[sound],9);sound--;}
 else tone(2,harp[note&15],(pulse&1)?4:6);
 pulse++;
}
/* Four vblanks per turn. The MSX2 streams 64 view-specific gradients
 * into each of three SCREEN 2 thirds on a hidden 16 KiB page. The
 * TMS9918 uses 254 shared gradients and two 768-byte name tables. */
void main(void){
 u8 i;
 init();reset();wait();
 for(;;){
 update();
#ifdef FOX_HOLLOW
 if(hollow(cell,leap))sound=5;score=loot;
#endif
 page^=1;
 actors();
 for(i=0;i<3;i++){
 wait();
#if PLUS
 reg(14,page);
 port(1520+i*2048);stream((const u8*)0x8b00,16);
 port(1520+8192+i*2048);stream((const u8*)0x8d00,16);
 reg(14,0);
#endif
 if(!i)landscape();
 if(i==2)music();
 if(i==1)jewels();
 }
 wait();
 port(0x1b00);stream(list,2);
 reg(2,6+page);
#if PLUS
 reg(4,page?11:3);reg(10,page);
#ifdef FOX_HOLLOW
 // The V9938 has programmable RGB inks. The TMS9918 keeps its fixed palette.
 reg(16,2);
 for(i=4;i<16;i+=2){
   u8 rb=palette[i],g=palette[i+1];
   color=area==1?(g<<4)|(rb&7):area==2?(rb&112)|g:rb;
   color=area==1?rb>>4:area==2?rb&7:g;
 }
#endif
#endif
 reg(1,0xc2);
 }
}

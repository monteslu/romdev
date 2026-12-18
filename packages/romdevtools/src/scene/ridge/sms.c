// Ridge, Sega Mode 4. Fixed pages hold the game, sprite art and heightfield.
// $8000-$bfff contains one landscape or two projection tables selected through the Sega mapper.
typedef unsigned char u8;
typedef unsigned int u16;
__sfr __at 0xbf ctrl;
__sfr __at 0xbe data;
__sfr __at 0xdc joy;
__sfr __at 0x7f sound;
volatile __at (0xffff) u8 page;
volatile __at (0xc100) u8 angle;
volatile __at (0xc101) u8 gems;
volatile __at (0xc102) u16 pos;
volatile __at (0xc104) u8 jump;
volatile __at (0xc105) u8 frame;
volatile __at (0xc106) u8 wet;
volatile __at (0xc107) u8 cover;

static const u8 regs[]={38,128,253,255,255,255,255,0,0,0,255};
#ifndef GEAR
static const u8 colors[]={
 0x24,0x34,0x38,0x39,0x29,0x2d,0x00,0x14,0x04,0x18,0x08,0x19,0x1d,0x1e,0x2f,0x3f,
 0x00,0x00,0x07,0x3f,0x0f,0x3d,0x15,0x03,0x1b,0x1f,0,0,0,0,0,0};
#endif
static const signed char compass[]={32,33,1,-31,-32,-33,-1,31};
static const u8 pose[]={8,0,12,4};
static const u8 arc[]={0,3,5,7,9,11,12,13,14,15,16,16,16,16,16,15,14,13,12,11,9,7,5,3,0};
static const u16 lead[]={427,339,285,254,285,339,0,380,427,339,285,226,254,0,285,339,
 380,320,254,213,254,320,380,0,452,380,302,254,285,339,380,0};
static const u16 clear[]={427,339,285,213,169,142,169,213};
static const u16 bass[]={855,678,761,904};
static u8 old,delay,heading,stride,phase,next,ring,actor,last;
static u8 sy[32],sx[64],count;
static const u8 *scene;
static void reg(u8 r,u8 v){ctrl=v;ctrl=128|r;}
static void dest(u16 a){ctrl=(u8)a;ctrl=0x40|(a>>8);}
static void wait(void){while(!(ctrl&128)){}}
// SDCC passes the source pointer in HL. Each unrolled upload costs 4096 cycles.
static void block(const u8 *p) __naked {
 p;
 __asm
 ld c,#0xbe
 .rept 256
 outi
 .endm
 ret
 __endasm;
}
// 8 fox/shadow sprites, 7 crystals, 7 HUD markers and a terminator.
static void push(void){
 __asm
 ld hl,#_sy
#ifdef FOX_HOLLOW
 ld bc,#0x1bbe
#else
 ld bc,#0x18be
#endif
 ld a,#0
 out (#0xbf),a
 ld a,#0x7f
 out (#0xbf),a
 otir
 ld hl,#_sx
#ifdef FOX_HOLLOW
 ld b,#54
#else
 ld b,#48
#endif
 ld a,#128
 out (#0xbf),a
 ld a,#0x7f
 out (#0xbf),a
 otir
 __endasm;
}
static void sprite(u8 xx,u8 yy,u8 t){
 sy[count]=yy-1;
 sx[count*2]=xx;
 sx[count*2+1]=t;
 count++;
}
// A 96x64 map lives in ROM. The two 32x28 name tables each hold a
// wrapping viewport. The first 8 screen pixels mask the VDP's fetch seam.
static u16 x,y,goalX,goalY;
volatile __at (0xc108) u16 cameraX;
volatile __at (0xc10a) u16 cameraY;
static u8 leftTile,topTile,col0,row0;
static u8 leftMask,rightMask;
static u8 colPending,rowPending,split;
static u16 colDest,rowDest;
static const u8 *edge,*line;
static u8 lines;

static void rows(void){
 __asm
 ld hl,(_line)
 ld de,#128
 ld c,#0xbe
 ld a,(_lines)
00801$:
 .rept 64
 outi
 .endm
 add hl,de
 dec a
 jp nz,00801$
 __endasm;
}

// The inactive page can be written while the VDP is drawing. OUTI is
// 16 T-states. Three NOPs leave 28 T-states between data port writes.
// Each group of 64 bytes is one row. Skip 128 bytes to advance in
// the 96-tile landscape, or zero for contiguous pattern data.
static u16 skip;
static void stream(void){
 __asm
 ld hl,(_line)
 ld de,(_skip)
 ld c,#0xbe
 ld a,(_lines)
00805$:
 .rept 64
 outi
 nop
 nop
 nop
 .endm
 add hl,de
 dec a
 jp nz,00805$
 __endasm;
}

// Write 25 two-byte tile IDs with a 64-byte VDP stride, wrapping
// after row 27. DE carries the VDP write address, HL the ROM pointer.
static void column(void){
 __asm
 ld hl,(_edge)
 ld de,(_colDest)
 ld c,#0xbe
 ld a,#25
00802$:
 push af
 ld a,e
 out (#0xbf),a
 ld a,d
 out (#0xbf),a
 outi
 outi
 push de
 ld de,#190
 add hl,de
 pop de
 ld a,e
 add a,#64
 ld e,a
 jr nc,00803$
 inc d
 ld a,d
 and #7
 cp #7
 jr nz,00803$
 ld a,d
 sub #7
 ld d,a
00803$:
 pop af
 dec a
 jr nz,00802$
 __endasm;
}
static u8 wrap(u8 r){return r>=28?r-28:r;}
static const u8 *mapAt(u8 col,u8 row){
 return (const u8 *)(0x8600+192*(u16)row+2*col);
}
static void focus(void){
 cameraX=x<132?0:x>643?511:x-132;
 cameraY=y<108?0:y>427?319:y-108;
}
static void prepareEdges(void){
 u8 tx=1+(cameraX>>3),ty=cameraY>>3,dx=tx>leftTile?31:0,dy=ty>topTile?24:0;
 u16 base=angle&1?0x3800:0x3000;
 colPending=tx!=leftTile;
 rowPending=ty!=topTile;
 col0=(col0+tx-leftTile)&31;
 row0=wrap(row0+ty-topTile+28);
 if(row0>=28)row0-=28;
 leftTile=tx;topTile=ty;
 if(colPending){
  edge=mapAt(tx+dx,ty);
  colDest=0x4000+base+row0*64+2*((col0+dx)&31);
 }
 if(rowPending){
  line=mapAt(tx,ty+dy);
  rowDest=base+64*wrap(row0+dy);
  split=2*col0;
 }
}
static void patch(void){
 if(colPending)column();
 if(rowPending){
  dest(rowDest+split);
  __asm
  ld hl,(_line)
  ld a,(_split)
  ld c,#0xbe
  ld b,a
  ld a,#64
  sub b
  ld b,a
  otir
  ld a,(_split)
  or a
  jr z,00804$
  ld b,a
  ld a,(_rowDest)
  out (#0xbf),a
  ld a,(_rowDest+1)
  or #0x40
  out (#0xbf),a
  otir
00804$:
  __endasm;
 }
}
#ifdef GEAR
// The Game Gear VDP has write-only scroll registers. Keep a shadow
// for checking the LCD viewport against the banked map in romdev.
volatile __at (0xc10c) u8 scrollX;
volatile __at (0xc10d) u8 scrollY;
#endif
static void scroll(void){
#ifdef GEAR
 scrollX=8-(col0*8+(cameraX&7));
 scrollY=row0*8+(cameraY&7);
 reg(8,scrollX);
 reg(9,scrollY);
#else
 reg(8,8-(col0*8+(cameraX&7)));
 reg(9,row0*8+(cameraY&7));
#endif
}
static void locate(u8 a){
 page=130+(a>>1);
 scene=(const u8 *)((a&1)?0xa000:0x8000);
 goalX=((const u16 *)scene)[pos];
 goalY=((const u16 *)(scene+2048))[pos];
 cover=scene[4096+pos];
 leftMask=scene[5120+pos];rightMask=scene[6144+pos];
}
static void newView(u8 a){
 locate(a);
 x=goalX;y=goalY;
 focus();
 leftTile=1+(cameraX>>3);topTile=cameraY>>3;
 col0=row0=0;
 page=2+a;
}

#ifdef FOX_HOLLOW
static const u8 tokens[]={
 0x81,0,0,0,0xc3,0x81,0x81,0,0xff,0xc3,0xc3,0,0xff,0x24,0x18,0,0x7e,0x5a,0x18,0,0x3c,0x18,0x18,0,0x18,0,0,0,0,0,0,0,
 0x3c,0x3c,0x3c,0x3c,0x42,0x42,0x42,0x42,0x81,0x81,0x81,0x81,0x99,0x99,0x99,0x81,0x99,0x99,0x99,0x81,0x81,0x81,0x81,0x81,0x42,0x42,0x42,0x42,0x3c,0x3c,0x3c,0x3c};
static void season(void){
 u8 i;
 ctrl=0;ctrl=192;
 for(i=0;i<sizeof colors/2;i++){
   u8 c=colors[i];
#ifdef GEAR
   if(area==1&&!(i&1))c=(c>>4)|(c<<4);
   if(area==2)c=i&1?(colors[i-1]>>4):((colors[i+1]<<4)|(c&15));
#else
   if(area==1)c=(c&48)|((c&3)<<2)|((c>>2)&3);
   if(area==2)c=(c&3)|((c&12)<<2)|((c&48)>>2);
#endif
   data=c;
 }
}
#endif
static void populate(void){
 u8 i,mask,h,px,py,fx,fy;
 u16 j;
 int cx,cy;
 locate(angle);
 count=0;
 if(!delay||phase){
  x=goalX;y=goalY;
 }else{
  x+=(int)(goalX-x)/(int)delay;
  y+=(int)(goalY-y)/(int)delay;
 }
 focus();
 fx=x-cameraX;fy=y-cameraY;
 wet=!height[pos]&&!jump;
 h=arc[jump];
 actor=pose[((heading-angle+16)&127)>>5]+(wet?16:0);
 if(jump)actor+=2;
 else if(delay>=2&&delay<=6)actor+=stride?1:3;
 py=fy-h+(wet?4:0);
 if(delay>=2&&delay<=6&&!jump)py--;
 for(i=0;i<6;i++){
 mask=((i&1)?rightMask:leftMask)>>(h/4);
 if(!(mask&(i<2?16:i<4?4:1)))sprite(fx-8+(i&1)*8,py-24+(i>>1)*8,96+i);
 }
 if(!(cover&1)){
 sprite(fx-8,fy-4,102);sprite(fx,fy-4,103);
 }
 for(i=0;i<7;i++){
#ifdef FOX_HOLLOW
 j=perch[i];
#else
 j=spots[i+1];
#endif
 cx=((const u16 *)scene)[j]-cameraX;
 cy=((const u16 *)(scene+2048))[j]-cameraY;
 px=cx;py=cy;
#ifdef FOX_HOLLOW
 if(!hidden(i)&&cx>=8&&cx<260&&cy>=6&&cy<205&&!(scene[4096+j]&4)){
   sprite(px-4,py-(i>=3?19:10)-(((frame+i*7)>>3)&1),i<3?104:i<6?106:area==2?106:107);
   if(i==6&&area==2)sprite(px-4,py-12,107);
 }
#else
 if(!(gems&(1<<i))&&cx>=8&&cx<260&&cy>=6&&cy<205&&!(scene[4096+j]&4))sprite(px-4,py-12-(((frame+i*7)>>4)&1),104);
#endif
#ifdef GEAR
 sprite(52+i*10,28,(gems&(1<<i))?104:105);
#else
 sprite(12+i*10,6,(gems&(1<<i))?104:105);
#endif
 }
#ifdef FOX_HOLLOW
 for(i=0;i<hearts;i++)sprite(180+i*10,30,shield&&(frame&4)?105:104);
 if(ended())for(i=0;i<4;i++)sprite(104+i*10,52+(frame>>4&1),hearts?107:106);
#endif
 sy[count]=208;
 page=2+angle;
}
static void tone(u8 channel,u16 n,u8 volume){
 sound=channel|(n&15);sound=n>>4;sound=channel|16|volume;
}
static void music(void){
 u8 t=(frame>>3)&31;
 if(!(frame&7)){
 tone(128,lead[t],lead[t]?1:15);
 tone(160,bass[t>>3],(t&1)?5:2);
 }else if((frame&7)==5)sound=0x97;
 if(gems==127&&ring){
 ring--;tone(192,clear[(47-ring)/6],1+(47-ring)%6);
 }else if(ring){
 ring--;tone(192,ring>5?285:213,1+(9-ring));
 }else if(jump)tone(192,410-arc[jump]*11,4);
 else sound=0xdf;
}
static void walk(u8 keys){
 u8 d=keys&1?4:keys&2?0:keys&4?6:2;
 u16 j;
 if(!(keys&15))return;
 heading=(angle+d*16)&127;
 j=pos+compass[((heading+8)>>4)&7];
 if(j>=1024||height[j]==255)return;
 if(!jump&&(height[j]>height[pos]+9||height[pos]>height[j]+9))return;
 pos=j;delay=8;stride^=1;
#ifndef FOX_HOLLOW
 for(d=0;d<7;d++)if(j==spots[d+1]&&!(gems&(1<<d))){
 gems|=1<<d;ring=gems==127?48:10;
 }
#endif
}
void main(void){
 u8 i,key;

 __asm
 di
 __endasm;
 for(i=0;i<11;i++)reg(i,regs[i]);
 ctrl=0;ctrl=192;
 for(i=0;i<sizeof colors;i++)data=colors[i];
 page=194;dest(0);
 for(i=0;i<32;i++)block((const u8 *)(0x8000+((u16)i<<8)));
 dest(104*32+8192);
 for(i=0;i<64;i++)data=poses[8192+i];
#ifdef FOX_HOLLOW
 for(i=0;i<64;i++)data=tokens[i];
#endif
 sound=0xff;
reset:
 reg(1,128);
#ifdef FOX_HOLLOW
 beginHollow();season();
#endif
 pos=spots[0];angle=gems=frame=jump=0;
 delay=heading=stride=phase=next=ring=0;old=48;last=255;
 newView(0);
 dest(8192);
 for(i=0;i<6;i++)block((const u8 *)0x8000+((u16)i<<8));
 dest(12288);
 line=mapAt(leftTile,topTile);lines=25;rows();scroll();
 reg(2,253);
 wait();
 for(;;){
 key=(~joy)&63;
 if((key&48)==48){if((old&48)!=48)goto reset;}
#ifdef FOX_HOLLOW
 if(ended())key=0;
#endif
 if(jump)jump--;
 if((key&16)&&!(old&16)&&!(key&32)&&!jump)jump=24;
 if(delay)delay--;
 if(!phase){
 if((key&48)==32){
 next=(angle+((key&4)?127:1))&127;
 newView(next);phase=1;delay=0;
 }else if(!delay)walk(key);
 }
 old=key;
 if(phase==1){
  // Stage 40 tiles during active display. The following blank
  // holds the last eight and the first six hidden map rows.
  dest(8192+1536*(next&1));
  line=(const u8 *)0x8000;lines=20;skip=0;
  stream();
  line=mapAt(leftTile,topTile);lines=6;
  music();
  wait();
  dest(9472+1536*(next&1));block((const u8 *)0x8500);
  dest(12288+2048*(next&1));rows();
  phase=2;
  frame++;
  continue;
 }
 if(phase){
  // Finish the other 19 rows before flipping the map and sprites together.
  dest(12672+2048*(next&1));
  line=mapAt(leftTile,topTile+6);lines=19;skip=128;
  stream();
  angle=next;
 }
#ifdef FOX_HOLLOW
 i=hollow(pos,jump);
 if(i)ring=loot==127?48:10;
 gems=loot;
#endif
 populate();
 if(!phase)prepareEdges();
 music();
 wait();
#ifdef FOX_HOLLOW
 if(i==3)season();
#endif
 if(!phase)patch();
 if(phase)reg(2,(angle&1)?255:253);
 if(last!=actor){dest(11264);block(poses+((u16)actor<<8));last=actor;}
 push();scroll();reg(1,192);
 phase=0;
 frame++;
 }
}

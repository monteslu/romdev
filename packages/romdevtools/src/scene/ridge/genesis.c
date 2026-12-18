#include <genesis.h>
extern const u8 world[], actors[];
#define heights (actors+184320UL)
typedef struct {s16 x,y;u8 size,mask[3];} Spot;
static const u16 gems[]={569,372,267,486,683,788,730};
static const u16 palette[]={
 // Grass and foliage
 0x420,0x422,0x442,0x440,0x460,0x462,0x482,0x4a4,0x4a6,0x4c6,0x6c8,0x6ca,0x6ea,0x8ec,0x8ee,0xcee,
 // Fox and amber
 0,0x202,0x04e,0xeee,0x08e,0x02a,0x026,0x0ae,0x8ee,0xe84,0xeec,0x06e,0x02c,0xacE,0x204,0,
 // Water
 0x620,0x820,0x840,0xa40,0xa60,0xa62,0xc62,0xc82,0xc84,0xe84,0xea4,0xea6,0xec8,0xeca,0xeec,0xeee,
 // Banks
 0x420,0x422,0x440,0x462,0x4a4,0x4c6,0x6ca,0x6ea,0x8ec,0xcee,0x662,0xa82,0xa60,0xc62,0xc84,0xea4};
static const u32 items[]={
 0x00111100,0x01777710,0x17377371,0x17776671,0x01666661,0x00166610,0x00016100,0x00001000,
 0x00000000,0x00000000,0x00000000,0x00111100,0x01aaaa10,0x00111100,0x00000000,0x00000000,
 0x00000000,0x00000000,0x00000000,0x08000000,0x00888008,0x00000880,0x08880000,0x00000000};
#ifdef FOX_HOLLOW
static const u32 wings[]={
 0x10000001,0x12000021,0x12211221,0x01533510,0x00122100,0x00011000,0,0,
 0x00333300,0x03800830,0x38000083,0x38033083,0x38033083,0x38000083,0x03800830,0x00333300};
static void season(void){
 for(int i=0;i<16;i++){
   u16 c=palette[i];
   PAL_setColor(i,area==1?(c&0xf00)|((c&15)<<4)|((c>>4)&15):area==2?(c&15)|((c&240)<<4)|((c>>4)&240):c);
 }
}
#endif
static u16 sat[80*4],num;
static void sprite(s16 x,s16 y,u16 tile){
 if(x<=-8||x>=320||y<=-8||y>=224)return;
 u16 *p=sat+(num<<2);
 *p++=y+128;*p++=++num;*p++=0xa000+1152+tile;*p=x+128;
}
// River Walk for YM2612. Two parallel modulator/carrier pairs per voice.
static void fmInit(void){
 Z80_requestBus(TRUE);
 YM2612_reset();
 YM2612_writeReg(0,0x2b,0);
 for(u16 v=0;v<6;v++){
  u16 part=v/3,ch=v%3;
  YM2612_writeReg(part,0xb0+ch,4);
  YM2612_writeReg(part,0xb4+ch,v==2?0x80:v==3?0x40:0xc0);
  for(u16 op=0;op<4;op++){
   u16 reg=ch+4*op,mod=op<2;
   YM2612_writeReg(part,0x30+reg,mod?(v==1?1:2):1);
   YM2612_writeReg(part,0x40+reg,mod?(v==1?32:40):(v==0?18:v==1?19:v==5?20:27));
   YM2612_writeReg(part,0x50+reg,(v==2||v==3)?17:25);
   YM2612_writeReg(part,0x60+reg,mod?18:14);
   YM2612_writeReg(part,0x70+reg,v==4?16:10);
   YM2612_writeReg(part,0x80+reg,0x5a);
  }
 }
 Z80_releaseBus();
}
static void note(u16 v,u16 midi){
 static const u16 f[]={644,682,723,766,811,859,910,964,1022,1083,1147,1215};
 u16 part=v/3,ch=v%3,key=4*part+ch;
 u16 freq=((midi/12-1)<<11)|f[midi%12];
 YM2612_writeReg(0,0x28,key);
 YM2612_writeReg(part,0xa4+ch,freq>>8);
 YM2612_writeReg(part,0xa0+ch,freq);
 YM2612_writeReg(0,0x28,0xf0|key);
}
static void music(u16 tick,u16 fx,u16 hop){
 static const u8 melody[]={
  66,0,69,71,0,69,66,64,62,0,0,59,62,0,66,0,
  67,0,66,62,0,59,62,64,64,0,61,0,0,57,61,64,
  66,0,69,71,0,73,71,69,66,0,64,61,0,0,57,61,
  62,0,67,66,0,62,59,62,64,0,69,0,64,61,62,0};
 static const u8 chords[][3]={{38,57,66},{35,54,62},{31,55,59},{33,52,61},
                               {35,54,62},{30,57,61},{31,55,59},{33,52,61}};
 static const u8 reward[]={62,66,69,66,64,62,57,62};
 u16 i=(tick/15)&63,p=tick%15;
 const u8 *c=chords[i>>3];
 Z80_requestBus(TRUE);
 if(!p){
  if(melody[i])note(0,melody[i]);
  if(!(i%4)){note(1,c[0]);note(2,c[1]);note(3,c[2]);}
  else if(i%4==3)note(1,c[0]+7);
  else if(i%4==2)note(1,c[0]+12);
 }
 if(p==7&&(i&1))note(4,c[1+(i%4==1)]);
 if(fx && !(fx%8))note(5,reward[(8-fx/8)&7]);
 else if(!fx&&hop==32)note(5,55);
 Z80_releaseBus();
}
static const s16 delta[]={32,33,1,-31,-32,-33,-1,31};
static const s16 wave[]={0,1,2,2,2,1,0,-1,-2,-2,-2,-1};
int main(bool hard){
 SYS_disableInts();
 VDP_setScreenWidth320();
 VDP_setPlaneSize(64,64,TRUE);
 VDP_setWindowAddress(0xe000);
 VDP_setSpriteListAddress(0xf800);
 VDP_setHScrollTableAddress(0xfc00);
 VDP_setBGAAddress(0xc000);VDP_setBGBAddress(0xc000);
 PAL_setColors(0,palette,64,CPU);
 DMA_doDma(DMA_VRAM,(void*)items,0x91e0,48,2);
#ifdef FOX_HOLLOW
 DMA_doDma(DMA_VRAM,(void*)wings,0x9240,32,2);beginHollow();
#endif
 JOY_init();
 fmInit();
 u16 key=0,tick=0,view=0,target=0,phase=1,found=0,hop=0,fx=0,face=0,walk=0,parity=0;
 s16 pos=498,from=498;
 while(1){
  JOY_update();
  u16 prev=key;key=JOY_readJoypad(JOY_1);
  if((key&~prev)&BUTTON_START){pos=from=498;walk=found=face=hop=0;}
#ifdef FOX_HOLLOW
  if((key&~prev)&BUTTON_START){beginHollow();season();}
  if(ended())key=key&BUTTON_START;
#endif
  if(!phase && (key&(BUTTON_A|BUTTON_C))){target=(view+((key&BUTTON_C)?1:63))&63;phase=1;}

  u16 rot=((view+4)>>3)&7;
  if(((key&~prev)&BUTTON_B)&&!hop)hop=32;
  if(!walk && (key&15)){
   face=(key&BUTTON_RIGHT)?((key&BUTTON_UP)?3:(key&BUTTON_DOWN)?1:2):
        (key&BUTTON_LEFT)?((key&BUTTON_UP)?5:(key&BUTTON_DOWN)?7:6):(key&BUTTON_UP)?4:0;
   face=(face+rot)&7;
   s16 next=pos+delta[face],diff=heights[next]-heights[pos];
   if(heights[next]!=255 && diff<=(hop?39:14) && diff>=-40){from=pos;pos=next;walk=8;parity^=1;}
  }
  if(walk)--walk;
#ifdef FOX_HOLLOW
  u16 event=hollow(pos,hop);if(event)fx=event==3?64:16;found=loot;
#else
  for(u16 i=0;i<7;i++)if(!walk && pos==gems[i] && !(found&(1<<i))){found|=1<<i;fx=found==127?96:16;}
#endif
  const Spot *spots=(const Spot*)(world+((u32)view<<15)+24064);
  const Spot *p=&spots[pos], *f=&spots[from],*near=walk>4?f:p;
  s16 x=p->x+(((f->x-p->x)*walk)>>3), y=p->y+(((f->y-p->y)*walk)>>3);
  s16 sx=x<160?0:x>352?192:x-160, sy=y<126?0:y>254?128:y-126;
  u16 lift=hop*(32-hop)/9,water=!heights[walk>4?from:pos]&&!lift;
  u16 action=hop?2:walk&&parity?1:0;
  u16 frame=(near->size*3+action)*8+((face-rot)&7);
  num=0;
  s16 bottom=y-sy-lift+water*7-(walk>2&&walk<6);
  for(u16 j=0;j<15;j++){
   u16 col=j%3,row=j/3,rise=((4-row)*8+4+lift)*3/16;
   if((water&&row==4)||(rise<8&&(near->mask[col]&(1<<rise))))continue;
   sprite(x-sx-12+8*col,bottom-40+row*8,j);
  }
  if(!(near->mask[1]&1)){
   if(water){sprite(x-sx-9,y-sy-4+wave[tick/5%12],17);sprite(x-sx+2,y-sy-3,17);}
   else if(lift)sprite(x-sx-4,y-sy-4,16);
  }
  for(u16 i=0;i<7;i++){
#ifdef FOX_HOLLOW
   const Spot *g=&spots[perch[i]];
   if(!hidden(i)&&!(g->mask[1]&2)){
     sprite(g->x-sx-4,g->y-sy-(i<3?11:18)+wave[(tick/4+i)%12],i<3?15:i<6?18:19);
     if(i==6&&area==2)sprite(g->x-sx-4,g->y-sy-25,18);
   }
#else
   const Spot *g=&spots[gems[i]];
   if(!(found&(1<<i))&&!(g->mask[1]&2))sprite(g->x-sx-4,g->y-sy-13+wave[(tick/4+i)%12],15);
#endif
   sprite(12+i*11,9+(found==127?wave[(tick/4+i)%12]:0),(found&(1<<i))?15:16);
  }
#ifdef FOX_HOLLOW
  for(u16 i=0;i<hearts;i++)sprite(270+i*12,9,shield&&(tick&4)?16:15);
  if(ended())for(u16 i=0;i<6;i++)sprite(130+12*i,60+wave[(tick/4+i)%12],hearts?19:18);
#endif
  sat[num*4-3]=0;
  music(tick++,fx,hop);if(fx)fx--;if(hop)hop--;
  VDP_waitVSync();
#ifdef FOX_HOLLOW
  if(event==3)season();
#endif
  DMA_doDma(DMA_VRAM,(void*)(actors+frame*480UL),0x9000,240,2);
  DMA_doDma(DMA_VRAM,sat,0xf800,num*4,2);
  VDP_setHorizontalScroll(BG_A,-sx);VDP_setHorizontalScroll(BG_B,-sx);
  VDP_setVerticalScroll(BG_A,sy);VDP_setVerticalScroll(BG_B,sy);
  // Latch the scroll and finished map together on the following VBlank.
  volatile u16* control=(volatile u16*)0xc00004;
  *control=(view&1)?0x8230:0x8228;
  *control=(view&1)?0x8406:0x8405;
  if(phase){
   const u8 *data=world+((u32)target<<15);
   if(phase==5){
    u16 map=0xa000+(target&1)*8192;
    DMA_doDma(DMA_VRAM,(void*)(data+18432),map,2816,2);
    view=target;
    phase=0;
   }else{
    u16 off=(phase-1)*4608;
    DMA_doDma(DMA_VRAM,(void*)(data+off),off+18432*(target&1),2304,2);
    phase++;
   }
  }
 }
}

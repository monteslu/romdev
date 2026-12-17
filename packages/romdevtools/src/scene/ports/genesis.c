#include <genesis.h>
extern const u8 views[], body[];
static const u16 glazes[][16]={
 {0,0x222,0x422,0x642,0x842,0xa62,0xc82,0xea4,0xec6,0xee8,0xeea,0xeec,0xeee,0xeee,0xeee,0xeee},
 {0,0x002,0x004,0x026,0x028,0x04a,0x06c,0x08e,0x2ae,0x4ce,0x6ce,0x8ee,0xaee,0xcee,0xeee,0xeee},
 {0,0x202,0x404,0x606,0x808,0x82a,0xa2c,0xc4e,0xe6e,0xe8e,0xeae,0xece,0xeee,0xeee,0xeee,0xeee},
 {0,0x202,0x204,0x206,0x208,0x20a,0x22c,0x24e,0x46e,0x68e,0x8ae,0xace,0xcce,0xcee,0xeee,0xeee}};
// Quiet three-voice PSG arpeggio. Staggered attacks avoid retriggering the chord.
static void music(u16 tick, u16 muted) {
 static const u16 seq[]={196,294,370,494,587,740,494,370,147,220,294,440,554,659,440,294,
                        165,247,330,392,494,659,494,392,131,196,262,330,392,587,392,330};
 for(u16 c=0;c<3;c++){
  u16 phase=(tick+45-c*15)%45;
  if(!phase)PSG_setFrequency(c,seq[(tick/15)%32]);
  PSG_setEnvelope(c,muted?15:7+phase/5);
 }
}
static void loadBody(u16 tilt){
 for(u16 i=0;i<6;i++){
   VDP_waitVSync();
   DMA_doDma(DMA_VRAM,(void*)(body+24576UL*tilt+4096UL*i),512+28672*(tilt&1)+4096*i,2048,2);
 }
}
int main(bool hard){
 SYS_disableInts();
 VDP_setScreenWidth256();
 VDP_setPlaneSize(32,32,TRUE);
 VDP_setWindowAddress(0xD800);
 VDP_setBGBAddress(0xE000);
 VDP_setBGAAddress(0xF000);
 VDP_clearPlane(BG_B,TRUE);
 VDP_clearPlane(BG_A,TRUE);
 JOY_init();
 u16 yaw=0, tilt=2, glaze=0, last=0, pause=0;
 s16 spin=1;
 u16 tick=0,mute=0;
 loadBody(tilt);
 PAL_setPalette(PAL0,glazes[0],CPU);
 while(1){
   const u8 *src=views+(tilt*128UL+yaw)*5632UL;
   VDP_waitVSync();
   DMA_doDma(DMA_VRAM,(void*)(src+1536),784*32,2048,2);
   DMA_doDma(DMA_VRAM,(void*)src,VDP_BG_A+128,768,2);
   JOY_update();
   u16 key=JOY_readJoypad(JOY_1),pressed=key&~last;
   last=key;
   if(pressed&BUTTON_A)spin=-spin;
   if(pressed&BUTTON_START)pause^=1;
   if(pressed&BUTTON_B){glaze=(glaze+1)&3; PAL_setPalette(PAL0,glazes[glaze],CPU);}
   if(pressed&BUTTON_C)mute^=1;
   music(tick,mute);
   if(++tick==1440)tick=0;
   if((pressed&BUTTON_UP)&&tilt<4)loadBody(++tilt);
   if((pressed&BUTTON_DOWN)&&tilt>0)loadBody(--tilt);
   if(key&BUTTON_RIGHT)yaw=(yaw+1)&127;
   else if(key&BUTTON_LEFT)yaw=(yaw-1)&127;
   else if(!pause)yaw=(yaw+spin)&127;
 }
}

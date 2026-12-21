// Sprint controls, progress and the gate overlay for the Z80 targets.
volatile __at(0xc010) u8 x;
volatile __at(0xc011) u8 y;
volatile __at(0xc012) u8 face;
volatile __at(0xc013) u8 dive;
volatile __at(0xc014) u8 age;
volatile __at(0xc015) u8 tick;
volatile __at(0xc016) u8 rx;
volatile __at(0xc017) u8 ry;
volatile __at(0xc018) u8 flip;
volatile __at(0xc019) u8 step;
__at(0xc400) u8 screen[1536];
volatile __at(0xc01b) u8 surface;

volatile __at(0xc030) u8 gate;
volatile __at(0xc031) u8 score;
volatile __at(0xc032) u8 done;
volatile __at(0xc033) u8 progress;
volatile __at(0xc035) u8 lap;
volatile __at(0xc036) u8 chain;
volatile __at(0xc039) u8 azimuth;
volatile __at(0xc03a) u8 splash;
volatile __at(0xc034) u8 air;
volatile __at(0xc03b) u8 velocity;
volatile __at(0xc03c) u8 travel;
volatile __at(0xc03d) signed char lean;
static const signed char heave[]={0,1,3,3,2,0,-2,-3,-3,-1,0,1,2,1,-1,-1};
static const u8 arc[]={0,5,10,15,19,23,26,29,32,34,35,37,38,38,38,38,37,36,34,32,29,27,23,20,15,11,6};

void reset(void){
 velocity=travel=lean=0;
 azimuth=splash=lap=chain=air=surface=gate=score=done=progress=0; x=128;y=139;tick=dive=face=flip=step=0;
 rx=16;ry=10;age=0;
}
static const signed char lanes[12]={0,-2,1,2,0,-1,1,2,-1,-2,0,1};
void swim(u8 pad){
 u8 gas=pad&49, prev=progress;
 if(done){
   if(!gas)done=2;else if(done==2)reset();
 }else{
 signed char lane=lap==1?-lanes[gate]:lanes[gate];
 face=0;
 if(pad&4){if(lean>-3)lean--;}
 else if(pad&8){if(lean<3)lean++;}
 else if(lean)lean+=lean<0?1:-1;
 if(lean){int pos=x+lean;x=pos<XMIN?XMIN:pos>XMAX?XMAX:pos;face=lean<0?3:1;}
 y=139+heave[(tick+(x>>4))&15]-arc[air];
 if(!air && progress>41 && x+20>=128+8*lane && x<=148+8*lane)y-=progress-41;
 if(splash)splash--;
 if(air&&!--air)splash=10;
 if(gas){if(velocity<12)velocity++;}
 else if(pad&2)velocity=velocity>3?velocity-3:0;
 else if(velocity && (y<139 || !(tick&1)))velocity--;
 travel+=velocity;
 u8 spacing = gate || lap ? 18 : 12;
 if(travel>=spacing){travel-=spacing;progress++;}
 // Stay straight and brace with Down to drive through the splash.
 if(velocity==12 && gas && ((splash && (pad&14)==2) || (chain>=4 && !(tick&3))))progress++;
 while(prev<progress && prev<48){
   u16 index=gate*48+prev++;
   signed char sign=lap==1?-1:1;
   int push=x-2*sign*(signed char)drift[index];
   x=push<XMIN?XMIN:push>XMAX?XMAX:push;
   azimuth=yawTable[index];
   if(lap==1&&azimuth)azimuth=48-azimuth;
   rx=16+lane+sign*(((signed char)leadIn[index]+4)>>3);
 }
 if(progress>=48){
   u8 target=130+8*lane;
   dive=(x+22<target||x>target+22);
   if(!dive){score++;chain++;}else chain=0;
   if(x+21>=target && x<=target+21)air=26;
   progress=0;gate++;
   if(gate==12 && score>=9 && lap<2){gate=score=0;lap++;}
   if(gate>=12){done=1;surface=1;age=score<9;rx=16;ry=11;}
   else rx=16+(lap==1?-lanes[gate]:lanes[gate]);
 }
 if(!done){age=progress>>1;ry=9+(progress>>3)+(progress>=36)+(progress>=44);}
 }
 step=splash?6+(10-splash)/4:face*3+(dive?2:((tick>>2)&1));
 flip^=1;
 if(++tick==48)tick=0;
}
#ifdef FLIP_STAMPS
static void patch(void){
#else
void compose(void){

 // Rows 8..11 belong to the approaching cliffs. Patch the gate
 // after both copies so it remains in front of the shoreline.
 __builtin_memcpy(screen+384*BPP,(const u8*)(0x8000+384*BPP),384*BPP);
 BANK=azimuth+BPP;
 __builtin_memcpy(screen+256*BPP,(const u8*)(0x8000+256*BPP),128*BPP);
 BANK=age+BPP+(surface?24:0);
#endif
 // Patch a translated list of water tiles. X is biased by 16, Y by 8.
 // Keeping the inner loop in registers fits the largest splash in one
 // active frame even with the 16-bit Mode 4 name table.
 // .db 0x08 is EX AF,AF-prime. SDCC treats the quote as a character literal.
 __asm
 ld hl,#0x9000
 ld b,(hl)
 inc hl
 ld a,b
 or a
 ret z
#ifdef FLIP_STAMPS
 ld a,(_sx)
#else
 ld a,(_rx)
#endif
 sub #16
 ld c,a
#ifdef FLIP_STAMPS
 ld a,(_sy)
#else
 ld a,(_ry)
#endif
 sub #8
 .db 0x08
002$:
 ld a,(hl)
 inc hl
 add a,c
 cp #32
 jr nc,004$
 ld e,a
 .db 0x08
 ld d,a
 .db 0x08
 ld a,(hl)
 inc hl
 add a,d
 sub #8
 cp #16
 jr nc,005$
#if BPP==2
 rrca
 rrca
 ld d,a
 and #0xc0
 sla e
 or e
 ld e,a
 ld a,d
 and #3
 add a,#0xc6
 ld d,a
 ld a,(hl)
 ld (de),a
 inc de
#ifdef FLIP_STAMPS
 inc hl
 ld a,(hl)
 ld (de),a
 jr 006$
#else
 ; Deck tiles 256..377 always use the background palette, even offshore.
 ld a,#1
 ld (de),a
#endif
#else
 rrca
 rrca
 rrca
 ld d,a
 and #0xe0
 or e
 ld e,a
 ld a,d
 and #1
 add a,#0xc5
 ld d,a
 ld a,(hl)
 ld (de),a
#endif
 jr 005$
004$:
 inc hl
005$:
#ifdef FLIP_STAMPS
 inc hl
006$:
#endif
 inc hl
 djnz 002$
 __endasm;
}

#ifdef FLIP_STAMPS
// The large impulse survives independently of three shorter paddle wakes.
// Leave the next ocean copy to the slack time after uploading a hidden page.
static void prepare(void){
 BANK=tick==47?2:tick+3;
 __builtin_memcpy(screen+512,(const u8*)0x8200,1024);
}
static void compose(void){
 u8 slot=3;
 if(age<(surface?32:24)){
   sx=rx; sy=ry; BANK=age+2+(surface?24:0);
   patch();
 }
 do{
   slot--;
   if(life[slot]<16){
     sx=wx[slot];sy=wy[slot];BANK=life[slot]+2;
     life[slot]++;
     patch();
   }
 }while(slot);
}
#endif

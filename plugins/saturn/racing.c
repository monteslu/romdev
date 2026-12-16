/* SUNLINE GP. A hill road made of perspective strips. The next bend
 * is sampled progressively farther ahead as we draw toward the horizon.
 * Stay inside the striped shoulders to finish before the clock expires. */
#define NAME "SUNLINE GP"
#define GOAL "BEAT THE 18 SECOND CLOCK"
#define CONTROLS "LEFT RIGHT STEER   A GAS"
#define ACCENT RGB(31,12,5)
#define TEMPO 7
static const unsigned char melody[]={7,7,11,7,0,12,11,9,8,8,12,8,0,13,11,10};
#include "arcade.h"

static int distance,speed,timeLeft;
static int bend(int z){return 160+6*wave(16+(z>>5));}
static void reset(void){distance=speed=0;x=160;timeLeft=1080;shields=18;lane=160;}
static void update(void){
  x=clamp(x+2*(!!(pad&RIGHT)-!!(pad&LEFT)),19,300);
  if(pad&ACTION){
    if(!(elapsed&3) && speed<4)speed++;
  }else if(speed && !(elapsed&7))speed--;
  if(mag(x-lane)>64 && speed>1){
    speed=1;
    if(!effect)chime(0x6900,6);
  }
  distance+=speed;
  lane=bend(distance);
  if((distance>>8)!=score)chime(notes[10+(score&3)],5);
  score=distance>>8;
  if(--timeLeft<=(shields-1)*60)shields--;
  if(distance>=4096)mode=WIN;
  else if(!timeLeft)mode=LOSS;
}
static void backdrop(void){
  for(int i=0;i<224;i++){
    int c=i<92?RGB(17+(i>>3),6+(i>>3),22-(i>>3)):RGB(8,13,12);
    rect(0,i,320,1,c);
  }
  disc(91,56,29,GOLD);disc(91,56,25,RGB(31,29,19));
  for(int i=0;i<320;i++){
    int h=67+wave(i>>1)+wave((i*3)>>1);
    paint(i,h,1,58,RGB(20,9,19));
    paint(i,h,1,3,RGB(31,16,13));
    h=78+wave((i+30)>>1)+(wave(i)>>1);
    paint(i,h,1,48,RGB(9,6,16));
  }
  for(int i=0;i<320;i+=8){
    int h=10+(random8()&15);
    paint(i,101-h,8,h,RGB(5,6,12));
    for(int y=104-h;y<100;y+=4)if(random8()&1)paint(i+2,y,4,1,GOLD);
  }
}
static void car(int cx,int y){
  box(cx,y+12,24,7,RGB(3,2,7));
  for(int d=-1;d<=1;d+=2){
    box(cx+d*17,y+3,5,14,RGB(2,2,5));
    box(cx+d*10,y+13,3,3,RGB(14,14,18));
    if(speed==4)quad(cx+d*10,y+16,3,cx+d*10,y+20+(tick&3),0,GOLD);
  }
  quad(cx,y-13,12,cx,y+6,22,CHERRY);
  quad(cx,y-11,10,cx,y-2,15,INDIGO);
  quad(cx-3,y-10,5,cx-7,y-7,4,RGB(10,17,25));
  box(cx,y,22,12,RGB(21,2,6));
  box(cx,y-1,23,4,ACCENT);
  box(cx,y+5,21,5,RGB(5,4,10));
  box(cx,y+6,5,3,WHITE);
  box(cx-15,y+6,5,2,CHERRY);box(cx+15,y+6,5,2,CHERRY);
  box(cx,y-4,23,2,RGB(5,5,11));
}
static void render(void){
  static const int ahead[]={500,350,264,210,166,130,100,76,56,40,26,14,4,0,0,0,0};
  int a=160,w=12;
  for(int i=1;i<=16;i++){
    int y=95+i*8,r=12+i*6;
    int center=160+(((bend(distance+ahead[i])-160)*clamp(i+3,0,12))>>4);
    int band=((distance+ahead[i])>>5)&1;
    int road=band?RGB(8,8,12):RGB(9,9,13);
    box(160,y-8,159,8,band?RGB(10,14,11):RGB(11,16,12));
    quad(a,y-8,w+1+(i>>1),center,y,r+1+(i>>1),band?WHITE:CHERRY);
    quad(a,y-8,w,center,y,r,road);
    if(band)quad(a,y-8,i>>3,center,y,i>>3,WHITE);
    if(!(i&3)){
      for(int d=-1;d<=1;d+=2){
        int p=center+(r+3+i)*d;
        box(p,y-i*2,1+(i>>3),i*2,INDIGO);
        box(p,y-i*2,1+(i>>3),i>>1,GOLD);
      }
    }
    a=center;w=r;
  }
  car(160+(((x-160)*12)>>4),mode!=PLAY?143:185+(mag(x-lane)>64?(tick&1):0));
  if(mode==PLAY){
    panel(50,5,43,22,ACCENT);text(17,11,"TIME");number(65,11,shields);
    panel(245,5,65,22,ACCENT);
    for(int i=0;i<16;i++)box(192+i*7,12,2,8,i<score?GOLD:RGB(11,12,21));
    for(int i=0;i<4;i++)box(14+i*10,207-i*2,3,6+i*2,i<speed?ACCENT:INDIGO);
  }
}

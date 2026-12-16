/* CLOUD REEF. Leap between floating islands. Feet and velocity are in
 * sixteenths of a pixel. One-way collision only checks descending feet. */
#define NAME "CLOUD REEF"
#define GOAL "CATCH FIVE STARS"
#define CONTROLS "LEFT RIGHT MOVE   A JUMP"
#define ACCENT RGB(6,26,19)
#define TEMPO 11
static const unsigned char melody[]={7,9,11,14,0,11,9,8,10,0,12,15,14,11,0,8};
#include "arcade.h"

static const int starBit[]={0,1,2,4,8,16};
static const int height[]={199,171,145,119,93,67};
static int feet,vy,stars,facing,coyote,buffer,checkpoint;
static int island(int i){return 30+i*52;}
static void spawn(void){
  lane=checkpoint;x=island(lane);feet=height[lane]*16;
  vy=buffer=0;facing=1;coyote=5;
}
static void reset(void){stars=checkpoint=0;shields=3;spawn();}
static void update(void){
  int dir=!!(pad&RIGHT)-!!(pad&LEFT);
  if(dir)facing=dir;
  x=clamp(x+dir*2,6,313);
  if(edge&ACTION)buffer=6;
  if(buffer && coyote){
    vy=-92;coyote=buffer=0;chime(notes[12],8);
  }
  if(coyote)coyote--;
  if(buffer)buffer--;
  int old=feet;
  vy+=6;feet+=vy;lane=-1;
  for(int i=0;i<6;i++){
    int y=height[i]*16,dx=mag(x-island(i));
    if(dx<=21 && old<=y && feet>=y && vy>0){
      feet=y;vy=0;lane=i;coyote=5;
    }
    if(i && dx<=12 && mag((feet>>4)-height[i]+7)<=11 && !(stars&(starBit[i]))){
      checkpoint=i;stars|=starBit[i];score++;chime(notes[12+score],12);
      if(score==5)mode=WIN;
    }
  }
  if(feet>245*16){
    chime(0x6c80,18);
    if(--shields)spawn();
    else mode=LOSS;
  }
}
static void backdrop(void){
  for(int y=0;y<224;y++)
    rect(0,y,320,1,RGB(4+(y>>3),14+(y>>4),30));
  disc(58,58,24,RGB(26,29,30));disc(58,58,19,RGB(31,31,25));
  for(int i=0;i<20;i++){
    int a=21+random8(),b=34+(random8()>>1);
    disc(a,b,9,RGB(23,29,31));disc(a+12,b+1,7,RGB(23,29,31));
    paint(a-18,b+4,43,3,RGB(23,29,31));
  }
  for(int i=0;i<320;i++){
    int h=161+wave(i>>1)*2+wave(i);
    paint(i,h,1,100,RGB(10,22,26));
    paint(i,h,1,3,RGB(15,26,26));
    h=196+wave(i+19);
    paint(i,h,1,64,RGB(6,17,22));
  }
  for(int i=0;i<6;i++){
    int a=island(i),b=height[i];
    for(int j=0;j<35;j++){
      int w=19-(j>>1);
      paint(a-w,b+j,w*2,1,RGB(7,5,13));
      paint(a-w+3,b+j,w,1,RGB(15,9,16));
    }
    for(int j=-17;j<18;j+=5){
      int h=4+(random8()&7);
      paint(a+j,b+1,4,h,RGB(3,13,11));
      paint(a+j,b-3,3,h,ACCENT);
    }
    paint(a-19,b,39,3,RGB(23,31,12));
    paint(a-17,b-6,2,6,RGB(5,19,11));paint(a-18,b-7,4,3,CHERRY);
  }
}
static void render(void){
  for(int i=1;i<6;i++)if(!(stars&(starBit[i]))){
    int a=island(i),b=height[i]-20+(wave(tick+i*9)>>2);
    box(a,b-2,9,3,GOLD);gem(a,b,7,0);
    box(a+9,b-8,1,2,WHITE);
  }
  /* Preview a leap over the banner without changing the spawn point. */
  int preview=mode==TITLE || mode==LOSS;
  int px=preview?105:x;
  int y=preview?119+(wave(tick)>>1):(feet>>4);
  int step=preview?3:lane<0?3:(pad&(LEFT|RIGHT))?(tick>>2&3):0;
  /* Boots, wind-blown scarf, flight suit, helmet and visor. */
  box(px-4,y-4-step,3,3,INDIGO);box(px+4,y-4+step-2,3,3,INDIGO);
  quad(px,y-15,5,px-14*facing,y-16+(wave(tick*2)>>2),2,CHERRY);
  box(px,y-14,6,9,INDIGO);box(px,y-12,4,6,RGB(10,17,31));
  box(px+facing*4,y-10,2,3,WHITE);
  box(px,y-16,6,3,CHERRY);
  quad(px,y-26,4,px,y-21,8,WHITE);
  box(px,y-22,8,6,WHITE);box(px+2*facing,y-23,6,6,INDIGO);
  box(px+4*facing,y-22,2,2,ICE);box(px-6*facing,y-21,2,4,GOLD);
  if(mode==PLAY){
    panel(52,5,43,22,ACCENT);text(19,11,"STARS");glyph(76,11,score);
    panel(273,5,36,22,ACCENT);
    for(int i=0;i<shields;i++)gem(254+19*i,16,6,0);
  }
}

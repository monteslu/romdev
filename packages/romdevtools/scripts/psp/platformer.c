// Harvest the floating lanterns, then ring the bell. Edit the ledges below.
#define GAME_TITLE "EMBER ASCENT"
#define HINT "LEFT RIGHT   CROSS JUMP    LIGHT FIVE LANTERNS THEN REACH THE BELL"
#define TUNE 3
#include "arcade.h"
static const int left[]={10,116,237,357,243,128,18};
static const int top[]={234,204,174,144,114,84,54};
static const int width[]={88,80,70,100,70,70,84};
static int px,py,vy,grace,lit,count,clock,end;
static void reset(void) {
  backdrop(GOLD);
  disc(393,94,35,RGB(249,140,95));disc(393,91,32,GOLD);
  for(int x=0;x<480;x++){
    int h=wave(x+41,127)/2+wave(x,31);
    rect(x,252-h,1,h,RGB(85,43,110));
    h=wave(x,63)/2+wave(x+23,15);
    rect(x,252-h,1,h,RGB(48,29,79));
    rect(x,245+wave(x,15)/4,1,4,PINK);
  }
  for(int x=4;x<480;x+=23){
    int h=9+(x*17)%23;
    rect(x,245-h,18,h,INK);rect(x+2,245-h-3,11,4,INK);
    for(int j=5;j<h;j+=6)rect(x+j%7+2,245-j,4,2,GOLD);
  }
  for(int i=0;i<7;i++){
    int x=left[i],y=top[i],w=width[i];
    rect(x+4,y+4,w-8,9,INK);rect(x,y,w,7,RGB(130,49,84));
    rect(x,y,w,2,GOLD);
    for(int k=5;k<w-5;k+=11)rect(x+k,y+3,7,2,PINK);
  }
  disc(56,39,7,GOLD);rect(47,43,19,3,WHITE);
  px=46;py=234;vy=lit=count=end=0;grace=5;clock=2100;
  show();
}
static void frame(void){
  if(end){if(tap&CROSS)reset();return;}
  restore(px-14,py-23,28,24);
  px=clamp(px+4*(!!(held&RIGHT)-!!(held&LEFT)),10,470);
  if((tap&CROSS)&&grace){vy=-12;grace=0;cue(440,130);}
  int old=py;
  py+=++vy;
  if(grace)grace--;
  for(int i=6;i>=0;i--)if(vy>=0&&old<=top[i]&&py>=top[i]&&
    px>left[i]-5&&px<left[i]+width[i]+5){py=top[i];vy=0;grace=5;break;}
  if(py>257){py=234;px=46;vy=0;clock-=120;cue(650,-70);}
  for(int i=1;i<=5;i++){
    int x=left[i]+width[i]/2,y=top[i]-14;
    restore(x-9,y-12,19,24);
    if(lit&(1<<i))continue;
    if(dist(px,x)<15&&dist(py-10,y)<17){
      lit|=1<<i;count++;cue(680+count*115,90);continue;
    }
    y+=wave(tick/4+i,3);
    disc(x,y,8,PINK);rect(x-4,y-7,9,15,GOLD);
    rect(x-2,y-6,4,10,WHITE);rect(x-4,y-9,9,2,INK);
  }
  // A windblown messenger with a scarf, goggles and alternating boots.
  int walk=vy?3:((held&(RIGHT|LEFT))?wave(tick/2,3):0);
  rect(px-12,py-10,14,4,PINK);rect(px-6,py-13,12,10,INK);
  rect(px-6,py-4,4,4,GOLD);rect(px+2,py-4-walk,4,4,GOLD);
  disc(px,py-15,7,ICE);rect(px-5,py-17,11,5,INK);
  rect(px+1,py-16,3,2,WHITE);rect(px-7,py-10,14,3,PINK);
  restore(260,3,208,20);text(260,5,"LIT",2,ICE);number(305,5,count,1,2,WHITE);
  text(360,5,"TIME",2,GOLD);number(430,5,clock>0?(clock+59)/60:0,2,2,WHITE);
  if(count==5&&py==54&&dist(px,56)<18)end=1;
  else if(--clock<=0)end=-1;
  if(end){banner(end>0?"DAWN BREAKS":"NIGHT FALLS",11,end>0?GOLD:PINK);cue(end>0?1500:400,-32);}
}

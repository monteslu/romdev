// Beach volleyball to five. The angle off your head controls the return.
#define GAME_TITLE "CORAL CUP"
#define HINT "LEFT RIGHT MOVE    CROSS SERVE OR JUMP    CIRCLE SPIKE IN MID AIR"
#define TUNE 4
#include "arcade.h"
static int x[2],y[2],vy[2],score[2],bx,by,dx,dy,server,live,end,spike;
static void serve(int side) {
  server=side;live=0;spike=0;
  for(int i=0;i<2;i++){x[i]=120+240*i;y[i]=219;vy[i]=0;}
  bx=x[server];by=180;dx=dy=0;
}
static void reset(void) {
  backdrop(GOLD);
  disc(338,126,47,GOLD);disc(338,126,40,RGB(255,173,93));
  for(int i=0;i<4;i++){
    int x=i*73+54,y=73+wave(i*11,31);
    disc(x,y,9,RGB(245,156,184));disc(x+12,y-5,13,RGB(245,156,184));
    rect(x-10,y,43,9,RGB(245,156,184));rect(x-9,y+6,43,3,WHITE);
  }
  for(int x=0;x<480;x++){
    int h=wave(x+23,63)/4+wave(x+8,15)/2;
    rect(x,157-h,1,h,RGB(117,55,121));
  }
  for(int y=157;y<231;y++){
    rect(0,y,480,1,RGB(15,136+y-157,188));
    for(int i=0;i<7;i++)rect((y*43+i*73)%480,y,3+(y+i)%11,1,(i+y)%4?ICE:WHITE);
  }
  rect(0,230,480,22,RGB(239,163,113));rect(0,230,480,4,GOLD);
  for(int i=0;i<80;i++)rect(i*97%480,234+i*29%16,4,1,RGB(201,103,85));
  for(int i=0;i<10;i++)rect(232,171+i*6,16,2,WHITE);
  rect(238,166,5,68,INK);rect(231,165,18,5,PINK);
  text(206,6,"FIRST TO FIVE",1,GOLD);
  show();score[0]=score[1]=end=0;serve(0);
}
static void player(int i) {
  int u=x[i],v=y[i],d=i?-1:1;
  Color c=i?PINK:ICE;
  rect(u-16,232,32,3,RGB(171,96,84));
  rect(u-11,v+6,9,7,INK);rect(u+3,v+6,9,7,INK);
  disc(u,v-4,16,INK);disc(u,v-5,15,c);
  disc(u-5*d,v-11,4,WHITE);
  rect(u-13,v-8,26,6,INK);rect(u+5*d-3,v-7,5,2,WHITE);
  rect(u-16,v-15,32,4,GOLD);
  disc(u+15*d,v+(i||!spike?-1:-17),5,WHITE);
}
static void frame(void){
  if(end){if(tap&CROSS)reset();return;}
  for(int i=0;i<2;i++){
    restore(x[i]-22,y[i]-24,45,40);restore(x[i]-18,232,37,4);
  }
  restore(bx-12,by-12,25,25);
  x[0]=clamp(x[0]+4*(!!(held&RIGHT)-!!(held&LEFT)),22,215);
  int target=live>0&&bx>230?bx+8:360;
  x[1]=clamp(x[1]+clamp(target-x[1],-2,2),265,458);
  if(live<=0){
    bx=x[server];by=180;
    if((server==0&&(tap&CROSS))||(server==1&&live<=-38)){
      live=1;dx=server?-4:4;dy=-12;cue(710,45);
    }else live--;
  }else{
    if((tap&CROSS)&&y[0]==219)vy[0]=-12;
    if((tap&CIRCLE)&&y[0]<219)spike=10;
    if(spike)spike--;
    if(y[1]==219&&bx>259&&dist(bx,x[1])<56&&by>110&&dy>0)vy[1]=-10;
    for(int i=0;i<2;i++){
      y[i]+=vy[i]++;
      if(y[i]>=219){y[i]=219;vy[i]=0;}
    }
    bx+=dx;by+=dy;
    if(live++%2==0)dy++;
    if(bx<13||bx>466){dx=-dx;bx=clamp(bx,13,466);}
    if(by<38){dy=1;by=38;}
    if(dist(bx,240)<16&&by>155){
      if(by<=161&&dy>0){dy=-6;by=154;}
      else {dx=-dx;bx=dx<0?223:257;}
    }
    for(int i=0;i<2;i++)if(dy>=0&&dist(bx,x[i])<26&&dist(by,y[i]-10)<23){
      dy=!i&&spike?-5:-12;
      dx=clamp((bx-x[i])/5+(i?-4:4),-7,7);
      if(!i&&spike)dx=8;
      by=y[i]-33;cue(i?530:840,65);
    }
    if(by>=220){
      int winner=bx<240?1:0;
      score[winner]++;cue(winner?380:1180,70);
      if(score[winner]==5)end=winner?-1:1;
      serve(winner);
    }
  }
  restore(145,4,30,18);restore(375,4,28,18);
  number(150,5,score[0],1,2,ICE);number(380,5,score[1],1,2,PINK);
  player(0);player(1);
  disc(bx,by,11,INK);disc(bx,by,10,WHITE);disc(bx,by,8,GOLD);
  rect(bx-8,by-2,17,5,PINK);rect(bx-4,by-7,6,3,WHITE);
  if(end)banner(end>0?"CUP WON":"REMATCH",7,end>0?ICE:PINK);
}

/* Frost Rally. Table hockey to five. The edge of your mallet changes
 * the rebound angle. Cross starts a serve or speeds up a return. */
#define TEMPO 13
#define KEY 2
#include "arcade.h"

static int player,rival,points,against,x,y,vx,vy,power;
static void serve(void){ x=player; y=186; vx=vy=0; }
static void reset(void){ player=rival=160; points=against=power=0; serve(); }
static void update(void) {
  int dir=axis(held,LEFT,RIGHT);
  player=clamp(player+4*dir,44,276);
  if(!vy) {
    x=player;
    if(tap&CROSS){ vx=dir?dir*3:2; vy=-4; cue(1,x); }
    return;
  }
  if(power) power--;
  if(tap&CROSS && !power) power=36;
  int target=vy<0?x:160;
  int aiSpeed=points>=2 && age%3 ? 3 : 2;
  rival=clamp(rival+clamp(target-rival,-aiSpeed,aiSpeed),42,278);
  x+=vx; y+=vy;
  if(x<=24 || x>=296){ x=clamp(x,25,295); vx=-vx; }
  if(y<=46 && y>=40 && vy<0 && ab(x-rival)<28){
    vx=clamp((x-rival)/5+(points%2?1:-1),-5,5);
    vy=4; y=46; cue(1,x);
  }
  if(y>=191 && y<=197 && vy>0 && ab(x-player)<30) {
    vx=clamp((x-player)/5+dir*2,-6,6);
    vy=power>25?-7:-4; y=190; cue(1,x);
  }
  if(y<21 || y>216) {
    if(y<21){ if(++points==5) result=1; cue(1,x); }
    else { if(++against==5) result=-1; cue(0,x); }
    serve();
  }
}
static void paddle(int a,int b,u32 c) {
  rect(a-24,b-6,48,15,INK);
  gradient(a-22,b-5,44,11,c,BLUE);
  rect(a-19,b-4,38,2,WHITE);
  for(int i=-1;i<=1;i++) rect(a+i*5,b,2,4,NAVY);
}
static void paint(void) {
  gradient(0,0,320,220,RGB(75,28,95),BLUE);
  for(int i=0;i<20;i++) {
    rect(4,20+i*10,9,8,(tick/6+i)%8==0?ICE:NAVY);
    rect(307,20+i*10,9,8,(tick/6+i)%8==0?PINK:NAVY);
  }
  rect(16,20,288,199,WHITE);
  gradient(19,21,282,196,NAVY,RGB(38,76,144));
  for(int i=30;i<300;i+=20) for(int j=28;j<216;j+=20) rect(i,j,1,1,LILAC);
  disk(160,119,26,BLUE);disk(160,119,24,NAVY);disk(160,119,9,BLUE);
  for(int i=20;i<297;i+=12) rect(i,118,8,2,WHITE);
  paddle(rival,34,PINK);paddle(player,203,power>25?GOLD:ICE);
  for(int i=3;i>0;i--) rect(x-vx*i-2,y-vy*i-2,5,5,LILAC);
  disk(x,y,7,INK);disk(x,y,6,GOLD);disk(x-1,y-2,3,WHITE);
  banner("FROST RALLY",vy?"CROSS SMASH   FIRST TO 5":"LEFT RIGHT   CROSS SERVE");
  number(10,4,points,ICE); number(294,4,against,PINK);
  STATE[1]=player; STATE[2]=points; STATE[3]=against; STATE[6]=y;
}

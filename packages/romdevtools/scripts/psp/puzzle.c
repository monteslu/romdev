// A reversible cross-toggle puzzle. Each scramble is its own solution.
#define GAME_TITLE "ORBIT LOCK"
#define HINT "D PAD SELECT    CROSS FLIP    CIRCLE UNDO    START RESTART"
#define TUNE 2
#include "arcade.h"
static const int patterns[]={1<<12,(1<<6)|(1<<18),0x104100,0x008842,0x1080841,0x0411114};
static unsigned board,history[40];
static int x,y,stage,moves,end;
static unsigned mask(int i){
  unsigned b=1u<<i;
  return (b|(b>>5)|(b<<5)|(i%5?b>>1:0)|(i%5<4?b<<1:0))&0x1ffffff;
}
static void draw(void){
  for(int i=0;i<25;i++){
    int u=166+i%5*37,v=64+i/5*37;
    int lit=(board>>i)&1;
    Color c=lit?ICE:RGB(72,56,141);
    rect(u-18,v-18,37,37,INK);
    if(i==x+y*5)rect(u-18,v-18,37,37,GOLD);
    rect(u-16,v-16,33,33,INK);
    rect(u-14,v-14,29,29,lit?RGB(39,121,181):RGB(37,29,80));
    rect(u-14,v-14,29,2,c);
    disc(u,v,10,c);disc(u,v,7,INK);
    if(lit){disc(u,v,5,WHITE);rect(u-2,v-10,4,20,WHITE);}
  }
  restore(345,46,130,52);
  text(359,54,"LOCK",2,GOLD);number(438,54,stage+1,1,2,WHITE);
  text(359,78,"MOVES",2,ICE);number(438,78,moves,2,2,WHITE);
}
static void scramble(void){
  x=y=2;moves=0;board=0;
  for(int i=0;i<25;i++)if(patterns[stage]&(1u<<i))board^=mask(i);
  draw();
}
static void reset(void){
  backdrop(PINK);
  disc(72,123,49,RGB(146,55,148));
  disc(63,116,40,RGB(222,76,159));
  for(int i=-64;i<=64;i++)rect(72+i,117-i/4,1,6,GOLD);
  text(22,194,"DARKEN",2,WHITE);text(22,213,"ALL NODES",2,ICE);
  show();stage=end=0;scramble();
}
static void frame(void){
  if(end){if(tap&CROSS)reset();return;}
  if(!tap)return;
  x=(x+5+!!(tap&RIGHT)-!!(tap&LEFT))%5;
  y=(y+5+!!(tap&DOWN)-!!(tap&UP))%5;
  if((tap&CIRCLE)&&moves){board=history[--moves];cue(600,-50);}
  else if(tap&CROSS){
    history[moves++]=board;
    board^=mask(x+y*5);cue(630+stage*100,50);
  }
  draw();
  if(!board){
    cue(1340,130);
    if(stage==5){end=1;banner("ALL UNLOCKED",12,ICE);}
    else {stage++;scramble();}
  }else if(moves==40){end=-1;banner("OUT OF MOVES",12,PINK);}
}

// Catch three waves of escaped neon jellyfish in the light of a survey sub.
#define GAME_TITLE "ABYSS PATROL"
#define HINT "D PAD MOVE    HOLD CROSS FOR SONAR    CIRCLE BURST WHEN READY"
#define TUNE 1
#include "arcade.h"
static int sx,sy,hearts,combo,score,burst,flash,spawn,escaped,caught,cooldown,end;
static int bx[6],by[6],jx[9],jy[9],speed[9],phase[9];
static void reset(void){
  backdrop(ICE);
  for(int y=25;y<252;y++)for(int k=0;k<4;k++){
    int x=k*127+80-y/3;
    rect(x,y,24+y/10,1,RGB(12,98-y/4,142-y/3));
    rect(x+30+y/10,y,6,1,RGB(17,103-y/4,148-y/3));
  }
  for(int arm=0;arm<10;arm++){
    int x=(arm*133)%478;
    for(int h=0;h<23;h++){
      rect(x+wave(h,7),232-h,3,2,RGB(24,123,148));
      if(h%5==1)disc(x+wave(h,7)+3,232-h,2,PINK);
    }
    disc(x+5,189-arm*13,3,ICE);disc(x+6,190-arm*13,2,RGB(19,39,80));
  }
  for(int x=0;x<480;x++){
    int h=wave(x,31)/2+wave(x+7,63)/5;
    rect(x,252-h,1,h,INK);rect(x,252-h,1,2,RGB(35,154,160));
  }
  for(int i=0;i<9;i++)jy[i]=0;
  for(int i=0;i<6;i++)by[i]=0;
  sx=240;sy=216;hearts=5;burst=120;tick=0;
  combo=score=spawn=escaped=caught=cooldown=flash=end=0;
  show();
}
static void collect(int i){
  jy[i]=0; combo=clamp(combo+1,1,5);score+=combo*10;caught++;cue(500+combo*140,112);
}
static void frame(void){
  if(end){if(tap&CROSS)reset();return;}
  restore(sx-18,sy-17,37,36);
  for(int i=0;i<9;i++)if(jy[i])restore(jx[i]-16,jy[i]-14,32,32);
  for(int i=0;i<6;i++)if(by[i])restore(bx[i]-5,by[i]-9,11,17);
  sx=clamp(sx+4*(!!(held&RIGHT)-!!(held&LEFT)),18,461);
  sy=clamp(sy+3*(!!(held&DOWN)-!!(held&UP)),137,227);
  if(burst<120)burst++;
  if((tap&CIRCLE)&&burst==120){burst=0;flash=10;cue(1350,-140);}
  if(flash)flash--;
  if(cooldown)cooldown--;
  if(!cooldown&&(held&CROSS))for(int i=0;i<6;i++)if(!by[i]){
    bx[i]=sx;by[i]=sy-8;cooldown=9;break;
  }
  if(spawn<24&&tick%36==1){
    int i=spawn%9;
    phase[i]=spawn*27;jx[i]=spawn?36+(spawn*157)%400:240;jy[i]=40;
    speed[i]=1+spawn/8;spawn++;
  }
  for(int i=0;i<9;i++)if(jy[i]){
    int y=jy[i]+=speed[i];
    int x=jx[i]=clamp(jx[i]+(((phase[i]++)&32)?1:-1),16,463);
    if(flash){collect(i);continue;}
    for(int b=0;b<6;b++)if(by[b]&&dist(bx[b],x)<17&&dist(by[b],y)<18){
      by[b]=0;collect(i);break;
    }
    if(!jy[i])continue;
    if(y>=232||(dist(x,sx)<22&&dist(y,sy)<19)){
      jy[i]=combo=0;escaped++;hearts--;cue(390,-35);continue;
    }
    Color tint=speed[i]==1?ICE:speed[i]==2?GOLD:PINK;
    for(int k=-2;k<=2;k++)rect(x+k*4,y,2,9+wave(tick/2+k*2,7),tint);
    disc(x,y-2,11,tint);rect(x-13,y,26,4,WHITE);rect(x-5,y-6,3,5,INK);rect(x+3,y-6,3,5,INK);
  }
  for(int b=0;b<6;b++)if(by[b]){
    if((by[b]-=6)<34){by[b]=0;continue;}
    disc(bx[b],by[b],4,ICE);rect(bx[b]-2,by[b]-5,5,9,WHITE);
  }
  disc(sx,sy+5,11,flash?PINK:GOLD);disc(sx,sy-4,11,WHITE);
  disc(sx,sy-5,8,RGB(25,124,173));rect(sx-5,sy-9,6,3,ICE);
  for(int i=-1;i<=1;i+=2){rect(sx+i*13-3,sy,7,9,GOLD);rect(sx+i*13-2,sy+9,5,4+wave(tick,3),ICE);}
  restore(180,3,298,19);number(180,5,score,4,2,GOLD);number(250,5,caught+escaped,2,2,WHITE);
  for(int i=0;i<hearts;i++)disc(301+12*i,12,4,PINK);
  rect(372,8,burst*3/4,8,burst==120?ICE:GOLD);
  if(hearts<=0)end=-1;else if(caught+escaped==24)end=1;
  if(end)banner(end>0?"REEF SECURED":"SIGNAL LOST",end>0?12:11,end>0?ICE:PINK);
}

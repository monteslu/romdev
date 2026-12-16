/* Amber Sprint. Race a ghost to the marina. Hold Cross for thrust and
 * steer into turns. The gravel shoulder bleeds speed. */
#define KEY 3
#define TEMPO 12
#include "arcade.h"

#define FINISH 6000
static int x,speed,distance,drift;
static void reset(void){ x=speed=distance=drift=0; }
static int bend(int d) {
  int i=(d/128)&15;
  return (sine[i]*(128-d%128)+sine[(i+1)&15]*(d%128))/128;
}
static void update(void) {
  if(!age) return;
  if(held&CROSS) speed=clamp(speed+2,0,100);
  else speed=clamp(speed-3,0,100);
  int off=ab(x)>94;
  if(off && speed>22) speed-=5;
  drift+=speed*bend(distance);
  x=clamp(x+axis(held,LEFT,RIGHT)*3-drift/11000,-123,123);
  drift%=11000;
  distance+=speed/10;
  if(distance>=FINISH || age>=740) {
    result=distance>=FINISH?1:-1; cue(result>0,x+160);
  }
}
static int road(int y) {
  int z=195-y;
  return 160+bend(distance+z*3)*z*z/48000;
}
static void car(int a,int b,int scale,u32 color) {
  rect(a-5*scale,b+2*scale,10*scale,scale,INK);
  rect(a-5*scale,b,2*scale,3*scale,NAVY);
  rect(a+3*scale,b,2*scale,3*scale,NAVY);
  gradient(a-3*scale,b-4*scale,6*scale,3*scale,WHITE,color);
  rect(a-2*scale,b-3*scale,4*scale,2*scale,NAVY);
  gradient(a-5*scale,b-scale,10*scale,3*scale,color,NAVY);
  rect(a-5*scale,b-2*scale,10*scale,scale,INK);
  rect(a-4*scale,b-2*scale,8*scale,1,WHITE);
  rect(a-scale,b-scale,scale,scale*2,WHITE);
  for(int k=-1;k<=1;k+=2) {
    rect(a+k*3*scale-scale,b,2*scale,scale,GOLD);
    rect(a+k*3*scale-scale,b,2*scale,1,WHITE);
  }
}
static void paint(void) {
  gradient(0,0,320,115,RGB(107,61,155),RGB(255,177,79));
  disk(240,70,27,RGB(255,239,153));
  for(int i=0;i<22;i++) {
    int a=i*17-(distance/50%17),top=60+i*23%30;
    rect(a,top,18,100-top,RGB(89,61,121));
    rect(a,top,2,100-top,PINK);
    for(int j=top+5;j<98;j+=6) rect(a+5,j,7,2,LILAC);
  }
  gradient(0,98,320,122,BLUE,ICE);
  for(int y=98;y<220;y+=2) {
    int r=road(y), w=12+(y-98),stripe=(distance/32+640/(y-91))&1;
    rect(r-w-9,y,2*w+18,2,stripe?WHITE:PINK);
    rect(r-w,y,2*w,2,stripe?RGB(48,41,78):RGB(55,49,85));
    if(stripe) rect(r-1,y,3,2,WHITE);
    if(ab(x)>94 && y>182) rect(160+x+(tick+y)%31-15,y,4,2,GOLD);
  }
  int other=age*FINISH/740-distance;
  if(other>=-58){
    int b=clamp(188-other/2,108,217);
    car(road(b)-(b-94)/2,b,clamp((b-92)/22,1,5),ICE);
  }
  if(speed>70) for(int k=-1;k<=1;k+=2) {
    int a=160+x+k*9;
    shaded(pixel(a-3,200),pixel(a+3,200),pixel(a,211+tick%8),WHITE,ICE,BLUE);
  }
  car(160+x,193,5,PINK);
  rect(6,25,160,3,INK);
  rect(6,25,clamp(distance*160/FINISH,0,160),3,GOLD);
  rect(6+age*160/740,22,3,9,ICE);
  banner("AMBER SPRINT","HOLD CROSS   BEAT CYAN");
  number(9,4,clamp(distance/60,0,99),GOLD);number(294,4,(740-age+59)/60,ICE);
  STATE[1]=x+160; STATE[2]=distance; STATE[3]=speed; STATE[6]=bend(distance)+256;
}

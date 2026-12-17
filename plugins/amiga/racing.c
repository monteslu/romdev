// Copper Pass. Steer through ten gates. Hold fire to boost. Beat the clock.
static const unsigned short palette[]={0x124,0x369,0x8ce,0x295,0x257,0xe83,0xff8,0xfff,
  0x223,0x465,0x5db,0xaff,0x39b,0xf35,0x853,0xfca};
#include "arcade.h"
static int gate,dist,index;
static const int path[]={0,-1,1,0,1,-1,0,-1,1,0};
static void scene(void){
  sky(65,222);
  for(int j=66;j<200;j++){
    int w=12+(j-66);
    line(158-w,j,2*w+5,7);line(160-w,j,2*w+1,8);
    if(j>84){
      int a=(rnd()>>9);
      if(a<145-w)line(160+(j&1?1:-1)*(w+5+a),j,3,9);
    }
  }
}
static void posts(int clear){
  int a=160+gate*(dist/2),b=68+dist,w=6+dist/5;
  for(int i=-1;i<=1;i+=2){
    int p=a+i*w;
    if(clear)erase(p-2,b-9,5,11);
    else {box(p-2,b-9,5,11,6);box(p-2,b-6,5,4,13);}
  }
}
static void reset(void){x=160;y=168;index=dist=gate=0;}
static void play(void){
  erase(x-9,y-8,19,17);posts(1);
  x+=3*(right-left);if(x<75)x=75;if(x>245)x=245;
  dist+=fire?3:1;
  if(dist>=100){
    int delta=x-160-gate*50;
    if(delta>=-22&&delta<=22){score++;note(380-score*10);}
    else {lives--;note(705);}
    meter();
    if(!lives||score==10){finish(score==10);return;}
    index=(index+1)%10;gate=path[index];dist=0;
  }
  if(tick>=550){finish(0);return;}
  posts(0);
  box(x-9,y-4,19,12,0);box(x-7,y-6,15,13,13);
  box(x-5,y-8,11,6,11);line(x-7,y+2,15,6);
  if(fire)box(x-3,y+5,7,3,5);
  if(!(tick%5))box(104+tick/5,5,1,3,6);
}

// Cloud Courier. Run with left/right, fire to jump. Reach the beacon.
static const unsigned short palette[]={0x124,0x257,0x69a,0x258,0x347,0xe94,0xff9,0xfff,
  0x223,0x475,0x8d6,0xbfc,0x5de,0xf46,0x853,0xfca};
#include "arcade.h"
static const int top[]={162,141,121,140,119,100};
static int dy,landed;
static void scene(void){
  sky(132,105);
  for(int i=0;i<6;i++){
    int a=7+53*i,b=top[i];
    for(int k=0;k<40;k++){
      int depth=7+(rnd()>>12)+(k<20?k:40-k)/2;
      for(int j=0;j<depth;j++)pixel(a+k,b+j,j<3?10:j<7?9:(k<16?8:4));
      if(k==7+i*3||k==32-i)box(a+k,b+6,1,depth+3,9);
    }
    line(a+2,b,33,11);
    for(int j=0;j<4;j++)box(a+4+(rnd()>>11),b-1,2,2,10);
  }
  box(296,72,2,28,7);box(298,72,12,8,13);
}
static void reset(void){x=23;y=top[0];dy=0;landed=1;}
static void play(void){
  erase(x-6,y-15,13,15);
  if(press&&landed){dy=-10;landed=0;note(410);}
  x+=3*(right-left);
  if(x<7)x=7;
  if(x>312)x=312;
  int old=y;
  y+=dy; if(dy<8)dy++;
  landed=0;
  for(int i=0;i<6;i++){
    if(x>=5+i*53&&x<49+i*53&&old<=top[i]&&y>=top[i]){
      y=top[i];dy=0;landed=1;
      if(score<i){score=i;meter();note(490-35*i);}
    }
  }
  if(y>=198){
    lives--;meter();note(732);
    if(!lives){finish(0);return;}
    reset();
  }
  box(x-4,y-13,9,8,7); box(x-2,y-11,7,4,1);
  box(x-5,y-6,10,4,13);box(x-6,y-15,11,3,6);
  box(x-4,y-2,3,2,8);box(x+2,y-2,3,2,8);
  if(landed&&x>289)finish(1);
}

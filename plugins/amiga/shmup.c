// Umbra Patrol. Move horizontally and hold fire. Stop ten raiders.
static const unsigned short palette[]={0x102,0x214,0x326,0x112,0x439,0xf93,0xfd6,0xfff,
  0x106,0x25d,0x5ef,0xbfd,0x94e,0xf47,0x832,0xfad};
#include "arcade.h"
static int ex,ey,bx,by;
static void scene(void){
  sky(168,64);
  disc(250,75,31,4);disc(244,70,27,1);
  for(int i=-52;i<=52;i++)line(250+i,73-i/4,2,i<-30?9:12);
  for(int i=0;i<80;i++)pixel(32+(rnd()>>8),45+(rnd()>>10),i&1?10:15);
}
static void reset(void){x=ex=160;y=178;ey=22;by=0;}
static void play(void){
  erase(x-10,y-7,21,15);erase(ex-9,ey-6,19,13);
  if(by)erase(bx-1,by,3,6);
  x+=4*(right-left);if(x<12)x=12;if(x>305)x=305;
  if(!by&&fire){bx=x;by=169;note(355);}
  if(by)by-=7;
  if(by<10)by=0;
  ey+=2;
  int hit=by&&by<=ey+6&&by>=ey-10&&bx>=ex-10&&bx<=ex+10;
  if(hit||ey>=174){
    if(hit){score++;note(475-score*21);}else{lives--;note(778);}
    meter();by=0;ey=22;ex=32+(rnd()>>8);
    if(score==10||!lives){finish(score==10);return;}
  }
  if(by)box(bx-1,by,3,6,6);
  for(int i=0;i<10;i++)line(x-i,y-6+i,1+2*i,i<5?7:10);
  box(x-2,y+2,5,4+(tick&1),5);
  box(ex-9,ey-1,19,4,13);box(ex-5,ey-5,11,4,12);
  line(ex-3,ey-4,7,7);line(ex-6,ey+4,13,5);
}

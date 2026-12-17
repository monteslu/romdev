// Breakwater. Move up/down to return the ball. Fire on contact for a smash.
static const unsigned short palette[]={0x013,0x035,0x067,0x024,0x148,0xf82,0xff7,0xfff,
  0x123,0x075,0x3ed,0xaff,0x9ef,0xf46,0x853,0xfca};
#include "arcade.h"
static int bx,by,dx,dy,other;
static void scene(void){
  sky(95,235);
  for(int i=0;i<72;i++)line(22+(rnd()>>8),100+(rnd()>>10),3+(rnd()>>12),i%3?1:2);
  line(10,18,300,10);line(10,188,300,10);
  for(int i=19;i<188;i++)pixel(160,i,4);
}
static void serve(void){bx=160;by=103;dx=-3;dy=(score+lives)&1?2:-2;note(502);}
static void reset(void){x=18;y=other=103;serve();}
static void play(void){
  erase(x-2,y-13,5,27);erase(298,other-12,5,25);erase(bx-3,by-3,7,7);
  y+=4*(down-up);if(y<33)y=33;if(y>173)y=173;
  if(dx>0&&other<by&&other<174)other++;
  if(dx>0&&other>by&&other>32)other--;
  bx+=dx;by+=dy;
  if(by<=23||by>=183){dy=-dy;note(606);}
  if(bx<=24&&dx<0){
    if(by>=y-16&&by<=y+16){dx=fire?7:4;dy=by<y?-3:3;note(335);}
    else{lives--;serve();meter();}
  }
  if(bx>=294&&dx>0){
    if(by>=other-14&&by<=other+14){dx=-4;dy=by<other?-2:2;note(453);}
    else{score++;serve();meter();}
  }
  if(!lives||score==5){finish(score==5);return;}
  box(x-2,y-13,5,27,10);box(298,other-12,5,25,13);
  line(x-1,y-12,3,7);disc(bx,by,3,6);pixel(bx-1,by-1,7);
}

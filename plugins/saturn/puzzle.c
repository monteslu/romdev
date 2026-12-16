/* PRISM BLOOM. A press flips the selected petal and orthogonal neighbors.
 * Boards are scrambled by replaying reversible moves from all gold. */
#define NAME "PRISM BLOOM"
#define GOAL "LIGHT ALL 9 IN 3 GARDENS"
#define CONTROLS "DPAD MOVE   A FLIP CROSS"
#define ACCENT RGB(29,10,23)
#define TEMPO 14
static const unsigned char melody[]={9,11,14,0,13,0,11,0,8,10,12,0,11,8,7,0};
#include "arcade.h"

static const int bit[]={1,2,4,8,16,32,64,128,256};
static const int cross[]={11,23,38,89,186,308,200,464,416};
static int lights;
static void garden(void){
  lights=511;
  if(score==0)lights^=cross[4]^cross[0];
  if(score==1)lights^=cross[1]^cross[6]^cross[8];
  if(score==2)lights^=cross[3]^cross[4]^cross[5]^cross[7];
  shields=6; x=lane=1;
}
static void reset(void){garden();}
static void update(void){
  int dx=!!(edge&RIGHT)-!!(edge&LEFT),dy=!!(edge&DOWN)-!!(edge&UP);
  x=clamp(x+dx,0,2);lane=clamp(lane+dy,0,2);
  if(dx||dy)chime(notes[10],3);
  if(edge&ACTION){
    int id=x+lane*3;
    lights^=cross[id];shields--;
    chime(notes[9+id],10);
    if(lights==511){
      if(++score==3)mode=WIN;
      else {garden();chime(notes[18],20);}
    }else if(!shields)mode=LOSS;
  }
}
static void backdrop(void){
  for(int i=0;i<224;i++)rect(0,i,320,1,RGB(9+(i>>4),3+(i>>5),16+(i>>5)));
  disc(259,64,29,RGB(31,19,21));disc(259,64,25,RGB(31,28,21));
  for(int i=0;i<320;i++){
    int h=109+wave(i>>1)+(wave(i+13)>>1);
    rect(i,h,1,224-h,RGB(14,6,21));
    h=147+wave((i+64)>>1);
    rect(i,h,1,224-h,RGB(7,4,16));
  }
  for(int side=0;side<2;side++){
    int dir=side?-1:1;
    for(int i=0;i<94;i++){
      int cx=(side?319:0)+dir*i;
      paint(cx,83-i,2,9-(i>>4),RGB(5,3,11));
      if((i&3)==0){
        int y=78-i+(random8()&31)-16;
        disc(cx,y,10,RGB(20,5,17));disc(cx,y-4,7,ACCENT);
        disc(cx+2,y-7,3,RGB(31,20,24));
      }
    }
    for(int j=0;j<16;j++){
      int a=side?300-j*4:20+j*4;
      disc(a,204+(random8()&31),16,RGB(5,10,15));
    }
  }
}
static void render(void){
  for(int i=0;i<13;i++){
    int cx=28+(i*49&255)+wave((tick>>1)+i*7);
    box(cx,((tick>>1)+i*21)&255,2,2,RGB(31,23,25));
  }
  panel(160,34,73,130,ACCENT);
  for(int row=0;row<3;row++)for(int col=0;col<3;col++){
    int cx=120+40*col,cy=59+40*row;
    int on=lights&bit[row*3+col];
    int active=x==col && lane==row;
    box(cx,cy-17,18,36,active?WHITE:RGB(3,2,10));
    box(cx,cy-15,16,31,on?RGB(26,10,5):RGB(6,9,20));
    box(cx,cy-15,16,26,on?GOLD:RGB(9,14,24));
    box(cx,cy-14,15,2,on?RGB(31,30,21):RGB(15,19,28));
    if(on){
      for(int d=-1;d<=1;d+=2){
        box(cx+6*d,cy-3,4,6,WHITE);
        box(cx,cy+6*d-4,3,8,WHITE);
      }
      box(cx,cy-3,3,6,RGB(31,12,4));
    }else{
      quad(cx,cy-9,0,cx,cy,8,INDIGO);
      quad(cx,cy,8,cx,cy+7,0,RGB(6,5,19));
    }
    if(active){
      int w=16+(tick>>4&1);
      box(cx-w,cy-3,2,6,ICE);box(cx+w,cy-3,2,6,ICE);
    }
  }
  if(mode==PLAY){
    panel(160,5,61,22,ACCENT);text(119,11,"GARDEN");glyph(193,11,score+1);
    panel(160,174,80,39,ACCENT);center(180,"MOVES LEFT");
    for(int i=0;i<shields;i++)gem(110+i*20,201,6,0);
  }
}

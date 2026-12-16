/* POLAR CUP. Serve in your direction of movement. Hold A on contact
 * for a fast return. Move into the puck to put spin on the shot. */
#define NAME "POLAR CUP"
#define GOAL "FIRST TO FIVE GOALS"
#define CONTROLS "UP DOWN   A SERVE OR SLAM"
#define ACCENT RGB(4,22,31)
#define TEMPO 9
static const unsigned char melody[]={7,0,11,10,0,14,11,0,8,0,10,0,13,12,10,8};
#include "arcade.h"

static int lastServe,anticipate,py,cpu,dx,dy,wait,trailX[5],trailY[5];
static void serve(void){
  x=37;py=lane=cpu=116;dx=dy=0;wait=90;
  for(int i=0;i<5;i++){trailX[i]=x;trailY[i]=py;}
}
static void reset(void){lastServe=0;serve();}
static void update(void){
  int dir=!!(pad&DOWN)-!!(pad&UP);
  lane=clamp(lane+dir*4,50,182);
  if(!dx){
    py=lane;
    if((pad&ACTION)||!--wait){
      /* The keeper reads a repeated angled serve and sends it back. */
      dx=5;dy=dir?dir*4:((score+shields)&1?3:-3);
      anticipate=dir && dir==lastServe;
      lastServe=dir;chime(notes[14],6);
    }
    return;
  }
  int target=dx>0?py:116;
  int reach=x<172?1:anticipate?4:2;
  cpu=clamp(cpu+clamp(target-cpu,-reach,reach),50,182);
  for(int i=4;i>0;i--){trailX[i]=trailX[i-1];trailY[i]=trailY[i-1];}
  trailX[0]=x;trailY[0]=py;
  x+=dx;py+=dy;
  if(py<=36 || py>=196){
    py=clamp(py,36,196);dy=-dy;chime(notes[9],4);
  }
  if(dx<0 && x<=36 && x>=30 && mag(py-lane)<=21){
    x=37;dx=(pad&ACTION)?7:4;
    dy=clamp(((py-lane)>>2)+dir*2,-5,5);chime(notes[16],7);
  }
  if(dx>0 && x>=284 && x<=290 && mag(py-cpu)<=21){
    x=283;dx=-4;anticipate=0;
    dy=clamp(((py-cpu)>>2)+((elapsed&32)?2:-2),-4,4);
    chime(notes[12],7);
  }
  if(x<8 || x>311){
    if(x<8){shields++;chime(0x7100,18);}
    else{score++;chime(notes[18],18);}
    if(score==5)mode=WIN;
    else if(shields==5)mode=LOSS;
    else serve();
  }
}
static void backdrop(void){
  rect(0,0,320,224,RGB(2,3,12));
  for(int i=0;i<320;i+=5){
    int c=random8()&1?ACCENT:CHERRY;
    rect(i,22-(random8()&15),3,3,c);
    rect(i,202+(random8()&15),3,3,c);
  }
  rect(5,28,310,177,ACCENT);rect(7,30,306,173,WHITE);
  for(int i=8;i<312;i++)
    rect(i,33,1,167,((i>>4)&1)?RGB(18,25,31):RGB(19,26,31));
  for(int i=0;i<2;i++){
    int a=i?304:16,c=i?CHERRY:ACCENT;
    disc(a,116,36,c);disc(a,116,33,RGB(12,21,31));
    rect(i?308:6,33,6,167,INDIGO);rect(i?306:12,80,2,73,c);
    rect(i?229:88,33,3,167,RGB(10,19,29));
    for(int y=68;y<=164;y+=96){
      int cx=i?252:68;
      disc(cx,y,16,RGB(29,17,22));disc(cx,y,14,RGB(19,26,31));disc(cx,y,3,CHERRY);
    }
  }
  rect(159,33,3,167,RGB(28,14,21));
  disc(160,116,35,WHITE);disc(160,116,32,RGB(14,21,30));
  disc(160,116,24,WHITE);disc(160,116,22,RGB(15,22,31));
  disc(160,116,6,WHITE);
}
static void paddle(int cx,int cy,int color){
  box(cx+1,cy-15,7,36,RGB(10,17,25));
  box(cx,cy-18,7,36,INDIGO);box(cx,cy-16,5,32,color);
  box(cx-2,cy-15,1,29,WHITE);box(cx,cy-4,5,8,INDIGO);
  box(cx,cy-1,3,2,WHITE);
}
static void render(void){
  paddle(25,lane,ACCENT);paddle(295,cpu,CHERRY);
  if(dx)for(int i=4;i>=0;i--)
    box(trailX[i],trailY[i]-2,5-i,5,dx>0?ACCENT:RGB(31,14,21));
  box(x,py-4,5,9,INDIGO);box(x,py-2,3,3,WHITE);
  if(mode==PLAY){
    panel(160,3,86,21,WHITE);
    text(92,9,"BLUE");glyph(132,9,score);
    text(176,9,"RED");glyph(216,9,shields);
    if(!dx){box(160,77,36,15,INDIGO);center(80,"A SERVE");}
    panel(160,202,62,19,ACCENT);center(207,"FIRST TO FIVE");
  }
}

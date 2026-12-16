/* Comet Patrol. Deflect the drifting comets before they hit the colony.
 * Hold Cross for a burst every nine ticks. Destroy twelve to win. */
#define TEMPO 11
#define KEY 0
#include "arcade.h"

typedef struct { int x,y; } Dot;
static Dot shot[6], rock[4];
static int pilot,hp,score,cool,hit,spawn;
static void launch(int i) {
  int lane=spawn++*73%269;
  rock[i]=(Dot){25+lane,-10};
}
static void reset(void) {
  hp=3; pilot=160; score=cool=hit=spawn=0;
  for(int i=0;i<6;i++) shot[i].y=-20;
  for(int i=0;i<4;i++) rock[i]=(Dot){160+(i==1?-75:i==2?103:i==3?-110:0),110-i*36};
}
static void update(void) {
  if(!age) return;
  pilot=clamp(pilot+4*axis(held,LEFT,RIGHT),14,306);
  if(cool) cool--;
  if(hit) hit--;
  for(int i=0;i<6;i++) {
    Dot *p=shot+i;
    if(p->y<0 && !cool && (held&CROSS)){ *p=(Dot){pilot,182}; cool=9; }
    if(p->y>=0) p->y-=6;
  }
  for(int i=0;i<4;i++) {
    Dot *p=rock+i;
    if(age%2 || score>=8) p->y++;
    if((age+i*7)%6==0) p->x+=sine[(age/12+i*4)&15]/128;
    p->x=clamp(p->x,12,308);
    for(int j=0;j<6;j++) if(shot[j].y>=18 && ab(p->x-shot[j].x)<14 && ab(p->y-shot[j].y)<14){
      shot[j].y=-20; cue(1,p->x); launch(i);
      if(++score==12){ result=1; return; }
      break;
    }
    if(p->y>=202){
      hit=12; cue(0,p->x); launch(i);
      if(!--hp){ result=-1; return; }
    }
  }
}
static void paint(void) {
  gradient(0,0,320,220,INK,RGB(50,22,102));
  disk(255,73,44,RGB(137,62,122));disk(265,68,41,NAVY);
  stars(2,112);
  for(int i=0;i<4;i++){
    int x=rock[i].x,y=rock[i].y;
    shaded(pixel(x-11,y),pixel(x+11,y),pixel(x-10,y-43),GOLD,PINK,NAVY);
    disk(x,y,11,RGB(219,69,80)); disk(x-1,y-1,9,GOLD);
    disk(x-3,y-3,5,WHITE);disk(x+3,y+3,3,PINK);
  }
  for(int i=0;i<6;i++) if(shot[i].y>0) {
    rect(shot[i].x-2,shot[i].y,5,12,BLUE);
    rect(shot[i].x-1,shot[i].y,3,8,ICE);
  }
  for(int side=-1;side<=1;side+=2){
    int x=pilot+side*15;
    shaded(pixel(pilot,181),pixel(x,203),pixel(pilot,198),WHITE,BLUE,ICE);
    rect(x-2,193,5,11,LILAC);rect(x-2,193,5,3,PINK);
  }
  rect(pilot-3,196,7,11+tick%6,PINK);rect(pilot-1,197,3,8,GOLD);
  jewel(pilot,190,8,ICE);
  rect(0,215,320,4,hit?PINK:ICE);
  banner("COMET PATROL","HOLD CROSS   BREAK 12");
  number(8,4,score,GOLD);
  for(int i=0;i<hp;i++) jewel(282+i*13,9,6,PINK);
  STATE[1]=pilot; STATE[2]=score; STATE[3]=hp; STATE[6]=cool;
}

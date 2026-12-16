/* Ember Peak. Collect five sparks across the floating islands and return
 * to the beacon. X is in pixels, y is in half pixels at the runner's feet. */
#define TEMPO 14
#define KEY 1
#include "arcade.h"

static const int ledge[][3]={
  {0,194,65},{78,157,45},{140,124,42},{200,91,41},{258,57,62}
};
static const int spark[][2]={{48,183},{99,146},{159,113},{220,80},{282,46}};
static int x,y,vy,ground,lives,mask,count,grace;
static void spawn(void){ x=20; y=388; vy=0; ground=1; grace=5; }
static void reset(void){ spawn(); lives=3; mask=count=0; }
static void update(void) {
  x=clamp(x+2*axis(held,LEFT,RIGHT),5,314);
  if(ground) grace=5;
  else if(grace) grace--;
  if((tap&CROSS) && grace){ vy=-17; grace=0; cue(1,x); }
  int last=y;
  y+=++vy; ground=0;
  for(int i=0;i<5;i++) {
    const int *p=ledge[i];
    if(x>=p[0]-3 && x<p[0]+p[2]+3 && last<=p[1]*2 && y>=p[1]*2) {
      ground=1; y=p[1]*2; vy=0;
    }
    if(!(mask&(1<<i)) && ab(x-spark[i][0])<10 && ab(y/2-8-spark[i][1])<12) {
      mask|=1<<i; count++; cue(1,x);
    }
  }
  if(y>458){ cue(0,x); if(--lives) spawn(); else result=-1; }
  if(count==5 && x<=24 && ground && y==388){ result=1; cue(1,x); }
}
static void paint(void) {
  gradient(0,0,320,220,RGB(27,17,99),RGB(251,133,104));
  stars(0,43);
  disk(67,81,32,RGB(255,178,112)); disk(67,81,29,RGB(255,236,164));
  for(int i=0;i<9;i++) {
    int a=i*45-32-x/18,h=102+(i*179%58);
    Point peak=pixel(a+32,h);
    shaded(peak,pixel(a-47,220),pixel(a+32,220),LILAC,BLUE,NAVY);
    shaded(peak,pixel(a+32,220),pixel(a+112,220),BLUE,NAVY,INK);
  }
  for(int i=0;i<5;i++) {
    int a=ledge[i][0],b=ledge[i][1],w=ledge[i][2];
    for(int j=0;j<w-5;j+=6) {
      int n=9+(j*121+i*13)%15;
      gradient(a+j,b,6,n,BLUE,NAVY);
      rect(a+j,b+5,1,n-6,LILAC);
    }
    rect(a-1,b-1,w+2,4,MINT); rect(a,b+3,w,2,WHITE);
    if(!(mask&(1<<i))) {
      int z=spark[i][1]+sine[(tick/4+i)&15]/125;
      jewel(spark[i][0],z,7,GOLD);
      glint(spark[i][0]+5,z-6,tick/12%3,WHITE);
    }
  }
  rect(10,162,2,32,WHITE); rect(12,162,16,9,count==5?ICE:PINK);
  int b=y/2, stride=ground&&axis(held,LEFT,RIGHT)?tick/4%2*3:1;
  rect(x-6,b-4,4,4,INK);rect(x+1+stride,b-4,4,4,INK);
  rect(x-5,b-12,11,9,PINK); rect(x-5,b-12,3,8,GOLD);
  rect(x-6,b-20,13,10,WHITE);rect(x-3,b-18,11,6,NAVY);
  rect(x+3,b-17,3,3,ICE);rect(x-12,b-11,9,3,PINK);
  for(int i=0;i<20;i++) glint(i*17,218-((tick+i*13)%15),2,GOLD);
  banner("EMBER PEAK",count==5?"RETURN TO FLAG":"CROSS JUMP   GET FIVE");
  number(8,4,count,GOLD);
  for(int i=0;i<lives;i++) jewel(282+i*13,9,5,PINK);
  STATE[1]=x; STATE[2]=count; STATE[3]=lives; STATE[6]=y/2;
}

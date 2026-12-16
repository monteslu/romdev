/* AURORA WING. Sweep across the formation with sustained laser fire.
 * Intercept each drone before it shoots. Escapes and hits cost armor. */
#define NAME "AURORA WING"
#define GOAL "INTERCEPT 15 DRONES"
#define CONTROLS "DPAD MOVE   HOLD A FIRE"
#define ACCENT RGB(8,28,30)
#define TEMPO 8
static const unsigned char melody[]={7,14,11,9,7,14,11,0,8,15,12,10,8,13,10,0};
#include "arcade.h"

struct point {int x,y;};
struct drone {int base,age;};
static struct drone fleet[4];
static struct point laser[6],bomb[4];
static int reload,next,burst,bx,by,invincible;
static int drift(struct drone *d){return d->base+(wave(d->age)>>1);}
static void reset(void){
  x=160;lane=192;shields=3;
  reload=next=burst=invincible=0;
  for(int i=0;i<4;i++)fleet[i].age=bomb[i].y=0;
  for(int i=0;i<6;i++)laser[i].y=0;
}
static void hit(void){
  if(shields)shields--;
  invincible=35;chime(0x6c80,14);
}
static void update(void){
  static const int formation[]={160,88,160,232,160,88,160,232};
  x=clamp(x+3*(!!(pad&RIGHT)-!!(pad&LEFT)),18,301);
  lane=clamp(lane+3*(!!(pad&DOWN)-!!(pad&UP)),116,198);
  if(invincible)invincible--;
  if(burst)burst--;
  if(reload)reload--;
  if((pad&ACTION) && !reload){
    for(int j=0;j<6;j++)if(!laser[j].y){
      laser[j].x=x;laser[j].y=lane-12;reload=8;
      if(!effect)chime(notes[16],2);
      break;
    }
  }
  for(int j=0;j<6;j++)if(laser[j].y){
    laser[j].y-=7;
    if(laser[j].y<8)laser[j].y=0;
  }
  if((elapsed&63)==1){
    struct drone *d=&fleet[next&3];
    d->base=formation[next&7];d->age=1;next++;
  }
  for(int i=0;i<4;i++){
    struct point *b=bomb+i;
    if(b->y){
      b->y+=3;
      if(!invincible && mag(x-b->x)<12 && mag(lane-b->y)<12){
        hit();b->y=0;
      }
      if(b->y>223)b->y=0;
    }
    struct drone *d=fleet+i;
    if(!d->age)continue;
    int cx=drift(d),cy=16+d->age++;
    if(d->age==66){b->x=cx;b->y=cy;}
    for(int j=0;j<6;j++)if(laser[j].y && mag(laser[j].x-cx)<15 && mag(laser[j].y-cy)<13){
      d->age=laser[j].y=0;score++;
      burst=13;bx=cx;by=cy;chime(notes[8],9);
      break;
    }
    if(d->age && (cy>218 || (!invincible && mag(x-cx)<19 && mag(lane-cy)<16))){
      hit();d->age=0;
    }
  }
  if(!shields)mode=LOSS;
  else if(score>=15)mode=WIN;
}
static void backdrop(void){
  for(int i=0;i<224;i++)rect(0,i,320,1,RGB(2+(i>>6),2,9+(i>>5)));
  for(int i=0;i<320;i++){
    int h=70+wave(i>>1)+(wave(i+9)>>1);
    for(int k=0;k<10;k++)
      paint(i,h-k*4,1,4,RGB(4,17-k,21-k));
  }
  for(int i=0;i<150;i++)paint(26+random8(),random8(),1,1,ICE);
  disc(262,163,74,ACCENT);disc(265,168,74,RGB(11,13,25));
  disc(276,183,81,RGB(6,6,17));
  for(int i=0;i<320;i++){
    int h=200+wave(i)+wave(i*3);
    paint(i,h,1,64,RGB(2,2,7));
  }
}
static void drone(int a,int b){
  quad(a,b-8,14,a,b+10,5,RGB(11,2,9));
  quad(a,b-9,15,a,b+3,8,CHERRY);
  quad(a,b-10,10,a,b+5,0,INDIGO);
  box(a,b-4,4,4,GOLD);box(a,b-4,2,2,WHITE);
  box(a-12,b-10,3,3,RGB(31,14,18));box(a+12,b-10,3,3,RGB(31,14,18));
}
static void render(void){
  for(int i=0;i<24;i++)
    box(20+((i*97)&255),(i*47+(1+(i&1))*tick)&255,0,2+(i&3),ICE);
  if(mode==TITLE)for(int i=-1;i<=1;i++)drone(160+62*i,60+mag(i)*24+(wave(tick)>>2));
  for(int i=0;i<4;i++){
    if(fleet[i].age)drone(drift(fleet+i),16+fleet[i].age);
    if(bomb[i].y)gem(bomb[i].x,bomb[i].y,6,1);
  }
  for(int j=0;j<6;j++)if(laser[j].y){
    box(laser[j].x,laser[j].y-6,2,13,ACCENT);
    box(laser[j].x,laser[j].y-5,1,9,WHITE);
  }
  if(burst){
    int r=16-burst;
    for(int d=-1;d<=1;d+=2){
      gem(bx+d*r,by-r,burst>>1,0);gem(bx+d*r,by+r,burst>>1,0);
    }
  }
  if(mode!=PLAY || !invincible || (tick&4)){
    int y=mode!=PLAY?135:lane;
    for(int i=-1;i<=1;i+=2){
      quad(x+i*7,y+5,4,x+i*7,y+17+(tick&3),0,ACCENT);
      quad(x+i*4,y-4,4,x+i*12,y+8,7,RGB(10,12,30));
      box(x+i*15,y+2,2,5,GOLD);
    }
    quad(x,y-17,0,x,y+9,9,WHITE);
    quad(x,y-8,1,x,y+3,4,INDIGO);box(x,y-3,2,2,ACCENT);
  }
  if(mode==PLAY){
    panel(51,3,44,21,ACCENT);text(18,9,"HITS");number(64,9,score);
    for(int i=0;i<shields;i++)gem(301-18*i,14,6,0);
  }
}

/* Ion Garden. Turn all sixteen nodes on. Each touch flips its row and
 * column neighbors. The three puzzles are scrambled from solved boards. */
#define TEMPO 18
#define KEY 2
#include "arcade.h"

static int cursor,board,moves,stage;
static int cross(int c) {
  int bits=1<<c;
  if(c%4>0) bits|=1<<(c-1);
  if(c%4<3) bits|=1<<(c+1);
  if(c>=4) bits|=1<<(c-4);
  if(c<12) bits|=1<<(c+4);
  return bits;
}
static void startBoard(void) {
  static const int pattern[]={0x0021,0x1082,0x8241};
  cursor=0; moves=10; board=65535;
  for(int i=0;i<16;i++) if(pattern[stage]&(1<<i)) board^=cross(i);
}
static void reset(void){ stage=0; startBoard(); }
static void update(void) {
  int col=(cursor+axis(tap,LEFT,RIGHT)+4)%4;
  cursor=(cursor/4*4+4*axis(tap,UP,DOWN)+col+16)%16;
  if(tap&CROSS){
    board^=cross(cursor); moves--; cue(1,70+cursor%4*54);
    if(board==65535){
      if(++stage==3) result=1;
      else startBoard();
    } else if(!moves){ result=-1; cue(0,160); }
  }
}
static void paint(void) {
  gradient(0,0,320,220,NAVY,RGB(47,25,86)); stars(0,68);
  for(int i=0;i<12;i++) {
    int y=28+i*16;
    rect(0,y,56,1,BLUE); rect(264,y,56,1,BLUE);
    glint((tick/2+i*31)%54,y,2,LILAC);
    glint(319-(tick/2+i*31)%54,y,2,ICE);
  }
  rect(61,21,198,197,INK);
  for(int c=0;c<16;c++) {
    int x=65+48*(c%4),y=24+48*(c/4),live=board&(1<<c);
    if(cursor==c) rect(x-2,y-2,48,48,tick%36<18?WHITE:GOLD);
    gradient(x,y,44,44,live?MINT:RGB(81,65,140),live?BLUE:NAVY);
    rect(x+1,y+1,42,2,live?WHITE:LILAC);
    disk(x+22,y+22,14,INK);
    jewel(x+22,y+22,live?11:6,live?ICE:LILAC);
    if(cross(cursor)&(1<<c)) rect(x+18,y+39,8,2,GOLD);
  }
  banner("ION GARDEN","CROSS FLIP   LIGHT ALL");
  number(8,4,clamp(stage+1,1,3),GOLD);number(295,4,moves,ICE);
  STATE[1]=cursor; STATE[2]=stage; STATE[3]=moves; STATE[6]=board;
}

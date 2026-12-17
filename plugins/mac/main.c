// Night Signal — arrows move, space fires. Protect the observatory.
// All moving ink is XOR so the night sky survives a passing comet.
typedef unsigned char B;
typedef unsigned short U;
typedef unsigned long L;
extern L ticks(void);
extern void keys(B *map);
extern void chime(void);
#define screen (*(volatile B * volatile *)0x824)
static void dot(int x,int y){
  if((U)x<640&&(U)y<480)screen[(L)(U)y*80+(x>>3)]^=128>>(x&7);
}
static void bar(int x,int y,int w){
  // XOR a horizontal span one byte at a time.
  if((U)y>=480||x<0||x+w>640||w<=0)return;
  volatile B *row=screen+(L)(U)y*80+(x>>3);
  int n=(x&7)+w;
  B mask=255>>(x&7);
  while(n>8){ *row++^=mask; mask=255; n-=8; }
  *row^=mask&(255<<(8-n));
}
static void disc(int x,int y,int r){
  for(int i=-r;i<=r;i++){
    int w=0;
    while(w*w+i*i<=r*r)w++;
    bar(x-w+1,y+i,2*w-1);
  }
}
static U rand16(U *s){return *s=*s*25173u+13849u;}
static void sky(void){
  volatile L *surface=(volatile L *)screen;
  for(int i=0;i<9600;i++)surface[i]=0xffffffffUL;
  U seed=293;
  for(int i=0;i<195;i++){
    int x=12+(rand16(&seed)%615),y=48+(rand16(&seed)%312);
    if(x>414&&x<565&&y<220)continue;
    int w=i<14?3:i<54?1:0;
    bar(x-w,y,2*w+1);
    for(int j=1;j<=w;j++){dot(x,y+j);dot(x,y-j);}
  }
  // A crescent behind the telescope and two uneven mountain ridges.
  for(int y=-63;y<=63;y++)for(int x=-63;x<=63;x++){
    if(x*x+y*y<=3969&&(x+25)*(x+25)+(y+16)*(y+16)>3481)
      dot(x+499,y+140);
  }
  int ridge=320;
  for(int x=0;x<640;x++){
    int goal=x<130?310+x/2:x<305?373-(x-130)/5:x<470?338+(x-305)/3:393-(x-470)/2;
    ridge+=(goal>ridge)-(goal<ridge)+(int)(rand16(&seed)>>14)-1;
    dot(x,ridge);
    int h=6+(rand16(&seed)>>12);
    for(int i=1;i<h;i++)if((rand16(&seed)>>11)>i+9)dot(x,ridge+i);
  }
  disc(104,390,39);
  for(int i=0;i<39;i++)bar(65,391+i,79);
  for(int i=0;i<44;i++)bar(115+i,367-i,14);
  for(int i=0;i<40;i++)bar(101,351+i,7);
  for(int i=0;i<3;i++)bar(8,431+i,624);
  bar(8,36,624);bar(8,462,624);
}
static void ship(int x,int fire){
  for(int j=0;j<19;j++)bar(x-j,397+j,j*2+1);
  for(int j=0;j<8;j++)bar(x-j,409+j,2*j+1);
  if(fire)for(int i=-4;i<=4;i+=4)bar(x+i,420,2);
}
static void meteor(int x,int y){
  disc(x,y,10);disc(x-2,y,6);
  for(int i=0;i<21;i++)bar(x+5+i/3,y-8-i,2);
  for(int i=0;i<12;i++)dot(x+i/2,y-14-i);
}
static void bolt(int x,int y){if(y)for(int i=0;i<11;i++)bar(x-1,y+i,3);}
static void hud(int score,int lives){
  for(int i=0;i<7;i++){disc(23+23*i,18,7);if(i>=score)disc(23+23*i,18,5);}
  for(int i=0;i<lives;i++)for(int j=0;j<10;j++)bar(564+i*25-j,13+j,2*j+1);
}
int main(void){
  // This starter needs the preview's monochrome NuBus screen and scratch RAM.
  if((L)screen!=0xf9900000UL)return 0;
  volatile U *state=(void *)0x20000;
  for(;;){
    U seed=91;
    int x=320,ex=320,ey=80,sx=0,sy=0,score=0,lives=3,fire=0,running=0;
    B key[16];
    sky();hud(score,lives);ship(x,0);meteor(ex,ey);
    L last=ticks();
    for(;;){
      L now=ticks();if(now==last)continue;last=now;
      keys(key);
      int left=key[15]&8,right=key[15]&16,shoot=key[6]&2;
      if(key[6]&32)return 0;
      if(!lives||score==7){
        if(shoot&&!fire)break;
      }else if(running||left||right||shoot){
        running=1;
        ship(x,fire);meteor(ex,ey);bolt(sx,sy);
        if(left&&x>24)x-=4;
        if(right&&x<616)x+=4;
        if(!sy&&shoot){sx=x;sy=389;}
        if(sy){sy-=7;if(sy<44)sy=0;}
        ey+=2;
        int hit=sy&&sy<=ey+10&&sy>=ey-20&&sx>=ex-11&&sx<=ex+11;
        if(hit||ey>=397){
          hud(score,lives);
          if(hit)score++;else lives--;
          hud(score,lives);
          chime();ey=80;sy=0;ex=64+(rand16(&seed)>>7);
          if(!lives||score==7){
            for(int j=0;j<40;j++){
              bar(290+j,210+j,4);
              bar(329-j,210+j,4);
            }
            if(score==7)disc(310,230,33);
          }
        }
        ship(x,shoot);meteor(ex,ey);bolt(sx,sy);
      }
      fire=shoot;
      state[1]=x;state[2]=ey;state[3]=score;state[4]=lives;state[5]=ex;
      state[0]=0x4d43;
    }
  }
}

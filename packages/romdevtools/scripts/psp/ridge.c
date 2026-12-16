// Azure Ridge. Each GE list draws the whole scene from vertices and textures.
typedef unsigned int U;
typedef struct { unsigned stamp,buttons; unsigned char rest[8]; } Pad;
extern int set_mode(int,int,int), set_buffer(void *,int,int,int), wait_vblank(void);
extern int peek(Pad *,int), reserve(int,int,int), output(int,int,int,const short *);
extern int ge_submit(const U *,U,int,U), ge_sync(int);
#define RGB(r,g,b) (0xff000000u|((b)<<16)|((g)<<8)|(r))
#define ALIGNED __attribute__((aligned(64)))
typedef struct { unsigned short u,v; U color; short x,y,z,pad; } Vertex;
static Vertex vertices[19998] ALIGNED;
static U list[8192] ALIGNED;
static U road[64][64] ALIGNED;
static Vertex *next,*first;
static U *cursor;
// Command byte + 24-bit argument. Floating registers take the top 24 IEEE bits.
static void cmd(U op,U arg){*cursor++=(op<<24)|(arg&0xffffff);}
static void fcmd(U op,float f){ union{float f;U u;}v={f};cmd(op,v.u>>8); }
static void batch(void){
  if(next==first)return;
  // BASE, VADDR, then PRIM (type 3, independent triangles).
  cmd(0x10,((U)first>>8)&0xf0000);
  cmd(1,(U)first);
  cmd(4,(3<<16)|(next-first));
  first=next;
}
static void start(void){
  cursor=list; next=first=vertices;
  // 8888 framebuffer at 0x04000000, 512-pixel stride.
  cmd(0x9c,0);cmd(0x9d,0x40200);cmd(0xd2,3);
  cmd(0x9e,0x110000);cmd(0x9f,0x40200);
  cmd(0x15,0);cmd(0x16,(271<<10)|479);
  cmd(0xd4,0);cmd(0xd5,(271<<10)|479);
  cmd(0xd6,0);cmd(0xd7,65535);cmd(0xe7,1);
  cmd(0x1d,0);cmd(0x50,1);cmd(0x23,0);
  fcmd(0x42,240);fcmd(0x43,-136);fcmd(0x44,32767);
  fcmd(0x45,2048);fcmd(0x46,2048);fcmd(0x47,32767);
  cmd(0x4c,(2048-240)*16);cmd(0x4d,(2048-136)*16);
  // Identity world and view transforms.
  for(U op=0x3a;op<=0x3c;op+=2){
    cmd(op,0);
    for(int i=0;i<12;i++)fcmd(op+1,i==0||i==4||i==8?1:0);
  }
  // Projection: clip.w = z, screen x = 240 + 240*x/z, y = 100 - 240*y/z.
  static const float projection[16]={1,0,0,0, 0,1.764706f,0,0, 0,0.264706f,0.5f,1, 0,0,0,0};
  cmd(0x3e,0);
  for(int i=0;i<16;i++)fcmd(0x3f,projection[i]);
  cmd(0x12,0x11e); // UV16, ABGR8888, XYZ16; normal 3D transform.
}
static void texture(U *image){
  batch();cmd(0x1e,image!=0);
  if(!image)return;
  // Linear 64x64 ABGR texture, nearest filter and clamp in both axes.
  cmd(0xa0,(U)image);cmd(0xa8,(((U)image>>8)&0xf0000)|64);
  cmd(0xb8,0x606);cmd(0xc3,3);cmd(0xc6,0);cmd(0xc7,0x101);
  cmd(0xc9,0);fcmd(0x48,1);fcmd(0x49,1);cmd(0xcb,0);
}
static void point(int x,int y,int z,int u,int v,U color){
  if(next==vertices+19998)return; // Preserve complete triangles on overflow.
  next->x=x;next->y=y;next->z=z;next->u=u;next->v=v;next->color=color;next++;
}
static void end(void){
  // FINISH + END. Wait for the GE before recycling either buffer.
  batch();cmd(15,0);cmd(12,0);
  ge_submit(list,0,-1,0);ge_sync(0);
}
#define WHITE RGB(255,255,255)
#define NAVY RGB(18,24,56)
#define GOLD RGB(255,205,62)
#define MINT RGB(72,255,215)
#define RED RGB(249,34,59)
#define FLOOR -170
#define LENGTH 54000
#define LIMIT 780
typedef U Color;
static int speed,car,distance,timer,damage,bend,started,boost,fuel;
static int rivals[3],passFlash,passes;
static short engine[2048] ALIGNED;
static int channel;

static void triangle(int x,int y,int a,int b,int p,int q,U c){
  point(x-240,100-y,240,0,0,c);point(a-240,100-b,240,0,0,c);point(p-240,100-q,240,0,0,c);
}
// A horizontal slice with varying depth, height, width and lighting.
static void strip(int x,int y,int z,int w,int X,int Y,int Z,int W,U c,U d){
  point(x-w,y,z,0,0,c);point(x+w,y,z,32767,0,c);point(X+W,Y,Z,32767,32767,d);
  point(x-w,y,z,0,0,c);point(X+W,Y,Z,32767,32767,d);point(X-W,Y,Z,0,32767,d);
}
static void gradient(int x,int y,int w,int h,U c,U d){
  x-=240; y=100-y;
  point(x,y,240,0,0,c);point(x+w,y,240,0,0,c);point(x,y-h,240,0,0,d);
  point(x+w,y,240,0,0,c);point(x+w,y-h,240,0,0,d);point(x,y-h,240,0,0,d);
}
static void rect(int x,int y,int w,int h,U c){
  gradient(x,y,w,h,c,c);
}
static const unsigned char font[][7]={
  {14,17,19,21,25,17,14},{4,12,4,4,4,4,14},{14,17,1,2,4,8,31},
  {30,1,1,14,1,1,30},{2,6,10,18,31,2,2},{31,16,16,30,1,1,30},
  {14,16,16,30,17,17,14},{31,1,2,4,8,8,8},{14,17,17,14,17,17,14},
  {14,17,17,15,1,1,14},
  {14,17,17,31,17,17,17},{30,17,17,30,17,17,30},{15,16,16,16,16,16,15},
  {30,17,17,17,17,17,30},{31,16,16,30,16,16,31},{31,16,16,30,16,16,16},
  {15,16,16,23,17,17,15},{17,17,17,31,17,17,17},{14,4,4,4,4,4,14},
  {7,2,2,2,18,18,12},{17,18,20,24,20,18,17},{16,16,16,16,16,16,31},
  {17,27,21,21,17,17,17},{17,25,25,21,19,19,17},{14,17,17,17,17,17,14},
  {30,17,17,30,16,16,16},{14,17,17,17,21,18,13},{30,17,17,30,20,18,17},
  {15,16,16,14,1,1,30},{31,4,4,4,4,4,4},{17,17,17,17,17,17,14},
  {17,17,17,17,17,10,4},{17,17,17,21,21,27,17},{17,17,10,4,10,17,17},
  {17,17,10,4,4,4,4},{31,1,2,4,8,16,31}
};
static void glyph(int x,int y,int code,int scale,Color c) {
  for(int j=0;j<7;j++) for(int i=0;i<5;){
    int start=i++;
    if(!(font[code][j]&(16>>start)))continue;
    while(i<5&&(font[code][j]&(16>>i)))i++;
    rect(x+start*scale,y+j*scale,(i-start)*scale,scale,c);
  }
}
static void text(int x,int y,const char *str,int scale,Color c) {
  for (;*str;str++,x+=6*scale)
    if(*str!=' ') glyph(x,y,*str-'A'+10,scale,c);
}
static void number(int x,int y,int value,int n,int scale,Color c) {
  for(int i=n-1;i>=0;i--,value/=10) glyph(x+i*6*scale,y,value%10,scale,c);
}
static int wave(int i){ i&=255;return (i<128?i:255-i)-64; }
static void sky(void){
  gradient(0,0,480,116,RGB(31,107,200),RGB(255,239,177));
  int sun=354-bend/4;
  for(int y=-20;y<=20;y++){
    int x=20;while(x*x+y*y>400)x--;
    rect(sun-x,59+y,2*x,1,RGB(255,248,199));
  }
  for(int i=-2;i<7;i++){
    int x=i*99-bend/2,y=34+(i*i%5)*9;
    triangle(x,y,x+28,y-4,x+80,y,WHITE);
    triangle(x+18,y,x+38,y-8,x+59,y,WHITE);
  }
  for(int i=-2;i<=7;i++){
    int x=i*87+24-bend/2,y=43+((i*i+3*i+4)*11%44);
    triangle(x-79,110,x,y,x+64,110,RGB(85,142,184));
    triangle(x+7,110,x,y,x+64,110,RGB(63,108,159));
    triangle(x-19,y+(110-y)/4,x,y,x+16,y+(110-y)/4,RGB(212,244,244));
  }
  for(int i=-2;i<10;i++){
    int x=i*68-bend,y=72+(i*i*13%27);
    triangle(x-64,114,x,y,x+68,114,RGB(29,88,122));
  }
  // A glacial lake fills the far end of the valley.
  gradient(0,106,480,166,RGB(130,218,163),RGB(26,130,107));
  gradient(0,106,480,14,RGB(46,145,197),RGB(114,226,221));
  for(int i=0;i<14;i++){
    int x=sun+wave(i*71)/2;
    rect(x,107+i%12,4+i,1,i&1?WHITE:RGB(255,229,148));
  }
}
static void asphalt(void){
  U seed=73;
  for(int y=0;y<64;y++)for(int x=0;x<64;x++){
    seed=seed*1664525u+1013904223u;
    int n=(seed>>29)+(x<12||x>=52?8:0);
    U c=RGB(47+n,55+n,76+n);
    if(x<4||x>=60)c=y<32?RED:WHITE;
    if(x==5||x==58||((x==22||x==41)&&y<30))c=WHITE;
    road[y][x]=c;
  }
}
static int center(int z){
  int a=z-320;
  return (a*a/2048)*bend/256-car/2;
}
static void track(void){
  // Sweep alternating grass bands behind the road for a stronger sense of speed.
  for(int z=6096-distance%384;z>=145;z-=384)
    strip(0,FLOOR,z,2*z,0,FLOOR,z+192,2*z+384,RGB(56,165,117),RGB(68,181,129));
  texture(&road[0][0]);
  int last=6096-distance%192;
  for(int z=last;z>=240;z-=192)
    strip(center(z-192),FLOOR,z-192,200,center(z),FLOOR,z,200,WHITE,WHITE);
  texture(0);
}
static void pine(int x,int z){
  strip(x,-170,z,10,x,-80,z,9,NAVY,NAVY);
  for(int j=0;j<3;j++){
    int w=96-17*j,y=-120+54*j;
    U c=j==0?RGB(11,69,84):j==1?RGB(17,114,111):RGB(30,166,136);
    strip(x,y,z,w,x,y+140,z,0,c,c);
    strip(x+w/2,y,z,w/2,x,y+140,z,0,RGB(10,83,96),c);
  }
}
static void panel(int x,int y,int z,int w,int h,U c){
  strip(x,y,z,w,x,y+h,z,w,c,c);
}
static void coupe(int x,int z,U paint,int steer){
  int y=FLOOR;
  int top=x+steer;
  U glass=RGB(95,192,227),black=RGB(12,13,34);
  strip(x,y,z-7,52,top,y,z+86,48,black,black);
  for(int i=-1;i<=1;i+=2){
    panel(x+35*i,y,z,10,24,black);
    panel(x+35*i,y,z,8,4,NAVY);
  }
  strip(x,y+10,z,44,top,y+24,z+95,39,paint,paint);
  strip(x,y+34,z,46,top,y+36,z+95,40,paint,paint);
  strip(x,y+10,z,43,x,y+34,z,46,paint,paint);
  strip(x,y+34,z+25,38,top,y+55,z+50,30,paint,paint);
  strip(x,y+36,z+25,34,top,y+53,z+50,27,NAVY,glass);
  strip(top,y+55,z+50,30,top,y+55,z+79,29,paint,WHITE);
  panel(x,y+10,z,43,5,black);
  panel(x,y+20,z,42,10,NAVY);
  for(int i=-1;i<=1;i+=2){
    panel(x+i*28,y+22,z,12,6,RGB(255,82,44));
    panel(x+i*33,y+24,z,5,3,RGB(255,248,170));
    panel(x+i*30,y+32,z,3,8,NAVY);
    panel(x+i*29,y+9,z,6,5,glass);
    panel(x+i*29,y+10,z,5,3,black);
  }
  panel(x,y+37,z,48,4,black);
  panel(x,y+41,z,48,2,paint);
  panel(x,y+17,z,10,8,WHITE);
  panel(x,y+19,z,7,4,glass);
}
static int lane(int i){return (i-1)*114;}
static void scene(int steer){
  start();texture(0);sky();track();
  for(int z=6100;z>100;z-=200){
    int p=z-distance%200;
    if(p>=220)for(int side=-1;side<=1;side+=2){
      int x=center(p)+side*219;
      panel(x,FLOOR,p,5,38,WHITE);panel(x,-141,p,5,10,RED);
      if(((z/200+side)&3)==0)pine(x+side*120,p);
      // Keep the chevrons fixed to world-space posts as the road scrolls.
      int turn=wave((distance+p)/48+64);
      if(((distance+p)/200)%3==0 && side*turn < -28){
        int sign=x+side*38;
        panel(sign,FLOOR,p,4,72,NAVY);
        panel(sign,-110,p,32,45,NAVY);
        panel(sign,-107,p,29,39,GOLD);
        for(int j=-2;j<=2;j++){
          int offset=(j<0?-j:j)*8-8;
          panel(sign+side*offset,-91+j*7,p,8,7,NAVY);
        }
      }
    }
    for(int i=0;i<3;i++){
      int depth=rivals[i];
      if(depth<=z&&depth>z-200)
        coupe(center(depth)+lane(i),depth,i==0?GOLD:i==1?MINT:RGB(112,123,255),0);
    }
  }
  coupe(car/2,300,(damage&4)?WHITE:RED,steer*9);
  if(boost)for(int side=-1;side<=1;side+=2)for(int i=0;i<7;i++){
    int d=117+(timer*9+i*49)%115;
    int y=102+d*(i+1)/13;
    triangle(240+side*d,y,240+side*(d+31),y+(i+1)*2,240+side*d,y+2,i&1?MINT:WHITE);
  }
  int cx=240+car*2/5;
  for(int side=-1;side<=1;side+=2){
    int x=cx+side*23;
    if(boost){
      triangle(x-4,229,x+4,229,x,242+timer%9,MINT);
      triangle(x-2,229,x+2,229,x,238+timer%6,WHITE);
    }
    if(damage)for(int j=0;j<8;j++){
      int u=x+side*((timer*7+j*13)%45),v=197+((timer*3+j*23)%48);
      triangle(u,v,u+5*side,v+3,u+side,v+3,j&1?GOLD:WHITE);
    }
  }
}
static void hud(void){
  rect(10,10,118,26,NAVY);rect(10,10,4,26,MINT);
  text(22,16,"TIME",2,WHITE);number(79,16,(LIMIT-timer+59)/60,2,2,GOLD);
  rect(350,10,120,26,NAVY);rect(466,10,4,26,RED);
  number(362,16,speed*2,3,2,WHITE);text(411,16,"KMH",2,MINT);
  rect(166,10,148,26,NAVY);
  text(174,16,"NOS",2,boost?GOLD:MINT);
  rect(215,17,90,12,RGB(58,72,105));rect(215,17,fuel/2,12,boost?GOLD:MINT);
  rect(12,253,456,9,NAVY);rect(15,256,distance*450/LENGTH,3,MINT);
  if(started){
    rect(10,40,96,15,NAVY);
    text(16,44,"CLEAN PASS",1,passFlash?GOLD:MINT);
    number(85,44,passes,2,1,WHITE);
    if(passFlash && timer<LIMIT && distance<LENGTH){
      rect(183,42,114,15,NAVY);
      text(192,46,"BOOST RECHARGED",1,GOLD);
    }
  }
  if(!started||distance>=LENGTH||timer>=LIMIT){
    rect(120,54,240,64,NAVY);
    rect(120,114,240,4,MINT);
    if(!started){
      text(143,62,"AZURE RIDGE",3,WHITE);
      text(152,93,"CROSS TO LAUNCH",2,GOLD);
      rect(137,126,206,16,NAVY);
      text(166,130,"CIRCLE BOOST   DOWN BRAKE",1,MINT);
    }else{
      if(distance>=LENGTH){
        text(150,63,"FINISH",2,MINT);
        number(242,63,timer/60,2,2,WHITE);
        rect(266,75,2,2,WHITE);number(272,63,timer*100/60%100,2,2,WHITE);text(299,63,"S",2,WHITE);
      }else text(176,62,"TIME OUT",3,RED);
      text(158,93,"CROSS TO RETRY",2,GOLD);
    }
  }
}
static void motor(void){
  static U tick,phase;
  if(channel<0||tick++%3)return;
  for(int i=0;i<2048;i++){
    phase+=damage?96:105+speed*3;
    int v=(phase>>7)&511;
    if(v>255)v=511-v;
    int buzz=(phase>>6)&255;
    int sample=damage?((int)((phase*3347341u)>>24)-128)*50:(v-128)*16+(buzz-128)*6;
    int amp=i<96?i:i>1951?2047-i:96;
    engine[i]=sample*amp/96;
  }
  output(channel,24576,24576,engine);
}
static void reset(void){
  rivals[0]=1560;rivals[1]=2700;rivals[2]=930;
  boost=0;fuel=180;passes=passFlash=0;
  timer=car=damage=speed=distance=0;
}
void _start(void){
  set_mode(0,480,272);set_buffer((void*)0x04000000,512,3,0);
  channel=reserve(-1,2048,16);
  asphalt();reset();
  Pad pad={0};int prev=0;
  for(;;){
    wait_vblank();peek(&pad,1);
    int keys=pad.buttons,go=keys&0x4000,steer=0;
    if(!started||distance>=LENGTH||timer>=LIMIT){
      boost=0;
      if(go&&!prev){reset();started=1;}
    }else{
      timer++;
      steer=!!(keys&32)-!!(keys&128);
      if(damage)damage--;
      if(passFlash)passFlash--;
      boost=go&&(keys&8192)&&!(keys&64)&&fuel&&!damage;
      if(boost){
        fuel--;
        speed+=4;
        if(speed>130)speed=130;
      }else if(keys&64)speed-=4;
      else if(go&&speed<90)speed=speed>88?90:speed+2;
      else if(!go||speed>90)speed--;
      if(speed<0)speed=0;
      if(speed){
        car+=steer*6-bend*speed/1800;
        if(car>160||car<-160){
          if(speed>42)speed-=5;
          car=car>0?160:-160;
        }
      }
      distance+=speed;
      if(distance>LENGTH)distance=LENGTH;
      for(int i=0;i<3;i++){
        rivals[i]+=21+4*i-speed;
        if(rivals[i]>6000)rivals[i]=6000;
        if(!damage&&rivals[i]<403&&rivals[i]>200&&car-lane(i)<81&&lane(i)-car<81){
          damage=24;speed=18;rivals[i]=0;
        }
        if(rivals[i]<198){
          // A clean pass at racing speed returns half a second of nitro.
          if(!damage && speed>=70){
            passes++;
            if(fuel<180){fuel=fuel>150?180:fuel+30;passFlash=32;}
          }
          rivals[i]=4200+i*430;
        }
      }
    }
    prev=go;bend=wave(distance/48+64);
    scene(steer);hud();end();if(started)motor();
  }
}

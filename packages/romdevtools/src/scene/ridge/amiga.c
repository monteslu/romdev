// PAL A500, 4 interleaved planes. The CPU expands a new angle once.
// Agnus copies the scrolled viewport to the hidden page before each draw.
typedef unsigned char B;
typedef unsigned short U;
typedef unsigned long L;
#define REG(n) (*(volatile U *)(0xdff000+(n)))
#define PTR(n) (*(volatile L *)(0xdff000+(n)))
extern const B *const banks[32][2];
extern const B heights[],actors[];
extern const U spots[],cells[];
extern void expand(const B *);
static const U palette[]={0x112,0x146,0x179,0x3bc,0x9ee,0x132,0x164,0x282,0x5a3,0x8c4,0xbd6,0xef9,0xf72,0xc43,0xfd5,0xffe};
static const signed char wave[] __attribute__((aligned(2)))={
 0,26,48,64,79,89,98,103,104,98,90,81,68,54,36,18,
 0,-18,-36,-54,-68,-81,-90,-98,-104,-103,-98,-89,-79,-64,-48,-26};
static const int delta[]={32,33,1,-31,-32,-33,-1,31};
static const int arc[]={0,3,6,9,11,13,15,17,18,19,20,20,20,20,20,19,18,17,15,13,11,9,6,3};
static const U melody[]={532,447,355,398,474,355,316,355,532,447,355,266,299,355,398,447};
static U copper[2][22];
static B *page;
static U yaw,found,tick,frameNo,pos,from,walk,face,jump,volume;
static int startX,startY,fine;
static volatile U *const state=(void*)0x30000;
static void sync(void){
 while(((PTR(4)>>8)&511)>=250){}
 while(((PTR(4)>>8)&511)<250){}
}
static void init(void){
 REG(0x8e)=0x2c81;REG(0x90)=0xf4c1;
 REG(0x92)=0x30;REG(0x94)=0xd0;
 REG(0x104)=0;REG(0x108)=REG(0x10a)=126;
 for(int i=0;i<16;i++)REG(0x180+2*i)=palette[i];
 for(int p=0;p<2;p++){
   U *list=copper[p];
   for(int i=0;i<4;i++){
     list[i*4]=0xe0+4*i;list[i*4+1]=p+1;
     list[i*4+2]=0xe2+4*i;list[i*4+3]=42*i;
   }
   list[16]=0x102;list[18]=0x100;list[19]=0x4200;
   list[20]=0xffff;list[21]=0xfffe;
   PTR(0xa0+p*16)=(L)wave;REG(0xa4+p*16)=16;
   REG(0xa6+p*16)=500;REG(0xa8+p*16)=0;
 }
 REG(0x96)=0x8243;
}
static void blit(void){
 REG(0x40)=0x09f0;REG(0x42)=0;REG(0x44)=REG(0x46)=0xffff;
 REG(0x64)=8;REG(0x66)=0;
 PTR(0x50)=0x1002UL+(L)startY*200+(startX>>3);
 PTR(0x54)=(L)page;
 REG(0x58)=800*64+21;
 (void)REG(2);while(REG(2)&0x4000){}
}
// Aligned word pairs keep 68000 sprite drawing independent of color count.
static void gem(int x,int y){
 if(x<6||x>=330||y<6||y>=194)return;
 B *b=page+(L)(U)(y-5)*168+((x-5)>>4)*2;
 int shift=21-((x-5)&15);
 static const U rows[]={32,112,248,508,1022,2047,1022,508,248,112,32};
 for(int i=0;i<11;i++,b+=168){
   L m=(L)rows[i]<<shift,inside=(m<<1)&(m>>1);
   L shine=i<5?(inside&(m>>2)):0;
   *(L*)b=(*(L*)b&~m)|shine;
   *(L*)(b+42)=(*(L*)(b+42)&~m)|inside;
   *(L*)(b+84)=(*(L*)(b+84)&~m)|inside;
   *(L*)(b+126)=(*(L*)(b+126)&~m)|inside;
 }
}
static const B *point(U id){return banks[yaw][1]+cells[id];}
static int px(const B *p){return p[0]+((p[2]&128)<<1);}
static L mask(const B *p){return ((L)p[0]<<16)|((U)p[1]<<8)|p[2];}
static void draw(void){
 const B *p=point(pos),*q=point(from);
 int x=px(p)+((px(q)-px(p))*(int)walk>>3);
 int y=p[1]+(((int)q[1]-p[1])*(int)walk>>3);
 int left=x-160;
 if(left<0)left=0;if(left>64)left=64;
 startY=y-113;if(startY<0)startY=0;if(startY>56)startY=56;
 fine=(-left)&15;startX=left+fine-16;
 page=(B*)((frameNo&1)?0x20000L:0x10000L);
 blit();
 for(int i=0;i<7;i++){
   if(found&(1<<i))gem(26+13*i-fine,10+(found==127?((frameNo+i)&3):0));
   else{
#ifdef FOX_HOLLOW
     if(hidden(i))continue;
     const B *g=point(perch[i]);
     if(i>=3){
       int xx=px(g)-startX, yy=g[1]-startY-14+((frameNo>>2)&1);
       if(!(g[2]&2)){
         if(i==6){gem(xx,yy-6);gem(xx,yy+6);}
         if(i<6||area==2){gem(xx-5,yy-4);gem(xx+5,yy-4);gem(xx,yy);}
       }
       continue;
     }
#else
     const B *g=point(spots[i+1]);
#endif
     if(!(g[2]&2))gem(px(g)-startX,g[1]-startY-9+((frameNo>>3)&1));
   }
 }
#ifdef FOX_HOLLOW
 for(int i=0;i<hearts;i++)if(!shield||(tick&4))gem(280+13*i-fine,10);
 if(ended())for(int i=0;i<6;i++)gem(120+14*i,hearts?30+(tick>>3&1):170);
#endif
 x-=startX;y-=startY;
 int wet=!heights[pos]&&!jump;
 if(!(p[2]&1)){
   B *b=page+(L)(U)y*168+((x-8)>>4)*2;
   L shadow=(L)0x7ffe<<(16-((x-8)&15));
   *(L*)b&=~shadow;*(L*)(b+42)&=~shadow;
   *(L*)(b+84)|=shadow;*(L*)(b+126)&=~shadow;
 }
 int action=jump?2:(walk>1&&walk<7);
 const B *sprite=actors+(action*8+((face-((yaw+2)>>2))&7))*360;
 int lift=arc[jump]-(wet?8:0);
 for(int j=0;j<40;j++,sprite+=9){
   int rise=39-j+lift;
   if(rise<0||(rise<28&&((p[2]>>(rise>>2))&1)))continue;
   if((U)(y-rise)>=200)continue;
   int shift=8-((x-12)&7);
   L bits=mask(sprite)<<shift;
   if(!bits)continue;
   L fur=mask(sprite+3)<<shift,white=mask(sprite+6)<<shift;
   B *b=page+(L)(U)(y-rise)*168+((x-12)>>3);
   for(int k=0;k<4;k++,b++,bits<<=8,fur<<=8,white<<=8){
     B keep=~(bits>>24),lo=white>>24,hi=fur>>24;
     b[0]=(b[0]&keep)|lo;b[42]=(b[42]&keep)|lo;
     b[84]=(b[84]&keep)|hi;b[126]=(b[126]&keep)|hi;
   }
 }
 U *list=copper[frameNo&1];list[17]=fine*17;
 sync();PTR(0x80)=(L)list;REG(0x88)=0;REG(0x96)=0x8380;
 frameNo++;
}
static void sound(U period){REG(0xb6)=period;volume=40;}
int main(void){
 init();int previous=0;
#ifdef FOX_HOLLOW
 beginHollow();
#endif
 pos=from=spots[0];expand(banks[0][0]);
 for(;;){
   U joy=REG(12);
   int fire=!(*(volatile B*)0xbfe001&128);
   int left=!!(joy&512),right=!!(joy&2),up=left^!!(joy&256),down=right^!!(joy&1);
#ifdef FOX_HOLLOW
 if(ended()&&!(fire&&down))left=right=up=down=fire=0;
#endif
   if(jump)jump--;
   if(walk)walk--;
   if(fire&&(left||right)){
     yaw=(yaw+right-left)&31;
     expand(banks[yaw][0]);
   }else if(fire&&down){
#ifdef FOX_HOLLOW
     beginHollow();
#endif
     pos=from=spots[0];walk=found=face=jump=0;
     if(yaw){yaw=0;expand(banks[0][0]);}
   }else{
     if(fire&&!previous&&!jump){jump=23;sound(421);}
     if(!walk&&(left||right||up||down)){
       face=((right?2:left?6:up?4:0)+((yaw+2)>>2))&7;
       U next=pos+delta[face];
       if(next<1024&&heights[next]!=255){
         int dh=heights[next]-heights[pos];
         if(dh>=-40&&dh<(jump?40:15)){
           from=pos;pos=next;walk=8;
#ifndef FOX_HOLLOW
           for(int i=0;i<7;i++)if(spots[i+1]==pos&&!(found&(1<<i))){
             found|=1<<i;sound(300-i*14);
           }
#endif
         }
       }
     }
   }
#ifdef FOX_HOLLOW
   int event=hollow(pos,jump);
   found=loot;
   if(event)sound(event==2?800:300);
   if(event==3||(fire&&down))for(int i=1;i<12;i++){
     U c=palette[i];
     REG(0x180+2*i)=area==1?(c&15)|((c&240)<<4)|((c>>4)&240):area==2?(c&3840)|((c&15)<<4)|((c>>4)&15):c;
   }
#endif
   previous=fire;
   if(!(tick&15))REG(0xa6)=melody[(tick>>4)&15];
   REG(0xa8)=14-(tick&15)/2;REG(0xb8)=volume;if(volume)volume-=2;
   draw();
   state[0]=pos;state[1]=found;state[2]=yaw;state[3]=tick++;state[4]=walk;
   state[5]=jump;state[6]=joy;state[7]=fire;
 }
}

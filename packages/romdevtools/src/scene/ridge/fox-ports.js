// Keep the rules editable in the generated main.c, with no dependency on the host.
export function foxProject(options, project, pace, layout) {
  if (!options?.foxHollow) return project;
  project.sources["main.c"] =
    `
#define FOX_HOLLOW 1
// Fox Hollow. Each row gives three gems guarded by bats. The centre
// portal opens when all three are collected. Jump on the final guardian.
static const unsigned int den[]={569,372,267,486,683,788,730,267,683};
${
  layout === "msx"
    ? `// MSX uses the first page of RAM for the renderer.
__at (0xc300) unsigned char area;
__at (0xc301) unsigned char hearts;
__at (0xc302) unsigned char loot;
__at (0xc303) unsigned char shield;
__at (0xc304) unsigned char flight;
__at (0xc305) unsigned char beat;
__at (0xc306) unsigned int perch[7];`
    : layout === "mac"
      ? `// Macintosh CODE segments have no writable globals.
#define area (*(unsigned char *)0x20040)
#define hearts (*(unsigned char *)0x20041)
#define loot (*(unsigned char *)0x20042)
#define shield (*(unsigned char *)0x20043)
#define flight (*(unsigned char *)0x20044)
#define beat (*(unsigned char *)0x20045)
#define perch ((unsigned int *)0x20046)`
      : `static unsigned char area,hearts,loot,shield,flight,beat;
static unsigned int perch[7];`
}
static unsigned char ended(void){return !hearts||loot==127;}
static void beginHollow(void){
 area=loot=shield=flight=beat=0;hearts=3;
}
static unsigned char hidden(unsigned char i){
 if(ended())return 1;
 if(i==6)return (loot&7)!=7;
 return loot&(1<<i);
}
// A crystal awards one point. A defeated bat awards a bonus point.
// Guard grace prevents one contact from costing more than one heart.
static unsigned char hollow(unsigned int at,unsigned char air){
 unsigned char i,hit=0;
 if(ended())return 0;
 if(shield)shield--;
 if(++beat==${pace}){flight=(flight+1)&3;beat=0;}
 for(i=0;i<3;i++){
   unsigned int g=den[area*3+i];
   unsigned char swing=(flight+i)&3;
   perch[i]=g;
   perch[i+3]=swing&1?g:(swing?g+1:g-1);
   if(at==perch[i+3] && !(loot&(8<<i))){
     if(air){loot|=8<<i;hit=1;}
     else if(!shield){shield=${pace * 4};hearts--;return 2;}
   }
   if(at==g && !(loot&(1<<i))){loot|=1<<i;hit=1;}
 }
 perch[6]=498;
 if((loot&7)==7 && at==498){
   if(area==2){
     if(air){loot=127;return 3;}
     if(!shield){shield=${pace * 4};hearts--;return 2;}
   }else{
     area++;loot=0;
     for(i=0;i<3;i++)perch[i]=perch[i+3]=den[area*3+i];
     return 3;
   }
 }
 return hit;
}
` + project.sources["main.c"];
  return project;
}

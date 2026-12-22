import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { buildForPlatform } from "../../toolchains/index.js";

// Keep the edge tests independent of the projection, and clip only after
// projecting. All five targets draw the same world in far-to-near order.
const targets = {
  n64: [
    "z64",
    320,
    240,
    '#include "n64.h"',
    "n64_init();",
    "n64_rect",
    "n64_clear(RGB(0,0,0));draw();n64_flip();",
  ],
  ps1: [
    "exe",
    320,
    240,
    '#include "psx.h"',
    "psx_init();",
    "psx_rect",
    "psx_clear(RGB(0,0,0));draw();psx_vsync();",
  ],
  dreamcast: [
    "elf",
    640,
    480,
    '#pragma GCC optimize ("Og","no-tree-ter")\n#include "dc.h"\n#define RGB dc_rgb',
    "dc_video_init();draw();",
    "dc_rect",
    "",
  ],
  psp: [
    "elf",
    480,
    272,
    `
extern int set_mode(int,int,int), set_buffer(void *,int,int,int), wait_vblank(void);
#define RGB(r,g,b) (0xff000000u|((b)<<16)|((g)<<8)|(r))
#define screen ((volatile unsigned (*)[512])0x44000000)
`,
    "set_mode(0,480,272);set_buffer((void *)screen,512,3,0);draw();",
    "fill",
    "wait_vblank();",
  ],
  ps2: [
    "elf",
    128,
    96,
    `
#define RGB(r,g,b) (0x80000000u|((b)<<16)|((g)<<8)|(r))
#define CSR (*(volatile unsigned*)0x12001000)
static unsigned screen[96][128] __attribute__((aligned(16)));
static void send(unsigned a,unsigned b,unsigned c,unsigned d){
  volatile unsigned *fifo=(volatile unsigned*)0x10006000;
  fifo[0]=a;fifo[1]=b;fifo[2]=c;fifo[3]=d;
}
static void present(void) {
  send(4,1u<<28,14,0);
  send(0,2u<<16,0x50,0);
  send(0,0,0x51,0);
  send(128,96,0x52,0);
  send(0,0,0x53,0);
  send(0x8000|3072,2u<<26,0,0);
  for(int j=0;j<96;j++)for(int i=0;i<128;i+=4){
    unsigned *p=&screen[j][i];send(p[0],p[1],p[2],p[3]);
  }
  CSR=8;while(!(CSR&8)){}
}
`,
    "draw();",
    "fill",
    "present();",
  ],
};

// Motion builds flip complete pages before the next draw. Different displays
// use different strides and pixel formats, but advance the same guest clock.
const moving = {
  ...targets,
  ps2: [...targets.ps2.slice(0, 4), "", "fill", "draw();present();"],
  psp: [
    ...targets.psp.slice(0, 4),
    "set_mode(0,480,272);",
    "fill",
    "draw();wait_vblank();set_buffer((void*)screen,512,3,0);page^=0x100000;",
  ],
  dreamcast: [
    ...targets.dreamcast.slice(0, 4),
    "dc_video_init();",
    "fill",
    `
    draw();
    unsigned last=PVR_REG(0x10c)&1023;
    for(int i=0;i<300000;i++){
      unsigned line=PVR_REG(0x10c)&1023;
      if(line<last)break;
      last=line;
    }
    PVR_REG(0x050)=page;
    PVR_REG(0x054)=page+1280;
    page^=0x100000;
  `,
  ],
};

function source(platform, wide, motion) {
  const [, width, height, header, init, rect, flip] = (
    motion ? moving : targets
  )[platform];
  const entry =
    { psp: "void _start", dreamcast: "void main" }[platform] ?? "int main";
  return `${header}
#define W ${width}
#define H ${height}
#define ANIMATED ${motion ? 1 : 0}
static unsigned tick;
${
  motion && platform === "dreamcast"
    ? `
static unsigned page=0x100000;
#define screen ((volatile u16 (*)[640])(0xa5000000u+page))`
    : ""
}
${
  motion && platform === "psp"
    ? `
static unsigned page=0x100000;
#undef screen
#define screen ((volatile unsigned (*)[512])(0x44000000u+page))`
    : ""
}
${rect === "fill" ? "static void fill(int x,int y,int w,int h,unsigned c){for(int j=y;j<y+h;j++)for(int i=x;i<x+w;i++)screen[j][i]=c;}" : ""}
// Unit focal length is half the viewport height. The original 4:3
// horizontal scale changes to 3/4 for the anamorphic 16:9 presentation.
static volatile struct { char tag[4]; int inverseAspectQ12; } lens =
  { { 'L','E','N','S' }, ${wide ? 2304 : 3072} };
static int pan;
static int px(int x,int z){
  // Small-angle pan and track about the two near corner towers.
  return W/2 + (x*64+pan*(z-62))*W*(lens.inverseAspectQ12 >> 8)/(2048*z);
}
static int py(int y,int z){return H/2 + y*H/(2*z);}
static void panel(int x,int y,int w,int h,int z,unsigned c){
  int a=px(x,z),b=py(y,z),r=px(x+w,z),d=py(y+h,z);
  if(a<0)a=0;if(b<0)b=0;if(r>W)r=W;if(d>H)d=H;
  if(a<r && b<d)${rect}(a,b,r-a,d-b,c);
}
static void draw(void) {
  unsigned ink=RGB(16,14,49),ice=RGB(151,248,255),gold=RGB(255,202,86),rose=RGB(254,84,125);
  ${rect}(0,0,W,H,ink);
  for(int i=0;i<32;i++){
    panel(-224,-120+i*5,448,5,120,RGB(30+7*i,16+2*i,68+2*i));
  }
  unsigned seed=183;
  for(int i=0;i<95;i++){
    seed=seed*1664525+1013904223;
    panel((int)((seed>>12)%440)-220,-117+(seed>>25)%86,2+(i%3),2,120,ice);
  }
  for(int i=-34;i<=34;i+=2){
    int r=34;while(r*r+i*i>1156)r--;
    panel(-41-r,-39+i,2*r,2,120,RGB(255,155-2*i,92-i));
  }
  int phase=tick%96;
  if(ANIMATED)pan=((phase<48?phase:96-phase)-24)/4;
  for(int i=0;i<27;i++){
    seed=seed*1664525+1013904223;
    int x=i*21-280, y=-45+(int)(seed>>26);
    int breadth=ANIMATED?12+(seed&7):18;
    panel(x,y,breadth,100,155,RGB(79,43,110));
    if(ANIMATED && (seed&16))panel(x+6,y-9,breadth-7,10,155,RGB(99,56,121));
    panel(x+2,y-5,3,5,155,rose);
  }
  // Vanishing point and runway markers.
  for(int z=320;z>=44;z-=4) {
    int h=32;
    panel(-85,h,170,4,z,RGB(36,28,75));
    panel(-81,h,3,4,z,ice);panel(78,h,3,4,z,rose);
    if(((z+(int)tick*2)/12)%2)panel(-2,h,4,4,z,gold);
  }
  int xs[]={-292,157,-194,114,-111,67,-110,86};
  int zs[]={230,213,155,129,89,76,62,61};
  int ys[]={-186,-177,-83,-73,-59,-51,-52,-49};
  for(int i=0;i<8;i++){
    int x=xs[i],z=zs[i],y=ys[i],w=32-i;
    unsigned trim=i%3==0?gold:i%3==1?ice:rose;
    panel(x,y,w,196,z,ink);panel(x+3,y-8,4,8,z,ink);
    panel(x+3,y-9,4,3,z,trim);panel(x,y,w,3,z,trim);
    panel(x+w-5,y+4,5,182,z,RGB(70,51,107));
    if(ANIMATED && i<6){
      if(i&1){
        panel(x+7,y-11,w-11,11,z,ink);
        panel(x+9,y-8,w-16,2,z,ice);
      }else{
        panel(x+w-3,y+14,4,22+i*4,z,trim);
        panel(x+w-8,y+14,3,8,z,rose);
      }
    }
    for(int j=0;j<19;j++){
      seed=seed*1664525+1013904223;
      if(seed&128)panel(x+3,y+7+j*8,6,4,z,trim);
      if(seed&512)panel(x+12,y+7+j*8,5,4,z,RGB(103,93,188));
    }
  }
  if(ANIMATED){
    // A commuter approaches on a straight flight path across the runway.
    int t=tick%192, z=288-t, x=154-t*2, y=-56+t/6;
    panel(x-8,y-8,19,9,z,ice);
    panel(x-17,y,34,7,z,ink);
    panel(x-34,y,68,3,z,gold);
    panel(x-26,y+2,9,5,z,rose);
    panel(x+17,y+2,9,5,z,rose);
    panel(x-4,y+2,8,11,z,ink);
    tick++;
    pan=0;
  }
  // Two independent cockpit displays within the original safe area.
  for(int side=-1;side<=1;side+=2){
    int x=side*98-42;
    panel(x,88,84,28,120,ink);
    for(int i=0;i<8;i++){
      int h=6+((i*i+side*i*7+50)%13);
      panel(x+5+9*i,111-h,6,h,120,i<5?ice:gold);
    }
  }
  panel(-14,-1,28,2,120,ice);panel(-1,-10,2,20,120,ice);
}
${entry}(void){${init}for(;;){${flip}}}
`;
}

export async function wideDemo({ platform, outputDir, motion = false }) {
  if (!Object.hasOwn(targets, platform))
    throw Error("Expected ps1, n64, dreamcast, psp or ps2");
  if (!outputDir?.trim()) throw Error("Provide a new outputDir");
  const dir = resolve(outputDir);
  await mkdir(dir);
  const native = platform === "psp";
  const paths = [];
  let projection;
  for (const name of ["before", "after"]) {
    const c = source(platform, native || name === "after", motion);
    const build = await buildForPlatform({
      platform,
      language: "c",
      sources: { "main.c": c },
    });
    if (!build.ok)
      throw Error(
        platform + " wide demo build failed: " + build.log.slice(-700),
      );
    if (!native && name === "before") {
      const bytes = Buffer.from(build.binary);
      const tag = bytes.indexOf("LENS");
      if (tag < 0 || tag % 4 || bytes.lastIndexOf("LENS") !== tag)
        throw Error("Expected one aligned LENS marker");
      projection = {
        offset: tag + 4,
        kind: "inverseAspect",
        format: "q12",
        value: 0.75,
      };
    }
    const file = resolve(dir, name + "." + targets[platform][0]);
    await writeFile(file, build.binary, { flag: "wx" });
    await writeFile(resolve(dir, name + ".c"), c, { flag: "wx" });
    paths.push(file);
  }
  return {
    platform,
    motion,
    projection,
    beforePath: paths[0],
    afterPath: paths[1],
    frames: 120,
    verifyOptions: native ? { native: true } : { anamorphic: true },
  };
}

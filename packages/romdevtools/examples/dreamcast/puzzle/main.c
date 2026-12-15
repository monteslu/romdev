/* Prism. Cycle a trio, drop it, then clear runs of three or more.
 * A separate marks array lets crossing runs share a gem without double scoring. */
#include "arcade.h"
enum { W=8,H=14 };
static const u16 song[]={440,523,659,784,392,494,587,0,349,440,523,659,330,415,494,0};
static const u16 colors[]={NIGHT,MINT,SUN,LILAC,RED};
static u8 board[H][W], mark[H][W], piece[3],next[3];
static int x,y,delay,flash,chain;
static void spawn(void) {
    x=W/2; y=delay=chain=0;
    for (int i=0;i<3;i++) {
        piece[i]=next[i]; next[i]=1+dice()%4;
        if (board[i][x]) { finish(); return; }
    }
}
static int fits(int col,int row) {
    if (col<0 || col>=W || row+2>=H) return 0;
    for (int i=0;i<3;i++) if (board[row+i][col]) return 0;
    return 1;
}
static int landing(void) {
    int r=y;
    while (fits(x,r+1)) r++;
    return r;
}
static void scan(void) {
    static const int dx[]={1,0,1,-1},dy[]={0,1,1,1};
    int hits=0;
    for (int r=0;r<H;r++) for (int c=0;c<W;c++) {
        int v=board[r][c];
        if (!v) continue;
        for (int d=0;d<4;d++) {
            int a=c+2*dx[d],b=r+2*dy[d];
            if (a<0 || a>=W || b>=H) continue;
            if (v==board[b][a] && v==board[r+dy[d]][c+dx[d]]) {
                mark[b][a]=mark[r][c]=mark[r+dy[d]][c+dx[d]]=1;
                hits++;
            }
        }
    }
    if (hits) { flash=9; chain++; cue(440+88*chain); }
    else spawn();
}
static void update(void) {
    if (flash) {
        if (--flash) return;
        for (int c=0;c<W;c++) {
            int dest=H;
            for (int r=H-1;r>=0;r--) {
                if (mark[r][c]) { score+=10*chain; mark[r][c]=0; }
                else if (board[r][c]) board[--dest][c]=board[r][c];
            }
            while (dest) board[--dest][c]=0;
        }
        scan(); return;
    }
    int col=x+!!(pressed&DC_BTN_RIGHT)-!!(pressed&DC_BTN_LEFT);
    if (fits(col,y)) x=col;
    if (pressed&(DC_BTN_A|DC_BTN_B)) {
        int dir=(pressed&DC_BTN_A)?1:2;
        int t=piece[0]; piece[0]=piece[dir]; piece[dir]=piece[3-dir]; piece[3-dir]=t;
        cue(587);
    }
    if (pressed&DC_BTN_UP) y=landing();
    else if (++delay<((held&DC_BTN_DOWN)?2:clamp(26-score/180,5,26))) return;
    delay=0;
    if (fits(x,y+1)) { y++; return; }
    for (int i=0;i<3;i++) board[y+i][x]=piece[i];
    cue(220); scan();
}
/* Each lane sits on a sloped tray. The eye is at z=0. Positive height
 * pulls the front facets towards the viewer. */
static Pixel tray(int x,int y,int h) {
    return project(x-64,y-86,320-y*2/5-h);
}
static void panel(int x,int y,int w,int h,int lift,u16 ink) {
    face(tray(x,y,lift),tray(x+w,y,lift),tray(x+w,y+h,lift),tray(x,y+h,lift),ink);
}
static void gem(int col,int row,int type) {
    int u=col*16+8,v=row*15+7;
    u16 color=colors[type];
    Pixel crown=tray(u,v,10);
    Pixel a=tray(u-7,v-4,2),b=tray(u-4,v-7,2),c=tray(u+4,v-7,2);
    Pixel d=tray(u+7,v-4,2),e=tray(u+7,v+4,2),f=tray(u+4,v+7,2);
    Pixel g=tray(u-4,v+7,2),h=tray(u-7,v+4,2);
    tri(a,b,crown,WHITE); tri(b,c,crown,tint(color)); tri(c,d,crown,ICE);
    tri(d,e,crown,color); tri(e,f,crown,shade(color)); tri(f,g,crown,shade(color));
    tri(g,h,crown,color); tri(h,a,crown,tint(color));
    /* Each jewel also carries a distinct center mark for colorblind play. */
    int px=crown.x,py=crown.y;
    if (type==1) box(px-3,py-1,6,2,NIGHT);
    if (type==2) { box(px-1,py-3,2,6,NIGHT); box(px-3,py-1,6,2,NIGHT); }
    if (type==3) disc(px,py,2,NIGHT);
    if (type==4) { box(px-2,py-2,1,5,NIGHT); box(px+1,py-2,1,5,NIGHT); }
}
static void crystal(int x,int y,int size,int phase,u16 ink) {
    /* Rotate two rings of vertices about the vertical axis, then connect
     * the visible half to the tips of a long bipyramid. */
    Pixel top=project(x,y-size*2,256),bottom=project(x,y+size*2,256);
    for (int i=0;i<8;i++) {
        int a=phase+i*8,b=a+8;
        int z0=wave(a+16)*size/256,z1=wave(b+16)*size/256;
        int x0=wave(a)*size/256,x1=wave(b)*size/256;
        Pixel p=project(x+x0,y-size/2,256+z0),q=project(x+x1,y-size/2,256+z1);
        Pixel r=project(x+x0,y+size/2,256+z0),s=project(x+x1,y+size/2,256+z1);
        if (p.x<=q.x) continue;
        u16 lit=mix(ink,WHITE,(wave(a+8)+256)/3);
        tri(top,p,q,tint(lit)); face(p,q,s,r,lit); tri(bottom,r,s,shade(lit));
    }
}
static void garden(void) {
    sky(0,133,0x184e,0xfc56); sky(133,240,0x9853,0x08aa);
    for (int i=0;i<88;i++) box(i*83%320,(i*107+tick/3)%136,1+(i%2),1,0xc6ff);
    for (int i=0;i<19;i++) {
        int x=i*21-30,y=172-i%4*12;
        tri(pixel(x-40,187),pixel(x,y),pixel(x+41,187),0x5010);
        tri(pixel(x-40,187),pixel(x,y),pixel(x-3,187),0x3293);
    }
    for (int side=-1;side<=1;side+=2) {
        int px=side*115;
        solid(px-27,91,243,54,13,47,0x226e);
        solid(px-24,88,246,48,4,41,0x937f);
        crystal(px,28+wave(tick)/50,26,tick/2,side<0?0x061b:0xd319);
    }
    for (int i=0;i<15;i++) box((tick+i*118)%356-36,200+i*3,32,1,0x743f);
}
static void draw(void) {
    garden();
    panel(-6,-6,140,222,0,0x74df);
    panel(-4,-4,136,218,0,NAVY);
    for (int r=0;r<H;r++) for (int c=0;c<W;c++) {
        panel(c*16,r*15,15,14,0,(r+c)&1?0x106a:0x1087);
        if (board[r][c]) {
            if (mark[r][c] && (flash&2)) panel(c*16,r*15,15,14,0,WHITE);
            else gem(c,r,board[r][c]);
        }
    }
    if (playing && !flash) {
        int floor=landing();
        panel(x*16,(floor+3)*15-2,15,2,1,SUN);
        for (int i=0;i<3;i++) gem(x,y+i,piece[i]);
    }
    if (playing) {
        box(14,31,59,48,NIGHT); label(25,37,"CYCLE",2,ICE);
        label(25,53,"A  B",2,MINT); label(23,68,"UP TO DROP",1,SUN);
        box(247,31,59,48,NIGHT); label(257,37,"NEXT",2,ICE);
        for (int i=0;i<3;i++) disc(260+16*i,62,6,colors[next[i]]);
        box(244,210,67,19,NIGHT); label(249,217,"CHAIN",1,ICE);
        number(296,214,chain,SUN);
    }
}
void main(void) {
    setup(); horizon=95;
    for (;;) {
        if (controls()) {
            for (int r=0;r<H;r++) for (int c=0;c<W;c++) {
                board[r][c]=r>=H-3?1+((2*r+c)&3):0;
                mark[r][c]=0;
            }
            for (int i=0;i<3;i++) next[i]=1+dice()%4;
            flash=0; spawn();
        } else if (playing) update();
        draw();
        present("PRISM","MATCH THREE   UP HARD DROPS",song,8);
    }
}

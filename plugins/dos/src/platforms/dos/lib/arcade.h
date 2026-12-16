/* Shared DOS arcade kit. Video and keys are in dos.h. AdLib supplies two
   voices. The Sound Blaster DSP plays short unsigned 8-bit effects. */
#include "dos.h"
#include "music.h"
#define UP 72
#define DOWN 80
/* CS+1000h holds the static scene. Compose a frame in CS+2000h
   before copying it to VGA so the raster never sees half a road. */
void prepare(void);
void present(void);
asm("_prepare:\n push es\n push ds\n push di\n push si\n mov ax,cs\n add ax,2000h\n mov [_draw_segment],ax\n mov es,ax\n sub ax,1000h\n mov ds,ax\n jmp _copy_sky");
asm("_present:\n push es\n push ds\n push di\n push si\n mov ax,0a000h\n mov es,ax\n xchg ax,[_draw_segment]\n mov ds,ax\n jmp _copy_sky");
int tick, score, damage, result, action, pressed, previous;
int steer(void) { return held(KEY_RIGHT)-held(KEY_LEFT); }
int dist(int x) { return x<0 ? -x : x; }
int limit(int x,int lo,int hi) { return x<lo ? lo : x>hi ? hi : x; }

void star(int x,int y,int color) {
    fill(x-3,y,7,1,color); fill(x,y-3,1,7,color);
    fill(x-1,y-1,3,3,15);
}
/* The skyline is drawn only once and reused on every frame. */
void twilight(int scene) {
    int i,x,y;
    fill(0,0,320,200,0);
    for(i=0;i<6;i++) fill(0,32+i*12,320,12,i+1);
    for(i=0;i<68;i++) fill(i*47%320,16+i*23%66,1+i%2,1,7);
    for(i=0;i<20;i++) {
        x=i*i/20;
        if(scene==1) {
            fill(28+x,32+i,42-2*x,1,7);
            fill(28+x,52+i,42-2*x,1,7);
            fill(34+x,32+i,42-2*x,1,1);
            fill(34+x,52+i,42-2*x,1,1);
            continue;
        }
        fill(195+x,53+i,42-2*x,1,i<9?14:13);
        if(i%4!=3) fill(195+x,72+i,42-2*x,1,13);
    }
    if(scene==2) {
        for(i=0;i<32;i++) {
            fill(0,73+i,320,1,3);
            fill(68-i*2,73+i,i*4,1,1);
            fill(218-i*3,73+i,i*6,1,2);
            if(i<5) fill(68-i*2,73+i,i*4,1,7);
        }
    } else for(i=0;i<40;i++) {
        y=72+i*17%27;
        fill(i*8,y,8,105-y,1);
        if(i%3) fill(i*8+2,y+3,3,2,i%2?11:14);
    }
    fill(0,104,320,96,0);
    for(i=0;i<11;i++) fill(0,104+i*i,320,1,3);
}
void meter(int x,int y,int value,int top,int color) {
    fill(x,y,84,8,1);
    fill(x+2,y+2,limit(value,0,top)*80/top,4,color);
}
void begin(int scene,char *title,char *controls) {
    draw_segment=0xa000;
    tick=score=damage=result=0;
    previous=1;
    twilight(scene);
    label(13,0,15,title);
    fill(0,190,320,10,0);
    label(1,24,7,controls);
    save_sky();
}
void setup(void) {
    video(19); colors(); keys_start(); music_start();
}
int playing(void) {
    wait_vga();
    if(draw_segment!=0xa000) present();
    if(held(KEY_ESC)) {
        music_stop(); keys_stop(); video(3); return 0;
    }
    action=held(KEY_SPACE);
    pressed=action && !previous;
    previous=action;
    music(tick,result);
    tick=(tick+1)&4095;
    return 1;
}
int again(void) {
    if(!result) return 0;
    if(pressed) return 1;
    if(!(tick%8)) {
        fill(69,79,182,36,0); fill(69,79,182,2,result>0?10:12);
        label(12,11,15,result>0?"STAGE COMPLETE":"  GAME OVER");
        label(12,13,14,"SPACE TO RETRY");
    }
    return 0;
}

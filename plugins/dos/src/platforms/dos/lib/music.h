/* AdLib / OPL2 on 388h. Wait for the YM3812 address and data latches.
   Each channel uses a modulator and a carrier three operator slots apart. */
void opl(int reg,int value);
asm("_opl:\n push bp\n mov bp,sp\n mov dx,388h\n mov al,[bp+4]\n out dx,al\n mov cx,6\n.a: in al,dx\n loop .a\n inc dx\n mov al,[bp+6]\n out dx,al\n dec dx\n mov cx,35\n.b: in al,dx\n loop .b\n pop bp\n ret");

/* Sound Blaster at 220h. Poll with a bound even when no card is present.
   Direct DAC commands (10h) need no DMA. Use for short percussive hits. */
int dsp(int value);
asm("_dsp:\n push bp\n mov bp,sp\n mov dx,22ch\n mov cx,256\n.poll: in al,dx\n test al,80h\n jz .ready\n loop .poll\n xor ax,ax\n jmp .done\n.ready: mov al,[bp+4]\n out dx,al\n mov ax,1\n.done: pop bp\n ret");
void effect(int bright) {
    int i,s;
    for(i=0;i<120;i++) {
        s=bright ? (i/5)%2 : ((i*i/13)%3==0);
        if(!dsp(16) || !dsp(128+(s?1:-1)*(120-i))) break;
    }
    if(dsp(16)) dsp(128);
}
/* Sixteenth-note pattern (F-numbers). Override the tune and tempo
   before including this header. The bass follows the first beat of each bar. */
#ifndef TUNE
#define TUNE 343,432,514,686,577,514,432,385,343,514,647,770,686,514,458,385
#endif
#ifndef TEMPO
#define TEMPO 10
#endif
int melody[16]={TUNE};
void note(int ch,int freq,int octave) {
    opl(176+ch,0);
    opl(160+ch,freq&255);
    opl(176+ch,32+octave*4+(freq>>8));
}
void music_start(void) {
    int i;
    opl(1,32);
    for(i=0;i<2;i++) {
        opl(32+i,i+1); opl(35+i,1);
        opl(64+i,i?18:30); opl(67+i,i?12:9);
        opl(96+i,211); opl(99+i,244);
        opl(128+i,71); opl(131+i,88);
        opl(192+i,4);
    }
    dsp(209);
}
void music(int t,int ending) {
    int n;
    if(t%TEMPO) return;
    n=t/TEMPO%16;
    if(ending) n=ending>0?n%4:3-n%4;
    note(0,melody[n],ending<0?2:4);
    if(!(n%2)) note(1,melody[n/4*4],2);
}
void music_stop(void) {
    opl(176,0); opl(177,0); dsp(211);
}

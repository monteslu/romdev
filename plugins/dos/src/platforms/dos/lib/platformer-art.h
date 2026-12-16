/* Cache the static scene in VGA memory. dos.h owns the VGA and speaker code. */
void scene(void) {
    int i,x,y;
    colors();
    fill(0,0,320,200,0);
    for (i=0;i<86;i++) fill(i*71%319,26+i*37%115,1+i%2,1,i%3 ? 8 : 7);
    for (i=0;i<48;i++) {
        x=i<24 ? i : 47-i;
        fill(244+i,65-x,1,2*x+1,4);
        fill(244+i,65-x,1,x,13);
    }
    for (i=0;i<85;i++) fill(226+i,77-i/4,1,2,7);
    for (i=0;i<32;i++) {
        y=124+i*17%32;
        fill(10*i,y,10,192-y,1);
        fill(10*i,y,10,1,3);
        for (;y<156;y+=6) fill(10*i+3,y+2,3,2,8);
    }
    for (y=173;y<200;y+=4) fill(0,y,320,1,9);
    for (i=0;i<5;i++) {
        x=ledge[i];
        fill(x,DECK,span[i],13,2);
        fill(x,DECK,span[i],2,i ? 11 : 10);
        fill(x+3,DECK+3,span[i]-6,4,9);
        fill(x+6,DECK+9,span[i]-12,1,4);
    }
    fill(8,DECK-29,2,29,7);
    fill(10,DECK-29,11,7,10);
    label(1,1,15,GAME_TITLE);
    label(23,1,14,PICKUP_NAME);
    label(1,23,7,"ARROWS MOVE   SPACE JUMPS   ESC QUITS");
    save_sky();
}

void pilot(int x,int y,int tick) {
    fill(x+1,y,10,11,7);
    fill(x,y+2,12,8,15);
    fill(x+2,y+2,9,6,2);
    fill(x+4,y+3,6,2,11);
    fill(x+2,y+10,8,4,13);
    fill(x+1,y+14,4,1+(tick&1),7);
    fill(x+7,y+14,4,2-(tick&1),7);
}
void sparkle(int x,int y,int tick) {
    fill(x-2,y+2,12,3,6);
    fill(x+2,y-2,3,12,14);
    fill(x,y+1,8,5,14);
    fill(x+2,y+2,3,3,15);
    if (tick&8) fill(x+8,y-2,2,2,15);
}

int tune[16]={7232,0,3616,0,6087,0,4058,0,5419,0,2709,0,4831,0,4058,3616};
int chord[4]={4560,3616,3044,2280};
void result(int won) {
    fill(60,70,200,58,0);
    fill(60,70,200,5,won ? 10 : 12);
    fill(60,123,200,5,won ? 10 : 12);
    if (won) label(17,11,10,"YOU WIN");
    else label(16,11,12,"GAME OVER");
    label(12,13,15,"SPACE TO RESTART");
}

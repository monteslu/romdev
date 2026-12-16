/* DOS / Smaller C. One 16-bit C translation unit with NASM helpers.
   Near calls, first argument at BP+4. The helpers preserve BP, DS and ES. */
void video(int mode);
int key(void);
int mouse(void);
void wait_vga(void);
/* Clip before entering the assembly loop. Do not add a positive extent
   to a positive coordinate until it is known to fit a signed 16-bit int. */
void fill_pixels(int x, int y, int w, int h, int color);
void fill(int x, int y, int w, int h, int color) {
    if (w<=0 || h<=0 || x>=320 || y>=200) return;
    if (x<0) { w+=x; x=0; }
    if (y<0) { h+=y; y=0; }
    if (w<=0 || h<=0) return;
    if (w>320-x) w=320-x;
    if (h>200-y) h=200-y;
    fill_pixels(x,y,w,h,color);
}
void sound(int divisor);

asm("_video:\n push bp\n mov bp,sp\n mov ax,[bp+4]\n int 10h\n pop bp\n ret");
asm("_key:\n mov ah,1\n int 16h\n jz .none\n xor ah,ah\n int 16h\n ret\n.none: xor ax,ax\n ret");
asm("_mouse:\n mov ax,3\n int 33h\n mov ax,-1\n test bl,1\n jz .done\n mov ax,cx\n shr ax,1\n.done: ret");
asm("_wait_vga:\n mov dx,3dah\n.high: in al,dx\n test al,8\n jnz .high\n.low: in al,dx\n test al,8\n jz .low\n ret");
asm("_fill_pixels:\n push bp\n mov bp,sp\n push es\n push di\n mov ax,0a000h\n mov es,ax\n imul di,[bp+6],320\n add di,[bp+4]\n mov dx,[bp+10]\n mov al,[bp+12]\n.row: mov cx,[bp+8]\n push di\n rep stosb\n pop di\n add di,320\n dec dx\n jnz .row\n pop di\n pop es\n pop bp\n ret");
asm("_sound:\n push bp\n mov bp,sp\n mov cx,[bp+4]\n in al,61h\n and al,0fch\n out 61h,al\n jcxz .off\n mov al,0b6h\n out 43h,al\n mov al,cl\n out 42h,al\n mov al,ch\n out 42h,al\n in al,61h\n or al,3\n out 61h,al\n.off: pop bp\n ret");

/* Back up the fixed scene to the next 64 KiB of the DOS COM allocation.
   Use only with a free second segment. Drawing starts after retrace. */
void save_sky(void);
void restore_sky(void);
asm("_save_sky:\n push es\n push ds\n push di\n push si\n mov ax,cs\n add ax,1000h\n mov es,ax\n mov ax,0a000h\n mov ds,ax\n jmp _copy_sky");
asm("_restore_sky:\n push es\n push ds\n push di\n push si\n mov ax,cs\n add ax,1000h\n mov ds,ax\n mov ax,0a000h\n mov es,ax");
asm("_copy_sky:\n cld\n xor si,si\n xor di,di\n mov cx,16000\n rep movsd\n pop si\n pop di\n pop ds\n pop es\n ret");
void colors(void);
asm("_colors:\n push si\n mov dx,3c8h\n xor al,al\n out dx,al\n inc dx\n mov si,_rgb\n mov cx,48\n rep outsb\n pop si\n ret");
asm("_rgb: db 2,2,9, 6,6,21, 16,10,30, 24,18,42, 38,14,47, 29,6,40, 53,19,4, 44,43,59");
asm("db 15,16,36, 12,20,58, 13,60,39, 2,59,63, 63,14,7, 61,20,55, 63,53,12, 63,63,63");

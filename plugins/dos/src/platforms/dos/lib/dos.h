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
/* Optional back buffer, e.g. CS+2000h for games using the arcade kit.
   Default writes to VGA. Keep DS pointing at the COM program. */
int draw_segment=0xa000;
asm("_fill_pixels:\n push bp\n mov bp,sp\n push es\n push di\n mov ax,[_draw_segment]\n mov es,ax\n imul di,[bp+6],320\n add di,[bp+4]\n mov dx,[bp+10]\n mov al,[bp+12]\n.row: mov cx,[bp+8]\n push di\n rep stosb\n pop di\n add di,320\n dec dx\n jnz .row\n pop di\n pop es\n pop bp\n ret");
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

/* Install once after the video mode switch. Read held keys by PC set 1
   make code. The keypad and extended arrows share their direction codes.
   Restore the BIOS handler before returning to DOS or calling key(). */
#define KEY_ESC 1
#define KEY_A 30
#define KEY_D 32
#define KEY_SPACE 57
#define KEY_LEFT 75
#define KEY_RIGHT 77
#define KEY_F1 59
void keys_start(void);
void keys_stop(void);
int held(int scan);
asm("_keys_start:\n push es\n push di\n pushf\n cli\n push cs\n pop es\n mov di,_down\n xor ax,ax\n mov cx,128\n cld\n rep stosb\n mov es,ax\n mov eax,[es:36]\n mov [cs:_saved9],eax\n mov word [es:36],_irq1\n mov [es:38],cs\n popf\n pop di\n pop es\n ret");
asm("_irq1:\n push ax\n push bx\n in al,60h\n cmp al,0e0h\n jae .ack\n mov bl,al\n and bx,127\n shr al,7\n xor al,1\n mov [cs:_down+bx],al\n.ack: mov al,20h\n out 20h,al\n pop bx\n pop ax\n iret");
asm("_keys_stop:\n push es\n pushf\n cli\n xor ax,ax\n mov es,ax\n mov eax,[cs:_saved9]\n mov [es:36],eax\n popf\n pop es\n ret");
asm("_held:\n push bp\n mov bp,sp\n mov bx,[bp+4]\n xor ax,ax\n cmp bx,127\n ja .done\n mov al,[cs:_down+bx]\n.done: pop bp\n ret\n_saved9: dd 0\n_down: times 128 db 0");

/* BIOS mode 13h text in 8x8 cells. Use for infrequent labels or menus. */
void label(int col, int row, int color, char *text);
asm("_label:\n push bp\n mov bp,sp\n push es\n push si\n push di\n push ds\n pop es\n mov dl,[bp+4]\n mov dh,[bp+6]\n xor bx,bx\n mov bl,[bp+8]\n mov si,[bp+10]\n mov bp,si\n xor cx,cx\n.len: cmp byte [si],0\n je .print\n inc cx\n inc si\n jmp .len\n.print: mov ax,1300h\n int 10h\n pop di\n pop si\n pop es\n pop bp\n ret");

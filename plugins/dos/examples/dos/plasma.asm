; AURORA | animate 64,000 pixels with only 768 bytes per update.
; Left and Right reverse the waves. A or Space freezes the palette.
bits 16
org 100h
    mov ax,13h
    int 10h
    push cs
    pop ds
    cld
    mov ax,0a000h
    mov es,ax
    xor di,di
    xor bx,bx
    xor dx,dx
    ; Compute the image once. Four overlapping waves index a rotating DAC.
.row:
    xor cx,cx
.column:
    mov bl,cl
    mov al,[wave+bx]
    add bl,dl
    add al,[wave+bx]
    add bl,cl
    sub bl,dl
    sub bl,dl
    add al,[wave+bx]
    mov bl,dl
    shl bl,1
    add al,[wave+bx]
    stosb
    inc cx
    cmp cx,320
    jb .column
    inc dx
    cmp dx,200
    jb .row
frame:
    call retrace
    call palette
    mov ah,1
    int 16h
    jz .advance
    xor ah,ah
    int 16h
    cmp ah,1
    je exit
    cmp ah,4bh
    jne .right
    mov byte [speed],-1
.right:
    cmp ah,4dh
    jne .pause
    mov byte [speed],1
.pause:
    cmp al,' '
    jne .advance
    xor byte [paused],1
.advance:
    cmp byte [paused],0
    jne frame
    mov al,[speed]
    add [phase],al
    jmp frame
exit:
    mov ax,3
    int 10h
    mov ax,4c00h
    int 21h

%include "vga/dac.inc"
phase  db 0
speed  db 1
paused db 0
wave: incbin "assets/wave.bin"

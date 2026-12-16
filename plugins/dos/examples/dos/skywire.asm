; SKYWIRE | a single-file, 386-compatible DOS game for NASM.
; Move with A/D or arrows, collect cyan cells, dodge plasma, Space to restart.
; Mode 13h, IRQ1 press/release, vertical retrace and PC speaker via PIT 2.
bits 16
org 100h
    mov ax,13h
    int 10h
    push cs
    pop ds
    cld
    xor ax,ax
    mov es,ax
    cli
    mov eax,[es:9*4]
    mov [old9],eax
    mov word [es:9*4],key
    mov [es:9*4+2],cs
    sti
    mov dx,3c8h
    xor al,al
    out dx,al
    inc dx
    mov si,palette
    mov cx,16*3
    rep outsb
    ; 64KB offscreen buffer in the next segment of DOS's COM allocation.
    mov ax,cs
    add ax,1000h
    mov es,ax
reset:
    mov word [player],152
    mov word [drop],0
    mov byte [score],0
    mov byte [over],0
    mov byte [lane],2
    mov word [target],154
frame:
    cmp byte [keys+1],0
    jne quit
    cmp byte [tone],0
    je .silent
    dec byte [tone]
    jnz .silent
    call silence
.silent:
    cmp byte [over],0
    je move
    cmp byte [keys+39h],0
    jne reset
    jmp draw
move:
    mov ax,[player]
    mov dl,[keys+4bh]
    or dl,[keys+1eh]  ; Left or A
    mov dh,[keys+4dh]
    or dh,[keys+20h]  ; Right or D
    cmp dl,dh
    je .done           ; neutral or opposite keys
    jb .right
    cmp ax,6
    jbe .right
    sub ax,4
.right:
    test dh,dh
    jz .done
    cmp ax,298
    jae .done
    add ax,4
.done:
    mov [player],ax
    inc word [tick]
    movzx ax,byte [score]
    shr ax,2
    add ax,2
    add [drop],ax
    cmp word [drop],156
    jb draw
    cmp word [drop],176
    ja .miss
    mov ax,[player]
    sub ax,[target]
    add ax,14
    cmp ax,28
    ja draw
    cmp byte [lane],3
    jae lose
    mov bx,1356
    call beep
    inc byte [score]
    cmp byte [score],20
    je win
    jmp .next
.miss:
    cmp byte [lane],3
    jae .next
    cmp byte [score],0
    je .next
    dec byte [score]
.next:
    mov ax,[seed]
    imul ax,ax,25173
    add ax,13849
    mov [seed],ax
    and al,7
    mov [lane],al
    mov al,ah
    xor ah,ah
    add ax,24
    mov [target],ax
    mov word [drop],0
    jmp draw
lose:
    mov bx,7400
    mov byte [over],6
    jmp ended
win:
    mov bx,910
    mov byte [over],12
ended:
    call beep
    mov byte [tone],22
draw:
    xor di,di
    mov ax,0101h
    mov cx,320*88/2
    rep stosw
    mov ax,0202h
    mov cx,320*40/2
    rep stosw
    mov ax,0303h
    mov cx,320*72/2
    rep stosw
    mov bx,119
.stars:
    imul di,bx,3337
    xor di,bx
    add di,[tick]
    and di,7fffh
    mov byte [es:di],9
    dec bx
    jnz .stars
    ; Sun scanlines, mirrored around x=160.
    mov di,320*45+160
    mov si,radius
    mov bx,0
.sun:
    movzx cx,byte [si+bx]
    mov ax,0404h
    cmp bx,21
    jb .line
    mov ax,0505h
    test bl,3
    jz .inc
.line:
    push di
    sub di,cx
    rep stosw
    pop di
.inc:
    add di,320
    inc bx
    cmp bx,56
    jb .sun
    ; A scrolling grid below the skyline.
    mov ax,[tick]
    and ax,15
    imul di,ax,320
    add di,320*128
    mov ax,0808h
    mov bx,4
.grid:
    mov cx,160
    rep stosw
    add di,320*15
    dec bx
    jnz .grid
    ; Lines fan out from the horizon.
    mov bx,-4
.ray:
    mov di,320*129+160
    mov cx,71
    cmp bx,2
    jle .left
    mov cx,39
    cmp bx,4
    je .segment
    mov cx,52
    jmp .segment
.left:
    cmp bx,-2
    jge .segment
    mov cx,39
    cmp bx,-4
    je .segment
    mov cx,52
.segment:
    add di,bx
    mov byte [es:di],8
    add di,320
    loop .segment
    inc bx
    cmp bx,5
    jl .ray
    mov bx,0
.building:
    imul ax,bx,2633
    shr ax,7
    and ax,31
    add ax,92
    imul di,ax,320
    add di,bx
    mov dx,129
    sub dx,ax
    mov ax,0000h
    mov cx,14
    push dx
    push di
    call rect
    pop di
    pop dx
    add di,642
.windows:
    sub dx,4
    jbe .nextbuilding
    mov word [es:di],0808h
    mov word [es:di+4],0707h
    mov word [es:di+8],0808h
    test dl,8
    jnz .dark
    mov word [es:di+4],0909h
.dark:
    add di,1280
    jmp .windows
.nextbuilding:
    add bx,16
    cmp bx,320
    jb .building
    ; Progress bar, one segment per capture.
    movzx cx,byte [score]
    imul cx,cx,15
    jcxz .cell
    mov di,320*5+10
    mov ax,0c0ch
    mov dx,3
    call rect
.cell:
    imul di,[drop],320
    add di,[target]
    mov ax,0b0bh
    cmp byte [lane],3
    jb .good
    mov ax,0606h
.good:
    mov cx,12
    mov dx,12
    call rect
    sub di,9*320-3
    mov cx,6
    mov dx,6
    mov ax,0f0fh
    call rect
    ; Color-indexed sprite. Zero is transparent.
    mov di,320*159
    add di,[player]
    mov si,ship
    mov dx,16
.shiprow:
    mov cx,16
.shippixel:
    lodsb
    test al,al
    jz .transparent
    mov [es:di],al
.transparent:
    inc di
    loop .shippixel
    add di,304
    dec dx
    jnz .shiprow
    mov al,[over]
    test al,al
    jz present
    mov ah,al
    mov di,320*181+10
    mov cx,300
    mov dx,6
    call rect
present:
    mov dx,3dah
.low:
    in al,dx
    test al,8
    jnz .low
.high:
    in al,dx
    test al,8
    jz .high
    push ds
    push es
    push es
    pop ds
    mov ax,0a000h
    mov es,ax
    xor di,di
    xor si,si
    mov cx,16000
    rep movsd
    pop es
    pop ds
    jmp frame

; es:di top-left, al color, cx width, dx height
rect:
    push cx
    push di
    rep stosb
    pop di
    pop cx
    add di,320
    dec dx
    jnz rect
    ret
beep:
    mov al,0b6h
    out 43h,al
    mov ax,bx
    out 42h,al
    mov al,ah
    out 42h,al
    in al,61h
    or al,3
    out 61h,al
    mov byte [tone],6
    ret
silence:
    in al,61h
    and al,0fch
    out 61h,al
    ret
key:
    push ax
    push bx
    in al,60h
    mov bl,al
    and bx,7fh
    shr al,7
    xor al,1
    mov [cs:keys+bx],al
    mov al,20h
    out 20h,al
    pop bx
    pop ax
    iret
quit:
    call silence
    xor ax,ax
    mov es,ax
    cli
    mov eax,[old9]
    mov [es:9*4],eax
    sti
    mov ax,3
    int 10h
    mov ax,4c00h
    int 21h

ship:
    db 0,0,0,0,0,0,0,15,15,0,0,0,0,0,0,0
    db 0,0,0,0,0,0,0,12,12,0,0,0,0,0,0,0
    db 0,0,0,0,0,0,12,15,15,12,0,0,0,0,0,0
    db 0,0,0,0,0,0,12,15,15,12,0,0,0,0,0,0
    db 0,0,0,0,0,14,10,15,15,10,14,0,0,0,0,0
    db 0,0,15,0,0,14,10,12,12,10,14,0,0,15,0,0
    db 0,0,14,0,14,13,10,12,12,10,13,14,0,14,0,0
    db 0,0,14,14,14,14,10,10,10,10,14,14,14,14,0,0
    db 0,14,14,13,14,14,14,12,12,14,14,14,13,14,14,0
    db 14,14,14,13,13,14,14,14,14,14,14,13,13,14,14,14
    db 14,14,14,13,7,7,7,13,13,7,7,7,13,14,14,14
    db 14,13,7,7,7,14,14,13,13,14,14,7,7,7,13,14
    db 7,7,0,0,4,13,7,0,0,7,13,4,0,0,7,7
    db 0,0,0,0,5,0,0,0,0,0,0,5,0,0,0,0
    db 0,0,0,0,4,0,0,0,0,0,0,4,0,0,0,0
    db 0,0,0,0,5,0,0,0,0,0,0,5,0,0,0,0
radius db 5,9,12,14,15,17,18,19,20,21,22,23,23,24,25,25,26,26,26,27,27,27,27,28,28,28,28,28,28,28,28,28,28,27,27,27,27,26,26,26,25,25,24,23,23,22,21,20,19,18,17,15,14,12,9,5
palette:
    db 2,1,7, 4,3,15, 14,5,24, 6,2,12
    db 63,42,6, 63,19,11, 63,4,13, 31,8,43
    db 19,7,34, 34,26,49, 6,27,52, 2,38,58
    db 3,62,54, 48,17,61, 60,23,52, 62,62,63
old9 dd 0
seed dw 812
player dw 0
target dw 0
drop dw 0
tick dw 0
over db 0
score db 0
lane db 0
tone db 0
keys times 128 db 0

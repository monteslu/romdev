; Firefly Code. Light all nine lanterns in six presses. Fire 1 flips a cross.
SKY=$70
GOAL=6
cursor=$a0
held=$a1
bits=$a2
high=$a3
.include "arcade.inc"
palette: .byte $ce,$ce,$ce,$ce,$84,$2c,$0e,$00
cross: .byte 11,23,38,89,186,52,200,208,160
upper: .byte 0,0,0,0,0,1,0,1,1
positions: .byte 44,68,92,44,68,92,44,68,92
rows: .byte 48,48,48,82,82,82,116,116,116
edge: .byte 24,24,60,60,126,126,255,255,255,255,126,126,60,60,24,24
lamps:
.repeat 9,i
.word $2000+40*(50+(i/3)*34)+13+(i .mod 3)*6+((i/3)/2)*$100
.endrepeat
setup:
    lda #4
    sta cursor
    lda #$ff ^ 11 ^ 186 ^ 160
    sta bits
    lda #0
    sta high
    jmp light
update:
    lda dx
    ora dy
    beq @release
    ldx held
    bne @action
    inc held
    lda cursor
    clc
    adc dx
    clc
    adc dy
    clc
    adc dy
    clc
    adc dy
    cmp #128
    bcc :+
    clc
    adc #9
:
    cmp #9
    bcc :+
    sbc #9
:
    sta cursor
    sound 112
    jmp @action
@release:
    lda #0
    sta held
@action:
    lda press
    beq @done
    ldx cursor
    lda bits
    eor cross,x
    sta bits
    lda high
    eor upper,x
    sta high
    sound 72
    inc score
    jsr light
    lda bits
    cmp #255
    bne :+
    lda high
    beq :+
    jmp win
:
    lda score
    cmp #6
    bcc @done
    jmp lose
@done:
    rts
light:
    lda bits
    sta $a4
    lda high
    sta $a5
    ldx #0
@loop:
    lda lamps,x
    sta dst
    lda lamps+1,x
    sta dst+1
    lsr $a5
    ror $a4
    lda #0
    bcc :+
    lda #$aa
:
    stx $a6
    ldx #17
@row:
    ldy #1
    sta (dst),y
    dey
    sta (dst),y
    pha
    lda dst
    clc
    adc #40
    sta dst
    bcc :+
    inc dst+1
    lda dst+1
    cmp #$2f
    bne :+
    inc dst+1
:
    pla
    dex
    bne @row
    ldx $a6
    inx
    inx
    cpx #18
    bcc @loop
    rts
draw:
    ldx cursor
    lda positions,x
    sta px
    lda rows,x
    sta py
    sprite 0,px,py,edge
    rts

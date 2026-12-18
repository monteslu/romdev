; Moon Volley. Move the left paddle up/down. Fire 1 smashes on contact.
SKY=$80
GOAL=3
bx=$a0
by=$a1
vx=$a2
vy=$a3
rival=$a4
.include "arcade.inc"
palette: .byte $ce,$38,$1e,$0e,$74,$2c,$8e,$00
paddle: .byte 60,126,126,126,126,126,126,126,126,126,126,126,126,126,126,60
ball: .byte 60,126,255,255,255,255,126,60,0,0,0,0,0,0,0,0
setup:
    lda #10
    sta px
    lda #95
    sta py
    sta rival
serve:
    lda #95
    sta rival
    lda #77
    sta bx
    lda #92
    sta by
    lda #$ff
    sta vx
    sta vy
    rts
update:
    lda dy
    asl
    clc
    adc py
    sec
    sbc #24
    cmp #142
    bcs :+
    adc #24
    sta py
:
    lda by
    clc
    adc vy
    sta by
    cmp #25
    bcs :+
    lda #1
    sta vy
:
    lda by
    cmp #174
    bcc :+
    lda #$ff
    sta vy
:
    lda bx
    clc
    adc vx
    sta bx
    cmp #16
    bcs @away
    lda by
    sec
    sbc py
    clc
    adc #8
    cmp #24
    bcc @hit
    jsr miss
    jmp serve
@hit:
    lda fire
    asl
    adc #1
    sta vx
    sound 53
    rts
@away:
    cmp #137
    bcc @move
    lda by
    sec
    sbc rival
    clc
    adc #8
    cmp #24
    bcs @point
    lda #$ff
    sta vx
    sound 106
    rts
@point:
    inc score
    sound 40
    lda score
    cmp #3
    beq :+
    jmp serve
:
    jmp win
@move:
    lda vx
    bmi @done
    lda tick
    and #1
    bne @done
    lda by
    cmp rival
    bcc :+
    inc rival
    rts
:
    dec rival
@done:
    rts
draw:
    sprite 0,px,py,paddle
    sprite 1,#142,rival,paddle
    sprite 2,bx,by,ball
    rts

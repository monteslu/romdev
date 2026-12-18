; Dusk Sprint. Left/right steers. Hold Fire 1 for turbo.
SKY=$20
GRASS=$c4
GOAL=8
gate=$a0
dist=$a1
postL=$a2
postR=$a3
roadY=$a4
lane=$a5
.include "arcade.inc"
palette: .byte $0e,$38,$1e,$1e,$82,$48,$0e,$00
route: .byte 0,1,2,0,2,1,0,1,2,0,1
car: .byte 60,60,126,126,126,126,126,255,255,255,255,255,255,255,195,195
glass: .byte 0,0,0,60,60,60,0,0,0,0,102,102,0,0,0,0
pole: .byte 60,60,60,60,24,24,24,24,24,24,24,24,24,24,126,126
setup:
    lda #76
    sta px
    lda #157
    sta py
next:
    ldx lane
    inc lane
    lda route,x
    sta gate
    lda #0
    sta dist
    rts
update:
    lda dx
    clc
    adc px
    cmp #27
    bcc :+
    cmp #126
    bcs :+
    sta px
:
    inc dist
    lda fire
    beq :+
    inc dist
:
    lda dist
    cmp #94
    bcc @done
    lda px
    clc
    adc #13
    ldx gate
    cpx #1
    bne :+
    adc #23
:
    cpx #2
    bne :+
    sec
    sbc #24
:
    sec
    sbc #76
    cmp #27
    bcs @fail
    sound 68
    inc score
    lda score
    cmp #8
    bne next
    jmp win
@fail:
    jsr miss
    jmp next
@done:
    rts
draw:
    lda dist
    clc
    adc #62
    sta roadY
    lda dist
    lsr
    lsr
    ldx gate
    beq @center
    cpx #1
    bne :+
    eor #255
    clc
    adc #1
    jmp @offset
:
    jmp @offset
@center:
    lda #0
@offset:
    clc
    adc #76
    sta postL
    sta postR
    lda dist
    lsr
    lsr
    lsr
    clc
    adc #6
    tax
:
    inc postR
    dec postL
    dex
    bne :-
    sprite 0,px,py,glass
    sprite 1,px,py,car
    sprite 2,postL,roadY,pole
    sprite 3,postR,roadY,pole
    rts

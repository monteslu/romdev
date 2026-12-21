; Mist Wing. Move horizontally and hold Fire 1 to defend the valley.
SKY=$70
GOAL=8
ex=$a0
ey=$a1
bx=$a2
by=$a3
lane=$a4
.include "arcade.inc"
palette: .byte $0e,$ac,$48,$1e,$92,$54,$1e,$00
route: .byte 76,32,115,68,47,129,102,23,75,43,94,113,67
wing: .byte 0,24,24,60,60,60,126,126,255,255,255,195,129,0,0,0
engine: .byte 0,0,0,24,24,0,0,0,0,0,0,60,60,24,24,0
drone: .byte 0,66,36,60,126,255,189,255,255,126,66,66,129,0,0,0
bolt: .byte 24,60,60,60,24,24,0,0,0,0,0,0,0,0,0,0
setup:
    lda #76
    sta px
    lda #166
    sta py
spawn:
    ldx lane
    inc lane
    lda route,x
    sta ex
    lda #20
    sta ey
    lda #0
    sta by
    rts
update:
    lda dx
    asl
    clc
    adc px
    cmp #152
    bcs :+
    sta px
:
    inc ey
    lda ey
    cmp #168
    bcc :+
    jsr miss
    jmp spawn
:
    lda by
    bne @flight
    lda fire
    beq @done
    lda px
    sta bx
    sound 84
    lda #165
@flight:
    sec
    sbc #4
    sta by
    cmp #10
    bcs :+
    lda #0
    sta by
    rts
:
    sec
    sbc ey
    clc
    adc #6
    cmp #18
    bcs @done
    lda bx
    sec
    sbc ex
    clc
    adc #6
    cmp #13
    bcs @done
    sound 47
    inc score
    lda score
    cmp #GOAL
    bne spawn
    jmp win
@done:
    rts
draw:
    sprite 0,px,py,engine
    sprite 1,px,py,wing
    sprite 2,ex,ey,drone
    sprite 3,bx,by,bolt
    lda by
    bne :+
    sta GTIA_BASE+3
:
    rts

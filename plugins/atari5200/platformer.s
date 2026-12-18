; Sunspire. Left/right to run. Tap Fire 1 to jump to the next bluff.
SKY=$90
GOAL=5
vy=$a0
ground=$a1
last=$a2
.include "arcade.inc"
palette: .byte $0e,$38,$cc,$16,$c4,$dc,$2e,$00
tops: .byte 141,120,99,112,91,70
starts: .byte 1,27,53,79,105,131
suit: .byte 60,126,255,255,255,126,60,24,60,126,255,90,60,60,102,102
visor: .byte 0,0,0,63,59,63,0,0,60,126,255,0,0,0,0,0
setup:
    lda #10
    sta px
    lda tops
    sta py
    lda #1
    sta ground
    lda #0
    sta vy
    rts
update:
    lda press
    and ground
    beq :+
    lda #$f9
    sta vy
    sound 57
:
    lda dx
    clc
    adc px
    cmp #151
    bcs :+
    sta px
:
    lda py
    sta last
    clc
    adc vy
    sta py
    lda tick
    and #1
    beq :+
    lda vy
    cmp #8
    beq :+
    inc vy
:
    lda #0
    sta ground
    ldx #5
@check:
    lda px
    sec
    sbc starts,x
    cmp #20
    bcs @next
    lda tops,x
    cmp last
    bcc @next
    lda py
    cmp tops,x
    bcc @next
    lda tops,x
    sta py
    inc ground
    lda #0
    sta vy
    cpx score
    bcc :+
    beq :+
    stx score
    sound 77
:
    lda px
    cmp #141
    bcc @done
    jmp win
@next:
    dex
    bpl @check
    lda py
    cmp #177
    bcc @done
    jsr miss
    jmp setup
@done:
    rts
draw:
    sprite 0,px,py,visor
    sprite 1,px,py,suit
    rts

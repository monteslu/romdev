GTIA_BASE=$d000
; Atari 8-bit arcade kernel. 160 x 192 four-color playfield plus four GTIA players.
; Fire 1 = RetroPad B. The CPU owns the display and audio (no BIOS interrupts).
px=$80
py=$81
score=$82
lives=$83
mode=$84                    ; 1 play, 2 loss, 3 victory
tick=$85
fire=$86
press=$87
dx=$88
dy=$89
started=$8a
tone=$8b
duration=$8c
src=$90
dst=$92
oldY=$94
; Game-specific state starts at $a0.
.macro sprite num, xpos, ypos, art
    lda xpos
    clc
    adc #48
    sta $d000+num
    ldx oldY+num
    lda #0
    .repeat 16,j
    sta $1400+num*$100+32+j,x
    .endrepeat
    ldx ypos
    stx oldY+num
    .repeat 16,j
    lda art+j
    sta $1400+num*$100+32+j,x
    .endrepeat
.endmacro
.macro sound pitch
    lda #pitch
    sta tone
    lda #10
    sta duration
.endmacro
.segment "FOOTER"
.word start
.byte 0,4
.word init
.segment "CODE"
init: rts
.segment "RODATA"
display:
    .byte $70,$70,$70,$4e
    .word $2000
    .res 95,$0e
    .byte $4e
    .word $3000
    .res 95,$0e
    .byte $41
    .word display
direction: .byte 0,1,$ff,0
melody:
    .byte 121,0,96,81,91,0,108,0,136,108,0,91,81,0,96,0
    .byte 121,0,96,72,81,0,91,0,144,0,121,108,96,0,108,0
checks:
    .byte 0,0,1,3,7,14,156,248,112,32,0,0,0,0,0,0
crosses:
    .byte 0,0,129,195,102,60,24,60,102,195,129,0,0,0,0,0
picture:
    .include "scenery.inc"
.segment "CODE"
start:
    sei
    cld
    ldx #$ff
    txs
    lda #0
    sta $d40e
    sta $d20e
    sta $d208
    lda #7
    sta $d20f
    lda #4
    sta $d01f
reset:
    lda #0
    sta $d400
    ldx #0
    sta $d008
@clear:
    sta $1400,x
    sta $1500,x
    sta $1600,x
    sta $1700,x
    sta $80,x
    inx
    bpl @clear
@more:
    sta $1400,x
    sta $1500,x
    sta $1600,x
    sta $1700,x
    inx
    bne @more
    lda #<picture
    sta src
    lda #>picture
    sta src+1
    stx dst
    lda #$20
    sta dst+1
@chunk:
    ldy #0
    lda (src),y
    beq @done
    tax
    iny
    lda (src),y
    ldy #0
@write:
    sta (dst),y
    iny
    dex
    bne @write
    tya
    clc
    adc dst
    sta dst
    bcc :+
    inc dst+1
:
    lda dst+1
    cmp #$2f
    bne :+
    inc dst+1
:
    lda src
    clc
    adc #2
    sta src
    bcc @chunk
    inc src+1
    bne @chunk
@done:
    lda #<display
    sta $d402
    lda #>display
    sta $d403
    lda #$10
    sta $d407
    lda #2
    sta $d01d
    lda #1
    sta $d01b
    sta mode
    lda #3
    sta lives
    ldx #7
@colors:
    lda palette,x
    sta $d012,x
    dex
    bpl @colors
    jsr setup
    jsr draw
    lda #$3e
    sta $d400
    lda #0
    jsr hud
frame:
    ; One update per display tick. Start during vertical blank.
    lda $d40b
    cmp #110
    bcs frame
@wait:
    lda $d40b
    cmp #110
    bcc @wait
    lda $d010
    eor #1
    and #1
    tax
    eor fire
    and #1
    stx fire
    and fire
    sta press
    lda $d300             ; PORTA, active low UDLR in bits 0..3
    and #3
    tax
    lda direction,x
    sta dy
    lda $d300
    lsr
    lsr
    and #3
    tax
    lda direction,x
    sta dx
    lda mode
    cmp #1
    beq @active
    lda press
    beq @audio
@release:
    lda $d010
    beq @release
    jmp reset
@active:
    lda dx
    ora dy
    ora fire
    ora started
    beq @audio
    lda #1
    sta started
    inc tick
    jsr update
    jsr hud
    lda mode
    cmp #1
    bne @audio
    jsr draw
@audio:
    lda duration
    beq :+
    lda tone
    sta $d200
    dec duration
    lda tone
    clc
    adc #2
    sta tone
:
    lda duration
    ora #$a0
    sta $d201
    lda tick
    lsr
    lsr
    lsr
    tax
    lda melody,x
    sta $d202
    beq @silent
    lda mode
    cmp #1
    bne @silent
    lda tick
    and #7
    cmp #5
    bcs @silent
    lsr
    eor #3
    ora #$a0
    bne @music
@silent:
    lda #0
@music:
    sta $d203
    ; Sky gradient, updated every two lines outside the visible HUD.
    lda $d40b
    cmp #110
    bcc @sky
@wrap:
    lda $d40b
    cmp #110
    bcs @wrap
@sky:
    lda $d40b
    cmp #109
    bcs @end
 .ifdef GRASS
    cmp #53
    bcc :+
    lda #GRASS
    sta $d01a
    jmp @sky
:
 .endif
    lsr
    lsr
    lsr
    lsr
    and #6
    ora #SKY
    sta $d01a
    jmp @sky
@end:
    lda #0
    sta $d01a
    jmp frame
hud:
    ldx #0
@score:
    lda #$55
    cpx score
    bcs :+
    lda #$ff
:
    sta $2142,x
    sta $216a,x
    sta $2192,x
    inx
    cpx #GOAL
    bcc @score
    ldx #2
@hearts:
    lda #0
    cpx lives
    bcs :+
    lda #$aa
:
    sta $2163,x
    sta $218b,x
    sta $21b3,x
    dex
    bpl @hearts
    rts
miss:
    sound 200
    dec lives
    beq lose
    rts
lose:
    lda #2
    sta mode
    sound 221
    lda #$38
    sta $d012
    sprite 0,#76,#84,crosses
    jmp over
win:
    lda #3
    sta mode
    sound 41
    lda #$da
    sta $d012
    sprite 0,#76,#84,checks
over:
    lda #0
    sta $d001
    sta $d002
    sta $d003
    lda #1
    sta $d008
    lda #120
    sta $d000
    rts

faceindex: .byte 2,0,3,1
; Suzy draws literal 2 bpp sprites. Pen zero is transparent. The
; hardware scales the fox to the depth of the selected grid cell.
actors:
 stz VIDBASL
 lda page
 sta VIDBASH
 ldx #6
@items:
 stx item
 lda score
 and bits,x
 bne @collected
 txa
 asl
 tax
 lda gems,x
 pha
 lda gems+1,x
 tax
 pla
 jsr lookup
 ldy #3
 lda (ptr),y
 and #3
 bne @empty
 lda (ptr)
 sec
 sbc camx
 cmp #81
 bcs @empty
 asl
 sec
 sbc #4
 sta scbx
 lda #0
 sbc #0
 sta scbx+1
.ifdef FOX_HOLLOW
 ldx item
 jsr fhDrift
 clc
 adc scbx
 sta scbx
.endif
 ldy #1
 lda (ptr),y
 sec
 sbc camy
 cmp #111
 bcs @empty
 sec
 sbc #9
 sta scby
 lda #0
 sbc #0
 sta scby+1
 lda frame
 and #4
 beq :+
 inc scby
 bne :+
 inc scby+1
: jsr gem
@empty:
 lda #$66
 bra @hud
@collected:
 lda #$ef
@hud:
 sta pens+1
 lda #<pip
 sta image
 lda #>pip
 sta image+1
 lda item
 asl
 asl
 asl
 clc
 adc #2
 sta scbx
 stz scbx+1
 lda #2
 sta scby
 stz scby+1
 jsr sprite
 ldx item
 dex
 bmi :+
 jmp @items
:
 lda mid
 sec
 sbc camx
 asl
 sec
 sbc #6
 sta scbx
 stz scbx+1
 lda phase
 sec
 sbc camy
 sta scby
 lda wet
 bne @dry
 lda leap
 bne @dry
 jsr ripple
@dry:
 lda #$df
 sta pens+1
 lda #<fox
 sta image
 lda #>fox
 sta image+1
 lda phase
 lsr
 lsr
 lsr
 tax
 lda scales,x
 sta scbsize
 sta scbsize+2
 lda scalehi,x
 sta scbsize+1
 sta scbsize+3
 lda scby
 sec
 sbc heights,x
 ldx leap
 sec
 sbc arc,x
 sta scby
 lda #0
 sbc #0
 sta scby+1
 lda #0
 ldx walk
 beq :+
 lda #4
: ldx leap
 beq :+
 lda #8
: ora face
 tax
 lda poseslo,x
 sta ptr
 lda poseshi,x
 sta ptr+1
 ; Clip each group of four pixels independently at the tree line.
 ldx #0
 ldy #0
@copy:
 lda (ptr),y
 sta fox+1,x
 iny
 lda (ptr),y
 sta fox+2,x
 iny
 lda (ptr),y
 sta fox+3,x
 iny
 txa
 clc
 adc #5
 tax
 cpy #54
 bne @copy
 ldy #2
@stripe:
 lda (hero),y
 sta tmp
 ldx leap
 lda arc,x
 sta arcval
 tax
 lda band,x
 sta tmp+1
 tya
 clc
 adc #84
 tax
 stz tmp+2
@mask:
 phy
 ldy tmp+1
 lda bits,y
 and tmp
 beq :+
 stz fox,x
: ply
 txa
 sec
 sbc #5
 tax
 inc tmp+2
 lda tmp+2
 clc
 adc arcval
 lsr
 lsr
 sta tmp+1
 cpx #90
 bcc @mask
 iny
 cpy #5
 bne @stripe
 lda leap
 ora wet
 bne :+
 ; End the literal sprite three scanlines early when wading.
 stz fox+75
: jsr sprite
 lda #5
 sta fox+75
 stz scbsize
 stz scbsize+2
 lda #1
 sta scbsize+1
 sta scbsize+3
 lda score
 cmp #127
 beq parade
 rts
; All seven crystals circle the fox after the final pickup.
parade:
 ldx #6
@next:
 stx item
 lda frame
 clc
 adc spacing,x
 and #31
 tax
 lda mid
 sec
 sbc camx
 asl
 clc
 adc orbitx,x
 sta scbx
 stz scbx+1
 lda phase
 sec
 sbc camy
 clc
 adc orbity,x
 sta scby
 stz scby+1
 jsr gem
 ldx item
 dex
 bpl @next
 rts
spacing: .byte 0,5,9,14,18,23,27
orbitx: .byte 252,1,6,10,14,17,19,21,21,21,19,17,14,10,6,1,252,247,242,238,234,231,229,227,227,227,229,231,234,238,242,247
orbity: .byte 223,223,224,225,226,228,230,232,234,236,238,240,242,243,244,245,245,245,244,243,242,240,238,236,234,232,230,228,226,225,224,223
gem:
 lda #<diamond
 sta image
 lda #>diamond
 sta image+1
 lda #$ef
 sta pens+1
.ifdef FOX_HOLLOW
 ldx item
 lda bits,x
 and fhGuards
 beq :+
 lda #$df
 sta pens+1
:
.endif
 jmp sprite
ripple:
 lda #<waves
 sta image
 lda #>waves
 sta image+1
 lda #$4f
 sta pens+1
 dec scby
 dec scby
 dec scby
 jsr sprite
 inc scby
 inc scby
 inc scby
 rts
arcval=$a3
arc: .byte 0,4,8,10,10,8,4
band: .byte 0,0,0,0,1,1,1,1,2,2,2

poseslo:
.repeat 12,I
.byte <(poses+54*I)
.endrepeat
poseshi:
.repeat 12,I
.byte >(poses+54*I)
.endrepeat
scales:
.repeat 32,I
.byte <(224+I*2)
.endrepeat
scalehi:
.repeat 32,I
.byte >(224+I*2)
.endrepeat
heights:
.repeat 32,I
.byte (224+I*2)*18/256
.endrepeat
pip:
.byte 3,$05,$00,3,$1e,$40,3,$1a,$40,3,$05,$00,0
diamond:
.byte 3,$01,$40,3,$07,$90,3,$1f,$a4,3,$7e,$a9
.byte 3,$1a,$a4,3,$06,$90,3,$01,$40,0
waves:
.byte 5,$50,0,$05,0,5,$0a,$50,$a0,0,5,0,$0a,0,0,0
sprite:
 lda #<scb
 sta SCBNEXTL
 lda #>scb
 sta SCBNEXTH
 lda #1
 sta SPRGO
 stz SDONEACK
: stz CPUSLEEP
 lda SPRSYS
 lsr
 bcs :-
 stz SDONEACK
 rts
scb: .byte $45,$90,$20
 .word 0
image: .word fox
scbx: .word 0
scby: .word 0
scbsize: .word 256,256
pens: .byte $01,$df,0,0,0,0,0,0
fox:
.repeat 18
.byte 5,0,0,0,0
.endrepeat
.byte 0
poses: .incbin "fox.bin"

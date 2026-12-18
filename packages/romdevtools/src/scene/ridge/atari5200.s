.segment "FOOTER"
.byte $ff
.word boot
.segment "BOOT"
boot:
 sei
 cld
 ldx #255
 txs
 inx
 stx $d40e
 stx $e80e
 stx $e808
 stx $d400
copy: .repeat 44,i
 lda $4000+i*256,x
 sta $400+i*256,x
 .endrepeat
 inx
 bne :+
 jmp done
: jmp copy
done:
 jmp play

.segment "GAME"
ANTIC=1
base=$71
depth=$72
row=$73
scroll=$74
oldY=$75
beat=$76
note=$77
chime=$78
sprite=$79
dl=$3802
low=$3900
high=$3940
play:
 jmp begin
.include "ridge.inc"
begin:
 lda #7
 sta $e80f
 lda #4
 sta $c01f
 lda #2
 sta $c01d
 lda #1
 sta $c01b
 lda #$30
 sta $d407
 lda #0
 sta $e80b
 sta oldY
 sta beat
 sta note
 sta chime
 tax
: lda #126
 sta $3a00,x
 lda #0
 sta $3400,x
 sta $3500,x
 sta $3600,x
 sta $3700,x
 inx
 bne :-
 lda #17
 sta beat
 ldx #8
: lda colors,x
 sta $c012,x
 dex
 bpl :-
 jsr init
loop:
 lda $d40b
 cmp #110
 bcs loop
: lda $d40b
 cmp #110
 bcc :-
 jsr input
 jsr tick
 jsr location
 jsr screen
.ifdef FOX_HOLLOW
 ldx fhRound
 lda fhSeason,x
 sta $c018
 ldx fhLives
 lda fhFur,x
 sta $c013
.endif
 jsr draw
 jsr sound
 lda #$3e
 sta $d400
 jmp loop
colors: .byte $0e,$36,$00,$00,$98,$c2,$ca,$1e,$82
.ifdef FOX_HOLLOW
fhSeason: .byte $ca,$2a,$9e
fhFur: .byte 0,$42,$28,$36
.endif
input:
 lda #0
 sta buttons
 lda $e800
 cmp #87
 bcs :+
 lda #8
 sta buttons
: cmp #143
 bcc :+
 lda #2
 sta buttons
: lda $e801
 cmp #87
 bcs :+
 inc buttons
: cmp #143
 bcc :+
 lda buttons
 ora #4
 sta buttons
: sta $e80b
 lda $c010
 and #1
 bne :+
 lda buttons
 ora #16
 sta buttons
: lda $e80f
 and #8
 bne :+
 lda buttons
 ora #32
 cmp #48
 bcc @save
 lda #64
@save:
 sta buttons
: rts

bank:
 ; Hold world heading while the camera moves around the fox.
 ldx lastview
 bmi @initial
 lda face
 clc
 adc angles,x
 ldx yaw
 sec
 sbc angles,x
 and #7
 sta face
@initial:
 lda yaw
 sta lastview
 lsr
 lsr
 and #12
 tax
 lda $bfc0,x
 lda yaw
 and #12
 tax
 lda $bfd0,x
 lda yaw
 and #3
 .repeat 5
 asl
 .endrepeat
 clc
 adc #$40
 sta base
 ora #$10
 sta page+1
 lda base
 ora #$1d
 sta rows+2
 rts
compact:
page:
 ora #$50
 sta ptr+1
 lda (ptr),y
 sta px
 lda #0
 sta px+1
 lda ptr+1
 ora #4
 sta ptr+1
 lda (ptr),y
 sta py
 lda ptr+1
 clc
 adc #4
 sta ptr+1
 lda (ptr),y
 and #1
 sta py+1
 lda (ptr),y
 lsr
 sta depth
 rts

screen:
 lda base
 ora #12
 sta $d409
 lda cam
 and #3
 eor #3
 clc
 adc #1
 sta $d404
 lda cam
 lsr
 lsr
 clc
 adc #61
 sta scroll
 lda cam+2
 and #7
 sta $d405
 lda cam+2
 lsr
 lsr
 lsr
 sta row
 ; ANTIC fetches a 44-character strip including both scroll margins.
 ldx #0
 lda base
 tay
 lda scroll
: sta low,x
 pha
 tya
 sta high,x
 pla
 clc
 adc #64
 bcc :+
 iny
: inx
 cpx #46
 bcc :--
 ldx #6
eachGem:
 lda gems
 and bits,x
 bne nextGem
rows:
 ldy $5dc0,x
 lda scroll
 clc
 adc crystalLo,x
 sta low,y
 lda base
 adc crystalHi,x
 sta high,y
.ifdef FOX_HOLLOW
 lda bits,x
 and fhGuards
 beq nextGem
 ; The bat scan row starts $240 bytes beyond the crystal row.
 clc
 lda low,y
 adc #$40
 sta low,y
 lda high,y
 adc #2
 sta high,y
.endif
nextGem:
 dex
 bpl eachGem
 ldy #3
 lda #$70
 sta dl-2
 sta dl-1
 lda #$44
 sta dl
 lda #0
 sta dl+1
 lda #$3a
 sta dl+2
 ldx #6
@hud:
 lda gems
 and bits,x
 bne @doneHud
.ifdef FOX_HOLLOW
 lda bits,x
 and fhGuards
 beq :+
 lda #252
 bne @showHud
:
.endif
 lda #126
 bne @showHud
@doneHud: lda #255
@showHud: sta $3a00,x
 dex
 bpl @hud
 ldx row
: lda #$74
 sta dl,y
 lda low,x
 sta dl+1,y
 lda high,x
 sta dl+2,y
 iny
 iny
 iny
 inx
 cpy #78
 bcc :-
 lda #$54
 sta dl+75
 lda #$41
 sta dl+78
 lda #<(dl-2)
 sta dl+79
 sta $d402
 lda #>(dl-2)
 sta dl+80
 sta $d403
 rts
crystalLo: .byte $c0,0,64,128,192,0,64
crystalHi: .byte $1b,$1c,$1c,$1c,$1c,$1d,$1d

draw:
 lda sx
 clc
 adc #44
 sta $c000
 sta $c001
 sec
 sbc #2
 sta $c002
 clc
 adc #8
 sta $c003
 ldx oldY
 lda #0
 .repeat 28,i
 sta $3400+i,x
 sta $3500+i,x
 sta $3600+i,x
 sta $3700+i,x
 .endrepeat
 lda frame
 lsr
 clc
 adc #>sprites
 sta sprite+1
 lda frame
 and #1
 ror
 ror
 sta sprite
 ldx jump
 lda sy
 sec
 sbc arc,x
 clc
 adc #5
 sta oldY
 tax
 ldy #0
@pixel:
 .repeat 4,i
 lda (sprite),y
 sta $3400+i*256,x
 tya
 clc
 adc #32
 tay
 .endrepeat
 tya
 sec
 sbc #127
 tay
 inx
 cpy #24
 bcc @pixel
 lda wet
 bne @end
 cpy #28
 bcc @pixel
@end:
 lda mask
 beq @done
 ldx oldY
 ldy #28
@clip:
 tya
 sec
 sbc #7
 tay
 lsr mask
 bcc @skip
 lda #0
 .repeat 7,j
 .repeat 4,i
 sta $3400+i*256+27-j,x
 .endrepeat
 .endrepeat
@skip:
 txa
 sec
 sbc #7
 tax
 cpy #0
 bne @clip
@done:
 rts
ping:
 lda #18
 sta chime
 rts
sound:
 inc beat
 lda beat
 cmp #18
 bcc :+
 lda #0
 sta beat
 inc note
 lda note
 and #31
 tax
 lda tune,x
 sta $e800
 lda bass,x
 sta $e804
: ldx beat
 lda env,x
 sta $e801
 lda #$a2
 sta $e805
 lda chime
 beq :+
 dec chime
 lsr
 lsr
 lsr
 tax
 lda bell,x
 sta $e802
 lda #$a4
: sta $e803
 rts
bell: .byte 45,60,72
env: .byte $a2,$a4,$a4,$a4,$a3,$a3,$a3,$a3,$a2,$a2,$a2,$a2,$a2,$a1,$a1,$a1,$a1,$a0
tune: .byte 121,96,81,72,81,96,108,121,144,121,96,81,91,108,121,144
 .byte 121,96,81,60,72,81,96,108,136,108,91,81,96,108,121,121
bass: .byte 243,243,193,193,162,162,216,216,193,193,243,243,182,182,216,216
 .byte 243,243,193,193,144,144,162,162,182,182,216,216,193,193,243,243
center: .word 80,108
bounds: .word 96,160
.align 256
sprites: .incbin "fox.bin"
.align 1024
heights: .incbin "terrain.bin"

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
base=$71
row=$73
oldY=$75
beat=$76
note=$77
chime=$78
sprite=$79
dl=$3802
play:
 jmp begin
.include "swim.inc"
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
 lda #0
 sta yaw
 sta bankHi
 lda #$10
 sta page
 lda #$70
 sta dl
 sta dl+1
 lda #$4d
 sta dl+2
 lda #0
 sta dl+3
 ldx #94
 lda #$0d
: sta dl+5,x
 dex
 bpl :-
 lda #$41
 sta dl+100
 lda #<dl
 sta dl+101
 sta $d402
 lda #>dl
 sta dl+102
 sta $d403
loop:
 jsr input
 jsr tick
 jsr tick
 inc yaw
 lda yaw
 cmp #60
 bcc :+
 lda #0
 sta yaw
: jsr bank
 lda page
 eor #$30
 sta page
 cmp #$10
 beq toLow
 ldx #0
hi:
 .repeat 9,i
 lda $4600+i*256,x
 sta $2600+i*256,x
 .endrepeat
 inx
 beq copied
 jmp hi
toLow:
 ldx #0
lo:
 .repeat 9,i
 lda $4600+i*256,x
 sta $1600+i*256,x
 .endrepeat
 inx
 beq copied
 jmp lo
copied:
 lda scene
 lsr
 cmp #60
 bcc :+
 sbc #60
: jsr bank

 lda page
 cmp #$10
 beq skyLow
 ldx #0
skyHigh:
 .repeat 6,i
 lda $4000+i*256,x
 sta $2000+i*256,x
 .endrepeat
 inx
 bne skyHigh
 beq skyEnd
skyLow:
 ldx #0
skyCopy:
 .repeat 6,i
 lda $4000+i*256,x
 sta $1000+i*256,x
 .endrepeat
 inx
 bne skyCopy
skyEnd:
 jsr ripple
: lda $d40b
 cmp #110
 bcs :-
: lda $d40b
 cmp #110
 bcc :-
 lda page
 sta dl+4
 lda #$36
 ldx deep
 beq :+
 lda #$98
: sta $c013
 lda #20
 jsr bank
 jsr draw
 jsr sound
 lda #$3e
 sta $d400
 jmp loop
page=$80
yaw=$81
bankHi=$82
dst=$83
src=$85
src2=$87
counter=$89
offset=$8a
colors: .byte $0e,$36,$00,$00,$86,$98,$0e,$0e,$82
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
 sta bankHi
 lsr
 lsr
 and #12
 tax
 lda $bfc0,x
 lda bankHi
 and #12
 tax
 lda $bfd0,x
 lda bankHi
 and #3
 .repeat 5
 asl
 .endrepeat
 clc
 adc #$40
 sta base
 ldy #0
 ldx #0
: clc
 tya
 adc base
 cpy #6
 bcs :+
 sta skyHigh+2,x
 sta skyCopy+2,x
: clc
 adc #6
 sta lo+2,x
 sta hi+2,x
 iny
 inx
 inx
 inx
 inx
 inx
 inx
 cpx #54
 bcc :--
 rts
ripple:
 lda swell
 jsr bank
 lda base
 ora #$10
 sta src+1
 clc
 adc #4
 sta src2+1
 lda #0
 sta src
 sta src2
 lda ringY
 lsr
 sec
 sbc #13
 sta counter
 lda ringX
 lsr
 lsr
 sta offset
 lda #26
 sta row
next:
 ldx counter
 cpx #96
 bcs allDone
 lda rowLo,x
 clc
 adc offset
 sta dst
 lda rowHi,x
 adc page
 sta dst+1
 sec
 lda dst
 sbc #16
 sta dst
 bcs :+
 dec dst+1
: lda offset
 cmp #16
 bcs :+
 lda #16
 sec
 sbc offset
 tay
 jmp split
: ldy #0
split:
 tya
 clc
 adc offset
 cmp #56
 bcs advance
 lda (src),y
 beq skip
 eor #255
 and (dst),y
 ora (src2),y
 sta (dst),y
skip:
 iny
 cpy #32
 bcc split
advance:
 inc counter
 lda src
 clc
 adc #32
 sta src
 sta src2
 bcc :+
 inc src+1
 inc src2+1
: dec row
 bne next
allDone:
 rts
draw:
 lda swX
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

 lda swY
 clc
 adc #13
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

 cpy #28
 bcc @pixel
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

sprites=$5000

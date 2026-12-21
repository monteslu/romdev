.setcpu "65C02"
.segment "VECTORS"
.word nmi,reset,irq
.segment "CODE"
stamp=$01
last=$02
visible=$03
hidden=$04
shift=$05
page=$06
dst=$0a
src=$0c
xx=$10
yy=$11
rows=$14
cols=$15
tmp=$17
pad=$18
angle=$20
beat=$25
note=$26

nmi: inc stamp
irq: rti

; Latch the serial flash page number through VIA port A.
select:
 ora #$80
 sta shift
 stz $2801
 ldx #8
: asl shift
 lda #0
 rol
 asl
 sta $2801
 ora #1
 sta $2801
 dex
 bne :-
 ora #4
 sta $2801
 stz $2801
 rts

reset:
 sei
 cld
 ldx #$ff
 txs
 stz $2005
 stz $2007
 ldx #0
: stz 0,x
 inx
 bne :-
 lda #7
 sta $2803
 stz $2801
; Prime the GRAM window with a 1x1 blit into the hidden page.
upload:
 lda page
 clc
 adc #96
 jsr select
 lda page
 lsr
 lsr
 ora #8
 sta $2005
 lda #1
 sta $2007
 stz $4000
 stz $4001
 lda page
 lsr
 lda #0
 ror
 sta $4002
 lda page
 lsr
 lsr
 lda #0
 ror
 sta $4003
 lda #1
 sta $4004
 sta $4005
 sta $4006
 nop
 nop
 stz $2007
 ldx #0
copy:
 .repeat 64,k
 lda $8000+k*256,x
 sta $4000+k*256,x
 .endrepeat
 inx
 beq :+
 jmp copy
: inc page
 lda page
 cmp #24
 beq :+
 jmp upload
: jsr audio
 jsr init
 lda #4
 sta $2007
 lda stamp
 sta last
loop:
 lda $2009
 lda $2008
 eor #255
 sta pad
 lda $2008
 eor #255
 ora pad
 tax
 and #48
 beq :+
 lda #16
: sta buttons
 txa
 and #15
 tax
 lda dirs,x
 ora buttons
 sta buttons
 jsr tick
 jsr music
 lda swTime
 and #15
 sta angle
 lda visible
 eor #2
 asl
 asl
 ora #48
 sta hidden
 lda visible
 ora #$95
 sta $2007
 lda angle
 lsr
 lsr
 ora hidden
 sta $2005
 lda #64
 sta $4004
 sta $4005
 .repeat 4,i
 lda angle
 lsr
 lda #0
 ror
 ora #64*(i .mod 2)
 sta $4002
 lda angle
 lsr
 lsr
 lda #0
 ror
 ora #64*(i/2)
 sta $4003
 lda #64*(i .mod 2)
 sta $4000
 lda #64*(i/2)
 sta $4001
 lda #1
 sta $4006
 ldy #6
: ldx #0
: dex
 bne :-
 dey
 bne :--
 .endrepeat
 ldx scene
 lda horizonBank,x
 sta angle
 lda angle
 lsr
 lsr
 ora hidden
 sta $2005
 lda #64
 sta $4004
 lda #53
 sta $4005
 .repeat 2,i
 lda angle
 lsr
 lda #0
 ror
 ora #64*(i .mod 2)
 sta $4002
 lda angle
 lsr
 lsr
 lda #0
 ror
 ora #64*(i/2)
 sta $4003
 lda #64*(i .mod 2)
 sta $4000
 lda #64*(i/2)
 sta $4001
 lda #1
 sta $4006
 ldy #4
: ldx #0
: dex
 bne :-
 dey
 bne :--
 .endrepeat
 lda visible
 ora #$24
 sta $2007
 lda swell
 jsr select
 lda #$80
 sta src+1
 stz src
 ldx ringX
 lda scaleX,x
 sta xx
 ldx ringY
 lda scaleY,x
 sec
 sbc #24
 sta yy
 lda #48
 sta rows
waveRow:
 lda yy
 bmi nextPic
 lsr
 ora #$40
 sta dst+1
 lda #0
 ror
 sta dst
 ldy #0
 lda (src),y
 sta cols
 beq advance
: iny
 lda (src),y
 clc
 adc xx
 tax
 iny
 txa
 bmi skip
 lda (src),y
 phy
 pha
 txa
 tay
 pla
 sta (dst),y
 ply
skip:
 dec cols
 dec cols
 bne :-
advance:
 tya
 sec
 adc src
 sta src
 bcc :+
 inc src+1
: inc yy
 dec rows
 bne waveRow
nextPic:
 lda #120
 jsr select
 lda frame
 asl
 ora #$80
 sta src+1
 stz src
 ldx swX
 lda scaleX,x
 sec
 sbc #8
 sta xx
 ldx swY
 lda scaleY,x
 sec
 sbc #21
 sta yy
 lda #16
 jsr stampPic
wait:
 lda stamp
 sec
 sbc last
 cmp #2
 bcc wait
 lda stamp
 sta last
 lda visible
 eor #2
 sta visible
 ora #4
 sta $2007
 jmp loop


horizonBank: .byte 0,0,0,0,0,0,1,1,1,1,1,2,2,2,2,2,3,3,3,3,3,3,4,4,4,4,4,5,5,5,5,5,6,6,6,6,6,6,7,7,7,7,7,8,8,8,8,8,9,9,9,9,9,9,10,10,10,10,10,11,11,11,11,11,12,12,12,12,12,12,13,13,13,13,13,14,14,14,14,14,15,15,15,15,15,15,16,16,16,16,16,17,17,17,17,17,18,18,18,18,18,18,19,19,19,19,19,20,20,20,20,20,21,21,21,21,21,21,22,22,22,22,22,23,23,23,23,23
dirs: .byte 0,2,8,0,4,6,12,4,1,3,9,1,0,2,8,0
stampPic:
 sta cols
 lda #32
 sta rows
row:
 lda yy
 lsr
 ora #$40
 sta dst+1
 lda #0
 ror
 sta dst
 ldy cols
 dey
: lda (src),y
 beq next
 sta tmp
 tya
 clc
 adc xx
 bmi next
 phy
 tay
 lda tmp
 sta (dst),y
 ply
next:
 dey
 bpl :-
 lda src
 clc
 adc cols
 sta src
 bcc :+
 inc src+1
: inc yy
 dec rows
 bne row
 rts
; Two phase-continuous sine voices. The ACP updates the DAC independently
; of the scene upload and rendering budget on the main processor.
audio:
 ldx #0
: lda wave,x
 sta $3300,x
 lda engine,x
 sta $3200,x
 stz $3000,x
 inx
 bne :-
 stz $3ffc
 lda #2
 sta $3ffd
 sta $3fff
 lda #sample-engine
 sta $3ffe
 lda #255
 sta $2006
 stz $2000
 rts
engine:
 cli
 jmp $0201
sample:
 clc
 lda $04
 adc $10
 sta $04
 lda $05
 adc $11
 sta $05
 tax
 clc
 lda $06
 adc $12
 sta $06
 lda $07
 adc $13
 sta $07
 tay
 clc
 lda $0300,x
 adc $0300,y
 eor #128
 sta $8000
 rti
music:
 lda beat
 beq :+
 dec beat
 rts
: lda #6
 sta beat
 ldx note
 lda melody,x
 sta $3010
 lda melody+1,x
 sta $3011
 txa
 lsr
 lsr
 and #14
 tax
 lda bass,x
 sta $3012
 lda bass+1,x
 sta $3013
 lda note
 clc
 adc #2
 and #63
 sta note
 rts
melody:
 .word 1221,1538,1828,2304,2053,1828,1538,1370
 .word 1221,1538,1828,2053,2304,2053,1828,1538
 .word 1152,1370,1725,2053,2304,2053,1725,1370
 .word 1026,1370,1538,1828,2053,1828,1538,1370
bass:
 .word 610,457,484,576,576,431,513,457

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
ptr=$08
dst=$0a
src=$0c
cx=$0e
cy=$0f
xx=$10
yy=$11
gx=$12
gy=$13
rows=$14
cols=$15
idx=$16
tmp=$17
pad=$18
jump=$19
timer=$1a
dir=$1b
rotation=$1c
pose=$1d
lift=$1e
wet=$1f
angle=$20
score=$21
cell=$22
air=$24
beat=$25
note=$26
ry=$27
mask=$28
left=$29
center=$2a
right=$2b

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
 jsr restart
 lda #4
 sta $2007
 lda stamp
 sta last
loop:
 jsr controls
 jsr music
 lda angle
 jsr select
 lda visible
 eor #2
 asl
 asl
 ora #48
 sta hidden
 lda visible
 ora #$95
 sta $2007
 lda cell
 ldx cell+1
 jsr lookup
 ldy #7
 lda (ptr),y
 sta cx
 iny
 lda (ptr),y
 sta cy
 jsr project
 lda xx
 sta gx
 lda yy
 sta gy
 jsr terrain
 lda visible
 ora #$24
 sta $2007
 jsr crystals
 jsr shadow
 jsr actor
.ifdef FOX_HOLLOW
 lda #5
 sta yy
 ldx #3
: txa
 asl
 asl
 clc
 adc #100
 sta xx
 jsr address
 lda #$08
 cpx fhLives
 bcc :+
 beq :+
 lda #$88
: sta (dst)
 ldy #1
 sta (dst),y
 dex
 bne :--
 lda #90
 sta xx
 jsr address
 ldy fhRound
 lda #$3e
: sta (dst),y
 dey
 bpl :-
.endif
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

restart:
.ifdef FOX_HOLLOW
 jsr fhStart
.endif
 stz angle
 stz rotation
 stz score
 stz dir
 stz air
 stz lift
 stz pose
 stz timer
 lda #$f2
 sta cell
 lda #1
 sta cell+1
 rts

controls:
 lda $2009
 lda $2008
 eor #255
 sta pad
 lda $2008
 eor #255
 tax
 and #15
 ora pad
 sta pad
 txa
 and #48
 sta jump
 lda pad
 and #32
 bne restart
.ifdef FOX_HOLLOW
 jsr fhTick
 bne :+
 rts
:
.endif
 lda air
 bne fly
 lda jump
 beq grounded
fly:
 inc air
 lda air
 cmp #24
 bcc grounded
 stz air
grounded:
 ldx air
 lda arc,x
 sta lift
 lda pad
 and #16
 beq walk
 lda pad
 and #2
 beq turn
 lda angle
 bne :+
 lda #96
: dec
 bra rotated
turn:
 lda angle
 inc
 cmp #96
 bcc rotated
 lda #0
rotated:
 sta angle
 stz rotation
 clc
 adc #6
: cmp #12
 bcc :+
 sbc #12
 inc rotation
 bra :-
: bra idle
walk:
 lda pad
 and #15
 bne :+
idle:
 stz timer
 stz pose
 rts
: tax
 lda heading,x
 clc
 adc rotation
 and #7
 sta dir
 lda timer
 beq advance
 dec timer
 rts
advance:
 lda #3
 sta timer
 lda pose
 eor #1
 sta pose
 lda #<heights
 sta ptr
 lda #>heights
 clc
 adc cell+1
 sta ptr+1
 ldy cell
 lda (ptr),y
 sta tmp
 ldx dir
 lda cell
 clc
 adc deltas,x
 sta xx
 lda cell+1
 adc signs,x
 sta yy
 clc
 adc #>heights
 sta ptr+1
 ldy xx
 lda (ptr),y
 cmp #255
 beq blocked
 sec
 sbc tmp
 clc
 adc #9
 cmp #19
 bcs blocked
 sty cell
 lda yy
 sta cell+1
 ldx #6
: lda gemlo,x
 cmp cell
 bne next
 lda gemhi,x
 cmp cell+1
 bne next
.ifdef FOX_HOLLOW
 jsr fhTouch
 bcc next
.endif
 lda bits,x
 ora score
 sta score
next:
 dex
 bpl :-
blocked: rts

heading: .byte 0,2,6,0,0,1,7,0,4,3,5,4,0,2,6,0
deltas: .byte 32,33,1,225,224,223,255,31
signs: .byte 0,0,0,255,255,255,255,0
bits: .byte 1,2,4,8,16,32,64,128
arc: .byte 0,3,6,9,11,13,15,16,17,18,19,19,19,19,19,18,17,16,15,13,11,9,6,3

lookup:
 tay
 txa
 clc
 adc #>ptrlo
 sta src+1
 lda #<ptrlo
 sta src
 lda (src),y
 sta ptr
 lda src+1
 clc
 adc #4
 sta src+1
 lda (src),y
 sta ptr+1
 rts
project:
 lda (ptr)
 sec
 sbc cx
 sta xx
 ldy #1
 lda (ptr),y
 sbc #0
 sta tmp
 iny
 lda (ptr),y
 sec
 sbc cy
 sta yy
 rts

; Blit a 17 x 17 moving window. The clip bits let the first and last
; tiles run over the viewport edges without wrapping into the image.
terrain:
 lda cx
 and #7
 eor #255
 inc
 sta xx
 lda cy
 and #7
 eor #255
 inc
 sta yy
 lda cx
 lsr
 lsr
 lsr
 sta ptr
 asl
 adc ptr
 sta ptr
 lda #$a8
 sta ptr+1
 lda cy
 lsr
 lsr
 lsr
 tax
 beq :++
: lda ptr
 clc
 adc #144
 sta ptr
 bcc nextrow
 inc ptr+1
nextrow:
 dex
 bne :-
: lda #8
 sta $4004
 sta $4005
 lda #17
 sta rows
drawrow:
 ldy #0
 lda #17
 sta cols
 lda xx
 sta tmp
drawtile:
 lda (ptr),y
 sta $4002
 iny
 lda (ptr),y
 sta $4003
 iny
 lda (ptr),y
 ora hidden
 sta $2005
 iny
 lda yy
 sta $4001
 lda tmp
 sta $4000
 clc
 adc #8
 sta tmp
 lda #1
 sta $4006
 ldx #14
: dex
 bne :-
 dec cols
 bne drawtile
 lda yy
 clc
 adc #8
 sta yy
 lda ptr
 clc
 adc #144
 sta ptr
 bcc :+
 inc ptr+1
: dec rows
 bne drawrow
 rts
; Translate a point in the hidden linear framebuffer.
address:
 lda yy
 lsr
 ora #$40
 sta dst+1
 lda xx
 bcc :+
 ora #128
: sta dst
 rts
crystals:
 lda #6
 sta idx
crystal:
 ldx idx
 lda bits,x
 and score
 beq onmap
 txa
 asl
 asl
 asl
 clc
 adc #5
 sta xx
 lda #4
 sta yy
 bra diamond
onmap:
 ldy gemhi,x
 lda gemlo,x
 pha
 tya
 tax
 pla
 jsr lookup
 jsr project
 lda tmp
 bne skip
 lda xx
 cmp #5
 bcc skip
 cmp #123
 bcs skip
 lda yy
 cmp #11
 bcc skip
 cmp #127
 bcs skip
 sec
 sbc #8
 sta yy
 ldy #4
 lda (ptr),y
 and #2
 bne skip
.ifdef FOX_HOLLOW
 ldx idx
 jsr fhDrift
 clc
 adc xx
 sta xx
.endif
diamond:
.ifdef FOX_HOLLOW
 ldx #0
 ldy idx
 lda bits,y
 and fhGuards
 beq :+
 ldx #25
: stx tmp
.endif
 dec xx
 dec xx
 dec yy
 dec yy
.ifdef FOX_HOLLOW
 ldx tmp
 clc
 txa
 adc #25
 sta tmp
.else
 ldx #0
.endif
: jsr address
 ldy #0
pixel:
 lda cut,x
 beq :+
 sta (dst),y
: inx
 iny
 cpy #5
 bne pixel
 inc yy
.ifdef FOX_HOLLOW
 cpx tmp
.else
 cpx #25
.endif
 bne :--
skip:
 dec idx
.ifdef FOX_HOLLOW
 bmi :+
 jmp crystal
:
.else
 bpl crystal
.endif
 rts
cut:
 .byte 0,0,$88,0,0
 .byte 0,$88,7,$88,0
 .byte $88,7,$3f,$3e,$88
 .byte 0,$88,$3d,$88,0
 .byte 0,0,$88,0,0

.ifdef FOX_HOLLOW
 .byte $29,0,0,0,$29
 .byte $2c,$2c,$2c,$2c,$2c
 .byte $2d,7,$29,7,$2d
 .byte 0,$2c,$2c,$2c,0
 .byte $29,0,$29,0,$29
.endif
; HOLLOW
; Keep the contact point anchored during the jump. Split ripples
; expose the river underneath and hide the feet below the surface.
shadow:
 lda cell
 ldx cell+1
 jsr lookup
 ldy #4
 lda (ptr),y
 and #1
 sta mask
 lda #<heights
 sta ptr
 lda #>heights
 clc
 adc cell+1
 sta ptr+1
 ldy cell
 lda (ptr),y
 sta wet
 lda mask
 bne done
 lda gx
 sec
 sbc #8
 sta xx
 lda gy
 sec
 sbc #2
 sta yy
 jsr address
 lda wet
 bne dry
 lda #$bf
 ldy #2
 sta (dst),y
 iny
 sta (dst),y
 ldy #13
 sta (dst),y
 inc yy
 jsr address
 ldy #0
 lda #$bf
 sta (dst),y
 iny
 sta (dst),y
 ldy #14
 sta (dst),y
 iny
 sta (dst),y
 inc yy
 jsr address
 ldy #10
 lda #$be
 sta (dst),y
 dey
 sta (dst),y
 ldy #4
 sta (dst),y
 iny
 sta (dst),y
done:
 rts
dry:
 inc yy
 jsr address
 ldy #13
 lda #$c8
: sta (dst),y
 dey
 cpy #1
 bne :-
 inc yy
 jsr address
 ldy #11
 lda #$c8
: sta (dst),y
 dey
 cpy #3
 bne :-
 rts

actor:
 lda cell
 ldx cell+1
 jsr lookup
 ldy #3
 lda (ptr),y
 sta left
 iny
 lda (ptr),y
 sta center
 iny
 lda (ptr),y
 sta right
 iny
 lda (ptr),y
 sta tmp
 lda dir
 sec
 sbc rotation
 and #7
 sta xx
 lda tmp
 and #6
 asl
 asl
 ora xx
 asl
 ora #$80
 sta src+1
 stz src
 lda pose
 ldx lift
 beq :+
 lda #2
: ldx tmp
 cpx #8
 bcc :+
 clc
 adc #3
: clc
 adc #120
 jsr select
 lda gx
 sec
 sbc #8
 sta xx
 lda gy
 sec
 sbc lift
 sbc #31
 sta yy
 lda #31
 sta ry
row:
 lda yy
 bmi omitted
 lda ry
 clc
 adc lift
 cmp #3
 bcs :+
 ldx wet
 beq omitted
: lsr
 lsr
 tax
 lda #0
 cpx #8
 bcs :+
 lda bits,x
: sta mask
 jsr address
 ldy #15
sprite:
 lda (src),y
 beq blank
 cpy #5
 bcs :+
 ldx left
 bra test
: cpy #11
 bcs :+
 ldx center
 bra test
: ldx right
test:
 pha
 txa
 and mask
 sta tmp
 pla
 ldx tmp
 bne blank
 sta (dst),y
blank:
 dey
 bpl sprite
omitted:
 lda src
 clc
 adc #16
 sta src
 bcc :+
 inc src+1
: inc yy
 dec ry
 bpl row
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

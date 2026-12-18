.segment "FIXED"
.incbin "fixed.bin"
held=$40
pressed=$41
last=$42
page=$43
ptr=$44
src=$46
mid=$48
end=$4a
dst=$4c
row=$4e
camx=$4f
camy=$50
px=$51
py=$52
mask=$53
lo=$54
hi=$55
tmp=$56
sprlo=$57
sprhi=$58
index=$59
face=$5b
stepper=$5c
timer=$5d
pitch=$5e
z=$5f
fromX=$60
fromY=$61
fineX=$62
fineY=$63
worldX=$64
worldY=$65
foxX=$66
foxY=$67
phase=$68
facing=$69
jingle=$6a
camWait=$6b
heroMask=$6c
angle=$90
pos=$91
height=$93
jump=$94
score=$95
gems=$96
tick=$97
status=$98
boot:
 sei
 cld
 ldx #$ff
 txs
 lda #7
 sta $01
 lda #$60
 sta $3c
 lda #4
 sta $283
 lda #0
 sta $282
 sta $19
 sta $1a
 sta $20
 sta last
 sta timer
 sta ptr
 lda #30
 sta $8000
 ldx #0
copy:
 .repeat 32,i
 lda $8000+256*i,x
 sta $6000+256*i,x
 .endrepeat
 .repeat 8,i
 lda $a000+256*i,x
 sta $1800+256*i,x
 .endrepeat
 .repeat 4,i
 lda $a800+256*i,x
 sta $2200+256*i,x
 .endrepeat
 inx
 beq copied
 jmp copy
copied:
 ldx #0
pal:
 lda colors,x
 sta $21,x
 lda colors+1,x
 sta $22,x
 lda colors+2,x
 sta $23,x
 txa
 clc
 adc #4
 tax
 cpx #32
 bne pal
 lda #$40
 sta page
 ldx #100
init:
 lda dll,x
 sta $2700,x
 lda dll2,x
 sta $2780,x
 dex
 bpl init
restart:
.ifdef FOX_HOLLOW
 jsr fhStart
.endif
 lda #0
 sta angle
 sta $8000
 sta score
 sta gems
 sta jump
 sta tick
 sta stepper
 sta face
 sta status
 sta phase
 sta facing
 sta jingle
 sta camWait
 sta timer
 lda #242
 sta pos
 lda #1
 sta pos+1
 lda $2200+498
 sta height
 jmp draw
frame:
 lda $280
 eor #$ff
 and #$f0
 bit $08
 bpl :+
 ora #1
: bit $09
 bpl :+
 ora #2
: sta held
 eor last
 and held
 sta pressed
 lda held
 sta last
 and #3
 cmp #3
 beq restart
 lda $282
 and #1
 beq restart
 inc tick
.ifdef FOX_HOLLOW
 jsr fhTick
 bne :+
 jmp draw
:
.endif
 lda jump
 beq :+
 dec jump
: lda pressed
 and #1
 beq :+
 lda jump
 bne :+
 lda #19
 sta jump
 lda #18
 sta pitch
 lda #7
 sta timer
: lda phase
 beq :+
 dec phase
 jmp draw
: lda held
 and #2
 beq walk
 lda camWait
 beq rotate
 dec camWait
 jmp draw
rotate:
 lda #3
 sta camWait
 bit held
 bvc cw
 dec angle
 bpl turn
 lda #29
 sta angle
 jmp turn
cw:
 inc angle
 lda angle
 cmp #30
 bne turn
 lda #0
 sta angle
turn:
 lda angle
 sta $8000
 ldx angle
 lda facing
 sec
 sbc camera,x
 and #7
 sta face
 jmp draw
walk:
 lda #0
 sta camWait
 lda held
 and #$f0
 bne :+
 jmp draw
: lsr
 lsr
 lsr
 lsr
 tax
 lda directions,x
 sta face
 ldx angle
 clc
 adc camera,x
 and #7
 sta facing
 tax
 lda #0
 sta tmp
 lda delta,x
 bpl :+
 dec tmp
: clc
 adc pos
 sta lo
 tay
 lda pos+1
 adc tmp
 sta hi
 clc
 adc #$22
 sta ptr+1
 lda (ptr),y
 cmp #255
 bne :+
 jmp draw
: ldx jump
 bne accept
 sec
 sbc height
 bmi accept
 cmp #11
 bcs draw
accept:
 lda (ptr),y
 sta height
 ora jump
 bne :+
 lda #3
 sta timer
 lda #26
 sta pitch
: lda #7
 sta phase
 ldy pos
 lda pos+1
 jsr project
 lda worldX
 sta fromX
 lda worldY
 sta fromY
 ldy #4
 lda (src),y
 sta heroMask
 lda lo
 sta pos
 lda hi
 sta pos+1
 inc stepper
 ldx #6
collect:
 lda gemLo,x
 cmp pos
 bne next
 lda gemHi,x
 cmp pos+1
 bne next
.ifdef FOX_HOLLOW
 jsr fhTouch
 bcc next
.endif
 lda bitmask,x
 and gems
 bne next
 lda bitmask,x
 ora gems
 sta gems
 inc score
  lda #7
 sta timer
 lda #14
 sta pitch
 lda score
 cmp #7
 bne next
 lda #28
 sta jingle
next:
 dex
 bpl collect
draw:
 lda page
 eor #16
 sta page
 ldy pos
 lda pos+1
 jsr project
 ldy #4
 lda (src),y
 ldx phase
 cpx #5
 bcc :+
 lda heroMask
: sta mask
 lda phase
 beq centered
 lda #0
 sta index
 lda fromX
 ldx worldX
 jsr offsetX
 sta px
 inc index
 lda fromY
 ldx worldY
 jsr offsetX
 sta py
centered:
 lda px
 sta foxX
 lda py
 sta foxY
 lda px
 sec
 sbc #10
 bcs :+
 lda #0
 sta fineX
: cmp #44
 bcc :+
 lda #43
 ldx #8
 stx fineX
: sta camx
 lda py
 sec
 sbc #15
 bcs :+
 lda #0
 sta fineY
: cmp #38
 bcc :+
 lda #37
 ldx #7
 stx fineY
: sta camy
 tax
 lda colLo,x
 ora camx
 sta src
 sta mid
 sta end
 lda colHi,x
 sta src+1
 clc
 adc #16
 sta mid+1
 adc #16
 sta end+1
 lda page
 sta dst+1
 lda #0
 sta dst
 ldx #26
; Patch only the back display list. The map in the bank window is
; three planes: tile address low, palette + width, tile address high.
rowloop:
 .repeat 21,i
 ldy #i
 lda (src),y
 ldy #4*i
 sta (dst),y
 ldy #i
 lda (mid),y
 ldy #4*i+1
 sta (dst),y
 ldy #i
 lda (end),y
 ldy #4*i+2
 sta (dst),y
 ldy #4*i+3
 lda #8*i
 sec
 sbc fineX
 sta (dst),y
 .endrepeat
 ldy #85
 lda #0
 sta (dst),y
 lda #84
 sta $2600,x
 clc
 lda src
 adc #64
 sta src
 sta mid
 sta end
 bcc :+
 inc src+1
 inc mid+1
 inc end+1
: lda dst
 eor #128
 sta dst
 bne :+
 inc dst+1
: dex
 bmi gemsDraw
 jmp rowloop
gemsDraw:
 lda fineX
 sta status
 lda fineY
 pha
 ldx #6
gLoop:
 stx index
 lda bitmask,x
 and gems
 beq onGround
 lda #1
 sta row
 txa
 asl
 asl
 asl
 clc
 adc #4
 sta z
 jmp gem
onGround:
 ldy gemLo,x
 lda gemHi,x
 jsr project
 lda py
 sec
 sbc camy
 sec
 sbc #1
 cmp #27
 bcs skip
 sta row
 lda px
 sec
 sbc camx
 cmp #21
 bcs skip
 asl
 asl
 asl
 sec
 sbc status
 sta z
.ifdef FOX_HOLLOW
 ldx index
 jsr fhDrift
 clc
 adc z
 sta z
.endif
gem:
 jsr locate
 lda #240
 sta (dst),y
 iny
 lda #222
 sta (dst),y
.ifdef FOX_HOLLOW
 ldx index
 lda bitmask,x
 and fhGuards
 beq :+
 lda #190
 sta (dst),y
:
.endif
 iny
 lda #208
 sta (dst),y
 jsr close
skip:
 ldx index
 dex
 bpl gLoop
 pla
 sta fineY
 lda foxX
 sec
 sbc camx
 asl
 asl
 asl
 sec
 sbc #8
 sta z
 lda foxY
 sec
 sbc camy
 sta row
 lda jump
 beq ground
 tax
 lda arc,x
 tax
bead:
 lsr mask
 dec row
 dex
 bne bead
 lda #16
 bne actor
ground:
 lda stepper
 and #1
 asl
 asl
 asl
actor:
 ora face
 tax
 lda actorLo,x
 sta sprlo
 lda actorHi,x
 sta sprhi
 ldx #4
hero:
 stx index
 dec row
 lsr mask
 bcs hidden
 cpx #4
 bne solid
 lda jump
 ora height
 bne solid
 lda tick
 and #3
 asl
 asl
 clc
 adc #240
 sta tmp
 lda #216
 sta hi
 lda #252
 jmp piece
solid:
 lda sprlo
 clc
 adc #16
 sta tmp
 lda sprhi
 sta hi
 lda #188
piece:
 sta lo
 lda row
 cmp #27
 bcs hidden
 jsr locate
 lda tmp
 sta (dst),y
 iny
 lda lo
 sta (dst),y
 iny
 lda hi
 sta (dst),y
 jsr close
hidden:
 sec
 lda sprlo
 sbc #4
 sta sprlo
 ldx index
 dex
 bpl hero
sync:
 bit $28
 bmi sync
blank:
 bit $28
 bpl blank
.ifdef FOX_HOLLOW
 ldx fhRound
 lda fhSeason,x
 sta $2a
 ldx fhLives
 lda fhFur,x
 sta $36
.endif
 lda #$27
 sta $2c
 lda #15
 sec
 sbc fineY
 sta $2700
 sta $2780
 lda page
 cmp #$40
 beq :+
 lda #128
 jmp select
: lda #0
select:
 sta $30
 lda jingle
 beq normal
 dec jingle
 lsr
 lsr
 tax
 lda tune,x
 sta pitch
 lda #5
 sta timer
normal:
 lda #4
 sta $15
 lda pitch
 sta $17
 lda timer
 sta $19
 beq :+
 dec timer
 lda jingle
 bne :+
 dec pitch
: lda #$40
 sta $3c
 jmp frame
locate:
 ldx row
 lda lineLo,x
 sta dst
 lda lineHi,x
 ora page
 sta dst+1
 ldy $2600,x
 rts
close:
 iny
 lda z
 sta (dst),y
 iny
 tya
 sta $2600,x
 iny
 lda #0
 sta (dst),y
 rts
; Interpolate one projected axis across eight two-frame samples.
; Restore bit 8 explicitly when crossing the map midpoint.
offsetX:
 stx tmp
 sec
 sbc tmp
 and #127
 tay
 ldx phase
 lda lerpLo,x
 sta mid
 lda lerpHi,x
 sta mid+1
 lda (mid),y
 tay
 clc
 adc tmp
 and #7
 ldx index
 sta fineX,x
 tya
 clc
 adc tmp
 cpy #128
 bcs negative
 cmp tmp
 bcc cross
 jmp keep
negative:
 cmp tmp
 bcc keep
 beq keep
cross:
 lda px,x
 eor #32
 sta px,x
keep:
 lda px,x
 and #32
 sta z
 tya
 clc
 adc tmp
 lsr
 lsr
 lsr
 ora z
 rts
; A:Y = 10-bit world cell. Return its banked projection in src.
project:
 clc
 adc #$18
 sta ptr+1
 lda (ptr),y
 sta src
 lda ptr+1
 adc #4
 sta ptr+1
 lda (ptr),y
 sta src+1
 ldy #1
 lda (src),y
 sta worldY
 and #7
 sta fineY
 dey
 lda (src),y
 sta worldX
 and #7
 sta fineX
 ldy #2
 lda (src),y
 lsr
 lda worldX
 ror
 lsr
 lsr
 sta px
 ldy #2
 lda (src),y
 lsr
 lsr
 lda worldY
 ror
 lsr
 lsr
 sta py
 rts
lerpLo:
 .repeat 8,n
 .byte <(lerp+128*n)
 .endrepeat
lerpHi:
 .repeat 8,n
 .byte >(lerp+128*n)
 .endrepeat
tune: .byte 7,7,9,12,14,17,21,28
irq:
 rti
; HOLLOW
.ifdef FOX_HOLLOW
fhSeason: .byte $c7,$27,$97
fhFur: .byte $00,$42,$28,$36
.endif
colors:
 .byte $86,$98,$9c,0,$c2,$c4,$c6,0,$c4,$c7,$ca,0,$c6,$ca,$ce,0
 .byte $98,$c6,$cc,0,$00,$36,$0e,0,$32,$2a,$0e,0,$94,$ae,$0e,0
arc: .byte 0,1,1,2,2,2,2,3,3,3,3,3,3,2,2,2,2,1,1,1
empty: .byte 0,0
.macro list base
 .byte 15,>empty,<empty
 .repeat 27,i
 .byte 7,>(base+i*128),<(base+i*128)
 .endrepeat
 .repeat 4
 .byte 15,>empty,<empty
 .endrepeat
.endmacro
dll: list $4000
dll2: list $5000
.segment "VECTORS"
.byte $ff,$47
.word irq,boot,irq
.segment "FIXED"

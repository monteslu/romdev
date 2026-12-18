; Both processors run this code. Every angle presents the same six tables
; in ROM from $a000 through $b7ff, indexed by a 32x32 world cell number.
yaw=$40
pos=$41
gems=$43
stride=$44
jump=$45
face=$46
wet=$47
mask=$48
buttons=$49
oldpos=$4a
cam=$4c
px=$50
py=$52
prev=$54
ptr=$58
next=$5a
tmp=$5c
saved=$5d
frame=$5e
lastview=$5f
num=$60
sx=$61
sy=$63
temp=$65
cool=$66
init:
 lda #0
 ldx #$30
: sta yaw,x
 dex
 bpl :-
.ifdef FOX_HOLLOW
 jsr fhStart
.endif
 lda #$f2
 sta pos
 lda #1
 sta pos+1
 lda #255
 sta lastview
 jmp bank
tick:
.ifdef FOX_HOLLOW
 jsr fhTick
 bne :+
 lda buttons
 and #64
 sta buttons
:
.endif
 lda #0
 sta ptr
 lda buttons
 and #$40
 beq :+
 jmp init
: lda jump
 beq :+
 dec jump
: lda buttons
 and #$10
 beq :+
 lda jump
 bne :+
 lda #32
 sta jump
: lda stride
 beq :+
 dec stride
 jmp update
: lda buttons
 and #32
 beq walk
 lda cool
 beq :+
 dec cool
 jmp update
: lda #2
 sta cool
 lda buttons
 and #8
 beq clockwise
 lda yaw
 bne :+
 lda #60
 sta yaw
: dec yaw
 jmp rotated
clockwise:
 inc yaw
 lda yaw
 cmp #60
 bcc rotated
 lda #0
 sta yaw
rotated:
 jsr bank
 jmp update
walk:
 lda #0
 sta cool
 lda buttons
 and #15
 tax
 lda dirs,x
 bmi update
 sta face
 ldx yaw
 clc
 adc angles,x
 and #7
 tax
 clc
 lda pos
 adc delta,x
 sta next
 lda pos+1
 adc sign,x
 cmp #4
 bcs update
 sta next+1
 .ifdef ANTIC
 ora #>heights
 .else
 ora #$b4
 .endif
 sta ptr+1
 ldy next
 lda (ptr),y
 cmp #255
 beq update
 sec
 sbc saved
 bcc accepted
 cmp #16
 bcc accepted
 cmp #41
 bcs update
 lda jump
 beq update
accepted:
 ldx #1
: lda pos,x
 sta oldpos,x
 lda next,x
 sta pos,x
 dex
 bpl :-
 lda #7
 sta stride
update:
 lda #0
 sta ptr
 ldy pos
 lda pos+1
 jsr project
 sta mask
 .ifdef ANTIC
 lda pos+1
 ora #>heights
 .else
 lda ptr+1
 ora #4
 .endif
 sta ptr+1
 lda (ptr),y
 sta saved
 lda #0
 sta wet
 lda jump
 bne :+
 lda saved
 bne :+
 inc wet
: lda stride
 beq collect
 ldx #3
: lda px,x
 sta prev,x
 dex
 bpl :-
 ldy oldpos
 lda oldpos+1
 jsr project
 lda stride
 cmp #4
 bcc :+

 .ifndef ANTIC
 lda (ptr),y
 .else
 lda depth
 .endif
 sta mask
: ldx #2
interpolate:
 lda px,x
 sec
 sbc prev,x
 sta tmp
 lda #0
 sta temp
 ldy stride
: clc
 adc tmp
 bcc :+
 inc temp
: dey
 bne :--
 sta tmp
 lda px,x
 sec
 sbc prev,x
 bpl :+
 lda temp
 sec
 sbc stride
 sta temp
: .repeat 3
 lsr temp
 ror tmp
 .endrepeat
 lda tmp
 cmp #128
 lda #0
 bcc :+
 lda #255
: sta temp
 clc
 lda prev,x
 adc tmp
 sta px,x
 lda prev+1,x
 adc temp
 sta px+1,x
 dex
 dex
 bpl interpolate
 jmp camera
collect:
 ldx #6
: lda pos
 cmp gLo,x
 bne :+
 lda pos+1
 cmp gHi,x
 bne :+
.ifdef FOX_HOLLOW
 jsr fhTouch
 bcc :+
.endif
 lda bits,x
 and gems
 bne :+
 lda gems
 ora bits,x
 sta gems
 jsr ping
 jmp camera
: dex
 bpl :--
camera:
 ldx #2
clamp:
 sec
 lda px,x
 sbc center,x
 sta cam,x
 lda px+1,x
 sbc #0
 bmi zero
 cmp bounds+1,x
 bcc store
 bne over
 lda cam,x
 cmp bounds,x
 bcc good
over:
 lda bounds,x
 sta cam,x
 lda bounds+1,x
 jmp store
good:
 lda bounds+1,x
 jmp store
zero:
 lda #0
 sta cam,x
store:
 sta cam+1,x
 dex
 dex
 bpl clamp
 lda #0
 ldx stride
 beq :+
 cpx #5
 bcs :+
 lda #8
: ldx jump
 beq :+
 lda #16
: ora face
 sta frame
 lda mask
 and #15
 sta mask
 ldx jump
 lda arc,x
 lsr
 lsr
 lsr
 tax
 beq :++
: lsr mask
 dex
 bne :-
: rts
project:
 .ifdef ANTIC
 jmp compact
 .else
 ora #$a0
 sta ptr+1
 .repeat 4,i
 lda (ptr),y
 sta px+i
 lda ptr+1
 clc
 adc #4
 sta ptr+1
 .endrepeat
 lda (ptr),y
 rts
 .endif
location:
 ; x/y relative to top left, for hardware sprite coordinate systems.
 sec
 lda px
 sbc cam
 sta sx
 lda px+1
 sbc cam+1
 sta sx+1
 sec
 lda py
 sbc cam+2
 sta sy
 lda py+1
 sbc cam+3
 sta sy+1
 rts
 .ifndef ANTIC
gem:
 stx num
 lda bits,x
 and gems
 beq :+
 lda hud,x
 sta sx
 lda #0
 sta sx+1
 lda #30
 sta sy
 sec
 rts
hud: .byte 16,32,48,64,80,96,112
:
 ldy gLo,x
 lda gHi,x
 jsr project
 and #6
 bne hidden
 jsr location
 lda sy+1
 bne hidden
 lda sy
 cmp #SCREENH
 bcs hidden
 lda sx+1
 cmp #2
 bcs hidden
 tax
 beq visible
 lda sx
 cmp #SCREENW-256
 bcs hidden
visible:
.ifdef FOX_HOLLOW
 ldx num
 jsr fhDrift
 clc
 adc sx
 sta sx
.endif
 sec
 rts
hidden:
 clc
 rts
 .endif
bits: .byte 1,2,4,8,16,32,64,128
delta: .byte 32,33,1,225,224,223,255,31
sign: .byte 0,0,0,255,255,255,255,0

; HOLLOW

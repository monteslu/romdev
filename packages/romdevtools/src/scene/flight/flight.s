mode=0
view=1
plane=3
fuel=4
lives=5
score=6
level=7
pad=8
prev=9
clock=10
nt=11
phase=12
map=13
data=15
atr=17
slot=19
xpos=20
ypos=21
tile=22
ink=23
wide=24
letter=25
idx=27
timer=28
cool=29
delay=30
inv=31
capture=32
speed=33
saved=34
kind=40
dist=44
lane=48
shots=52
aim=56
flash=60
xflash=61
yflash=62
gates=63
banks=64
angle=65
mag=66
rate=67
mult=68
run=69
startPlay=70
.segment "FIXED"
reset:
 sei
 cld
 ldx #$ff
 txs
 inx
 stx $2000
 stx $2001
 stx $4010
 lda #$40
 sta $4017
 jsr wait
 jsr wait
 lda #3
 sta $5100
 sta $5101
 lda #$fe
 sta $5116
 lda #$ff
 sta $5117
 stx $5130
 stx $5120
 inx
 stx $5121
 lda #$44
 sta $5105
 lda #2
 sta $5104
 lda #0
 tax
: sta $00,x
 sta $5c00,x
 sta $5d00,x
 sta $5e00,x
 sta $5f00,x
 inx
 bne :-
 lda #$3f
 sta $2006
 stx $2006
: lda palette,x
 sta $2007
 inx
 cpx #32
 bne :-
 jsr titleLoad
 lda #1
 sta $5104
 jsr soundInit
 jsr init
 lda #0
 sta mode
loop:
 jsr input
 jsr soundFrame
 jsr logic
 jsr select
 jsr draw
 lda mode
 cmp #1
 bne @go
 lda phase
 bne @go
 lda pad
 and #4
 beq @go
 inc rate
 lda rate
 cmp #3
 bcs @go
 jsr wait
 lda #0
 sta $2003
 lda #2
 sta $4014
 jsr screen
 jmp loop
@go:
 lda #0
 sta rate
 jsr prepare
 jsr wait
 lda #0
 sta $2003
 lda #2
 sta $4014
 lda #$44
 sta $5105
 lda nt
 eor #$55
 and #4
 ora #$21
 ldx phase
 clc
 adc bankHi,x
 sta $2006
 lda bankLo,x
 sta $2006
 .repeat 192,i
 lda $300+i
 sta $2007
 .endrepeat
 inc phase
 lda phase
 cmp #3
 bne regular
 lda #0
 sta phase
 lda nt
 eor #$55
 sta nt
 sta $5105
 jsr screen
 jsr attributes
 jsr advance
 jmp loop
regular:
 lda nt
 sta $5105
 jsr screen
 jmp loop
screen:
 lda #0
 sta $2000
 sta $2005
 sta $2005
 lda #$1e
 sta $2001
 rts
wait:
 bit $2002
 bpl wait
 rts
bankLo: .byte $40,0,$c0
bankHi: .byte 0,1,1
.macro displayImage src
 lda #$20
 sta $2006
 lda #0
 sta $2006
 tax
: lda src,x
 sta $2007
 lda src+320,x
 sta $5c00,x
 inx
 bne :-
: lda src+256,x
 sta $2007
 lda src+576,x
 sta $5d00,x
 inx
 cpx #64
 bne :-
 lda #0
 ldx #0
: sta $2007
 sta $2007
 inx
 bne :-
 ldx #192
: sta $2007
 dex
 bne :-
 lda #$24
 sta $2006
 lda #0
 sta $2006
 tax
: lda src,x
 sta $2007
 inx
 bne :-
: lda src+256,x
 sta $2007
 inx
 cpx #64
 bne :-
 lda #0
 ldx #0
: sta $2007
 sta $2007
 inx
 bne :-
 ldx #192
: sta $2007
 dex
 bne :-
.endmacro
titleLoad:
 displayImage title
 rts
title: .incbin "title.bin"
skyLoad:
 jsr wait
 lda #0
 sta $2001
 lda #$44
 sta $5105
 lda #2
 sta $5104
 displayImage sky
 lda #1
 sta $5104
 rts
palette:
.byte $0c,$01,$11,$2c, $0c,$0a,$1b,$2a, $0c,$03,$25,$38, $0c,$11,$1b,$38
.byte $0f,$0f,$16,$30, $0f,$0f,$24,$28, $0f,$02,$2a,$30, $0f,$07,$27,$38
.byte $0f,$02,$12,$21, $0f,$07,$17,$28, $0f,$02,$12,$32, $0f,$11,$17,$38
.byte $0f,$01,$12,$22, $0f,$0c,$1c,$2c, $0f,$03,$13,$24, $0f,$11,$1c,$32
sky: .incbin "hud.bin"
select:
 lda view+1
 lsr
 lda view
 ror
 lsr
 ora #128
 sta $5114
 lda #0
 sta map
 lda view
 and #3
 asl
 asl
 asl
 ora #$80
 sta map+1
 clc
 adc #6
 sta data+1
 lda #0
 sta data
 rts
prepare:
 ldx phase
 lda offs,x
 sta atr
 sta letter
 lda offsHi,x
 clc
 adc #4
 sta atr+1
 lda offsHi,x
 clc
 adc map+1
 sta letter+1
 ldy #191
: lda (letter),y
 sta $300,y
 dey
 cpy #255
 bne :-
 lda letter+1
 clc
 adc #3
 sta letter+1
 ldy #191
: lda (letter),y
 sta (atr),y
 dey
 cpy #255
 bne :-
 rts
offs: .byte 0,192,128
offsHi: .byte 0,0,1
.segment "AUX"
attributes:
 .repeat 576,i
 lda $400+i
 sta $5d40+i
 .endrepeat
 rts
.segment "FIXED"
input:
 lda pad
 sta prev
 lda #1
 sta $4016
 lsr
 sta $4016
 ldx #8
: lda $4016
 lsr
 rol pad
 dex
 bne :-
 inc clock
 rts
init:
 lda #0
 ldx #71
: sta 0,x
 dex
 bpl :-
 lda #128
 sta plane
 lda #3
 sta lives
 lda #1
 sta level
 sta mode
 lda #236
 sta fuel
 lda #12
 sta delay
 jsr select
 rts
logic:
 lda mode
 cmp #1
 beq live
 cmp #2
 beq exploding
 lda prev
 eor #$ff
 and pad
 and #$90
 beq @end
 jsr skyLoad
 jsr init
 jmp changeColor
@end: rts
exploding:
 dec timer
 bne @end
 dec lives
 bne :+
 lda #4
 sta mode
 rts
: lda #128
 sta plane
 lda #175
 sta fuel
 lda #100
 sta inv
 lda #1
 sta mode
@end: rts
live:
 lda pad
 and #8
 sta speed
 lda inv
 beq :+
 dec inv
: lda flash
 beq :+
 dec flash
: lda pad
 and #2
 beq :+
 dec plane
 dec plane
: lda pad
 and #1
 beq :+
 inc plane
 inc plane
: lda plane
 cmp #24
 bcs :+
 lda #24
 sta plane
: cmp #233
 bcc :+
 lda #232
 sta plane
: lda inv
 bne armed
 ldy #0
 lda plane
 cmp (data),y
 bcc crash
 iny
 cmp (data),y
 bcs crash
armed:
 lda cool
 beq :+
 dec cool
 rts
: lda pad
 and #128
 beq @end
 ldx #3
: lda shots,x
 beq @fire
 dex
 bpl :-
@end: rts
@fire:
 lda #1
 sta shots,x
 lda plane
 sta aim,x
 lda #9
 ldy speed
 beq :+
 lda #6
: sta cool
 lda #1
 jmp soundFx
crash:
 lda inv
 bne :+
 lda #2
 sta mode
 lda #50
 sta timer
 lda #4
 jmp soundFx
: rts
advance:
 lda mode
 cmp #1
 beq :+
 rts
: inc view
 bne :+
 inc view+1
: lda view+1
 cmp #1
 bne flying
 lda view
 cmp #248
 bcc flying
 lda level
 cmp #3
 bcs complete
 inc level
 lda #0
 sta view
 sta view+1
 lda #5
 jsr soundFx
 jsr changeColor
 jmp burn
complete:
 dec view
 lda #3
 sta mode
 lda #5
 jmp soundFx
flying:
 ldy #2
 lda plane
 clc
 adc (data),y
 sta plane
burn:
 dec fuel
 bne :+
 jsr crash
 rts
: lda fuel
 cmp #45
 bne :+
 lda #6
 jsr soundFx
: lda level
 cmp #3
 bne :+
 lda view+1
 beq :+
 lda view
 cmp #172
 bcs active
: dec delay
 bne active
 lda #32
 sec
 sbc level
 sbc level
 sbc level
 sta delay
 ldx #3
: lda kind,x
 beq spawn
 dex
 bpl :-
 jmp active
spawn:
 ldy capture
 lda types,y
 sta kind,x
 lda lanes,y
 ldy level
 cpy #2
 bne :+
 eor #255
 clc
 adc #1
: sta lane,x
 lda #75
 sta dist,x
 inc capture
 lda capture
 cmp #18
 bne active
 lda #0
 sta capture
active:
 ldx #3
: lda shots,x
 beq @next
 clc
 adc #4
 cmp #76
 bcc :+
 lda #0
: sta shots,x
@next:
 dex
 bpl :--
 ldx #3
actor:
 stx idx
 lda kind,x
 bne :+
 jmp nextActor
: dec dist,x
 bne attack
 lda kind,x
 sta saved
 lda #0
 sta kind,x
 lda lane,x
 sec
 sbc plane
 jsr magnitude
 cmp #17
 bcs @miss
 lda saved
 cmp #3
 bne @hit
 lda #228
 sta fuel
 lda #3
 jsr soundFx
 jmp nextActor
@miss:
 lda saved
 cmp #4
 bne nextActor
@hit:
 jsr crash
 jmp nextActor
attack:
 lda kind,x
 cmp #1
 bne @static
 lda dist,x
 and #32
 beq @drift
 dec lane,x
 jmp @static
@drift:
 inc lane,x
@static:
 lda kind,x
 cmp #3
 beq nextActor
 cmp #4
 bne @check
 lda dist,x
 cmp #24
 bcs nextActor
@check:
 ldy #3
@shot:
 lda shots,y
 beq @more
 sec
 sbc dist,x
 jsr magnitude
 cmp #4
 bcs @more
 lda aim,y
 sec
 sbc lane,x
 jsr magnitude
 cmp #17
 bcs @more
 lda #0
 sta shots,y
 sta kind,x
 inc score
 lda lane,x
 sta xpos
 lda dist,x
 jsr project
 lda xpos
 sta xflash
 lda ypos
 sta yflash
 lda #10
 sta flash
 lda #2
 jsr soundFx
 jmp nextActor
@more:
 dey
 bpl @shot
nextActor:
 ldx idx
 dex
 bmi :+
 jmp actor
: rts
types: .byte 1,2,3,1,4,2,3,1,2,1,4,3,2,1,2,4,3,1
lanes: .byte 128,92,154,173,128,103,98,128,171,80,150,164,104,136,168,108,128,144
magnitude:
 bpl :+
 eor #255
 clc
 adc #1
: rts
.segment "AUX"
project:
 ; project world lane relative to the perspective path center
 sta saved
 clc
 adc #104
 tay
 lda (data),y
 sta ypos
 lda saved
 clc
 adc #4
 tay
 lda (data),y
 sta banks
 ldx saved
 lda scaleTable,x
 sta mult
 lda xpos
 sec
 sbc #128
 sta angle
 jsr magnitude
 sta mag
 lda #0
 ldx #8
: lsr mult
 bcc :+
 clc
 adc mag
: ror
 dex
 bne :--
 bit angle
 bpl @add
 eor #255
 clc
 adc #1
@add:
 clc
 adc banks
 sta xpos
 rts
.macro label text,xx,yy
 lda #<text
 sta letter
 lda #>text
 sta letter+1
 lda #xx
 sta xpos
 lda #yy
 sta ypos
 jsr print
.endmacro
print:
 ldy #0
: lda (letter),y
 beq :+
 sta tile
 jsr single
 iny
 bne :-
: rts
single:
 ldx slot
 lda ypos
 sta $200,x
 lda tile
 sta $201,x
 lda ink
 sta $202,x
 lda xpos
 sta $203,x
 clc
 adc #8
 sta xpos
 inc tile
 txa
 clc
 adc #4
 sta slot
 rts
block:
 lda xpos
 sec
 sbc wide
 sbc wide
 sbc wide
 sbc wide
 sta xpos
 lda ypos
 sec
 sbc #8
 sta ypos
 ldy wide
: jsr single
 dey
 bne :-
 lda xpos
 ldy wide
: sec
 sbc #8
 dey
 bne :-
 sta xpos
 lda ypos
 clc
 adc #8
 sta ypos
 ldy wide
: jsr single
 dey
 bne :-
 rts
draw:
 lda #0
 sta slot
 sta ink
 lda mode
 cmp #2
 beq @boom
 lda inv
 and #4
 bne @skip
 lda plane
 sta xpos
 lda #183
 sta ypos
 lda #T_jet
 ldy pad
 tya
 and #3
 tay
 lda poses,y
 sta tile
 lda #4
 sta wide
 jsr block
 lda plane
 sec
 sbc #6
 sta xpos
 lda #201
 sta ypos
 lda #T_shade
 sta tile
 jsr single
 lda #T_shade
 sta tile
 jsr single
 jmp @skip
@boom:
 lda plane
 sta xpos
 lda #183
 sta ypos
 jsr explode
@skip:
 lda flash
 beq :+
 lda xflash
 sta xpos
 lda yflash
 sta ypos
 jsr explode
: ldx #3
@target:
 stx idx
 lda kind,x
 bne :+
 jmp @next
: lda lane,x
 sta xpos
 lda dist,x
 jsr project
 ldx idx
 ldy kind,x
 lda colors,y
 sta ink
 cpy #4
 beq @close
 lda dist,x
 cmp #26
 bcc @close
 lda small,y
 sta tile
 lda xpos
 sec
 sbc #4
 sta xpos
 lda ypos
 sec
 sbc #4
 sta ypos
 jsr single
 jmp @next
@close:
 lda widths,y
 sta wide
 lda big,y
 sta tile
 jsr block
 ldx idx
 lda kind,x
 cmp #4
 bne @next
 lda dist,x
 cmp #40
 bcs @next
 ; Extend the central suspension span as the arch approaches.
 lda #T_span
 sta tile
 jsr single
 lda xpos
 sec
 sbc #48
 sta xpos
 lda #T_span
 sta tile
 jsr single
 ldx idx
 lda dist,x
 cmp #16
 bcs @next
 lda xpos
 sec
 sbc #16
 sta xpos
 lda #T_span
 sta tile
 jsr single
 lda xpos
 clc
 adc #48
 sta xpos
 lda #T_span
 sta tile
 jsr single
@next:
 ldx idx
 dex
 bmi :+
 jmp @target
:
 lda #3
 sta ink
 ldx #3
@bullet:
 stx idx
 lda shots,x
 beq :+
 lda aim,x
 sta xpos
 lda shots,x
 jsr project
 lda xpos
 sec
 sbc #4
 sta xpos
 lda ypos
 sec
 sbc #14
 sta ypos
 lda #T_bolt
 sta tile
 jsr single
: ldx idx
 dex
 bpl @bullet
 lda mode
 cmp #1
 bne :+
 jmp hud
:
 cmp #2
 bne :+
 jmp hud
:
 cmp #3
 beq won
 cmp #4
 beq lost
 lda #0
 sta ink
 jmp prompt
won:
 label txtFLIGHT,104,44
 label txtCLEAR,108,55
 jmp prompt
lost:
 label txtJET,116,44
 label txtLOST,112,55
prompt:
 lda #0
 sta ink
 label txtSTART,108,68
 lda mode
 bne hud
 jmp clear
hud:
 lda #0
 sta ink

 lda #16
 sta xpos
 lda fuel
 ldy #1
: cmp #40
 bcc :+
 sbc #40
 iny
 bne :-
:
 lda #2
 sta ink
 cpy #3
 bcs :+
 lda #0
 sta ink
: lda #16
 sta ypos
 lda #T_pip
 sta tile
 jsr single
 dey
 bne :-
 lda #0
 sta ink
 lda #16
 sta ypos
 lda #192
 sta xpos
 lda #T_num
 sta tile
 lda score
: cmp #10
 bcc :+
 sbc #10
 inc tile
 bne :-
: pha
 jsr single
 pla
 clc
 adc #T_num
 sta tile
 jsr single
 lda #0
 sta ink
 lda #8
 sta ypos
 lda #208
 sta xpos
 lda level
 clc
 adc #T_num
 sta tile
 jsr single
 lda #128
 sta xpos
 lda lives
 clc
 adc #T_num
 sta tile
 jsr single
clear:
 ldx slot
 lda #$ff
: sta $200,x
 inx
 inx
 inx
 inx
 bne :-
 rts
explode:
 lda #3
 sta ink
 lda #T_boom
 sta tile
 lda #2
 sta wide
 jmp block
colors: .byte 0,1,1,2,3
poses: .byte T_jet,T_right,T_left,T_jet
widths: .byte 0,2,2,2,4
small: .byte 0,T_droneSmall,T_bargeSmall,T_fuelSmall,T_bridgeSmall
big: .byte 0,T_drone,T_barge,T_fuel,T_bridge
.segment "FIXED"
; Switch the river, hill and horizon palettes during a single vblank.
changeColor:
 jsr wait
 lda #$3f
 sta $2006
 lda #0
 sta $2006
 ldx level
 lda paletteOffset,x
 tax
 ldy #16
: lda palette,x
 sta $2007
 inx
 dey
 bne :-
 jmp screen
paletteOffset: .byte 0,0,32,48
.segment "VECTORS"
.word reset,reset,reset

.segment "FIXED"
px=0
py=1
clock=2
pad=3
direction=4
dive=5
age=6
rx=7
ry=8
ptr=9
count=11
base=12
xpos=13
ypos=14
wave=15
flight=16
flipped=17
row=18
temp=19
old=20
tone=21
screen=25
stroke=26
wakeX=27
wakeY=28
trail=29
trailX=30
trailY=31
echo=32
echoX=33
echoY=34
sink=38
bodyBank=39
bodyPage=40
waterline=43
bearingPtr=45
dockLo=47
dockHi=48
lastLo=49
lastHi=50
dockFine=51
dockColumn=52
dockPtr=53
palette:
.byte $11,$21,$31,$30, $11,$21,$3c,$30, $11,$0b,$2a,$38, $11,$21,$16,$30
.byte $11,$0f,$16,$30, $11,$0f,$28,$30, $11,$11,$31,$30, $11,$01,$11,$31
reset:
 sei
 cld
 ldx #255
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
 lda #$86
 sta $5115
 lda #$be
 sta $5116
 lda #$bf
 sta $5117
 lda #1
 sta $5104
 lda #0
 sta $5105
 lda #2
 sta $5102
 lda #1
 sta $5103
 lda #0
 sta $5113
 sta $2000
 lda #$3f
 sta $2006
 stx $2006
: lda palette,x
 sta $2007
 inx
 cpx #32
 bne :-
 lda #$20
 sta $2006
 lda #0
 sta $2006
 ldx #4
: sta $2007
 clc
 adc #1
 bne :-
 dex
 bne :-
 lda #$55
 sta $5105
 lda #$20
 sta $2006
 lda #0
 sta $2006
 ldx #4
: sta $2007
 clc
 adc #1
 bne :-
 dex
 bne :-
 lda #$0f
 sta $4015
 lda #0
 tax
: sta 0,x
 inx
 bne :-
 jsr init
 lda #0
 sta $5120
 lda #1
 sta $5121
 lda #2
 sta $5122
 lda #3
 sta $5123
 lda #0
 sta $2005
 sta $2005
 lda #$1e
 sta $2001
 lda #120
 sta $5203
 lda #128
 sta $5204
 cli
loop:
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
 lda pad
 and #3
 tax
 lda dirs,x
 sta buttons
 lda pad
 and #$c8
 beq :+
 lda buttons
 ora #16
 sta buttons
: lda hits
 pha
 jsr tick
 jsr follow
 jsr approachDock
 pla
 cmp hits
 beq :+
 lda #$82
 sta $4000
 lda #$97
 sta $4002
 lda #$18
 sta $4003
: jsr sound
 lda #255
 .repeat 64,j
 sta $200+4*j
 .endrepeat
 lda hull
 sec
 sbc #12
 sta xpos
 ; Pitch the hull through launch, hang, and descent.
 lda swDir
 beq @riding
 cmp #23
 bcs @lift
 cmp #10
 bcc @dive
 lda #6
 bne @pose
@lift:
 lda #5
 bne @pose
@dive:
 lda #7
 bne @pose
@riding:
 lda frame
@pose:
 sta temp
 asl
 asl
 asl
 asl
 sec
 sbc temp
 sta base
 .repeat 15,j
 lda xpos
 clc
 adc #(j .mod 3)*8
 sta $203+j*4
 lda swY
 clc
 adc #8+(j/3)*8
 sta $200+j*4
 lda base
 clc
 adc #j
 sta $201+j*4
 lda #0
 sta $202+j*4
 .endrepeat
 lda result
 beq :+
 jmp score
:
 lda swAge
 lsr
 lsr
 lsr
 tax
 lda depthY,x
 sta ypos
 lda swell
 and #1
 asl
 asl
 asl
 ora #128
 sta base
 lda kind
 bne :+
 jsr kicker
 jmp effects
: lda post
 sec
 sbc #8
 sta xpos
 ldx #60
 jsr pole
 ldx kind
 lda post
 clc
 adc pointerSide,x
 sta $297
 lda ypos
 clc
 adc #20
 sta $294
 lda #254
 sta $295
 lda #0
 ldy kind
 cpy #2
 bne :+
 lda #$40
: sta $296
effects:
 jsr spray
 jsr cover
 jsr impact
score:
 lda lapNo
 cmp #3
 bcc :+
 lda #2
: clc
 adc #193
 sta $299
 lda #209
 sta $29d
 lda #195
 sta $2a1
 .repeat 3,j
 lda #12
 sta $298+4*j
 lda #1
 sta $29a+4*j
 lda #216+8*j
 sta $29b+4*j
 .endrepeat
 ldx hits
 lda tens,x
 sta $271
 lda units,x
 sta $275
 lda #209
 sta $279
 lda #192
 sta $27d
 lda #201
 sta $281
 lda result
 beq :+
 ldx #0
 lda hits
 cmp #9
 bcs @won
@lost:
 ldx #5
@won:
 .repeat 5,j
 lda verdict+j,x
 sta $271+4*j
 .endrepeat
: .repeat 5,j
 lda #12
 sta $270+4*j
 lda #0
 sta $272+4*j
 lda #12+8*j
 sta $273+4*j
 .endrepeat
 jsr wait
 lda #0
 sta $2003
 lda #2
 sta $4014
 jsr updateDeck
 lda #0
 sta $2006
 sta $2006
 sta $2005
 sta $2005
 ldx wave
 lda #0
 sta $5130
 lda swell
 lsr
 clc
 adc #4
 sta $5122
 ldx pan
 lda quadrant,x
 sta $5130
 lda bearingBank,x
 sta $5115
 lda wave
 lsr
 lsr
 lsr
 ora #128
 sta $5114
 lda wave
 and #7
 asl
 asl
 ora #128
 sta ptr+1
 lda #0
 sta ptr
 ldy #0
 sta bearingPtr
 lda bearingPage,x
 sta bearingPtr+1
: lda (bearingPtr),y
 sta $5c00,y
 iny
 bne :-
 inc bearingPtr+1
: lda (bearingPtr),y
 sta $5d00,y
 iny
 cpy #224
 bne :-
 inc ptr+1
: lda (ptr),y
 sta $5d00,y
 iny
 bne :-
 inc ptr+1
 .repeat 2,i
: lda (ptr),y
 sta $5e00+i*256,y
 iny
 .if i=1
 cpy #192
 .endif
 bne :-
 inc ptr+1
 .endrepeat
 jsr deckAttributes
 inc clock
 lda clock
 and #3
 bne :+
 inc wave
 lda wave
 cmp #12
 bcc :+
 lda #0
 sta wave
: jmp loop
; Map tail stores one signed swell sample per four horizontal pixels.
; Read the previous displayed phase before switching banks.
follow:
 lda ptr+1
 bne :+
 lda #144
 sta swY
 jmp @flat
:
 dec ptr+1
 lda hull
 lsr
 lsr
 ora #192
 tay
 lda (ptr),y
 sec
 sbc #8
 sta temp
 clc
 adc #186
 sta waterline
 lda temp
 clc
 adc #144
 ldx swDir
 beq :+
 lda #144
 sec
 sbc jumpArc,x
: sta swY
@flat:
 rts
kicker:
 lda dockHi
 beq :+
 rts
:
 ; Keep the dock's eight sprites above the rider's three on each
 ; scanline, including at the low point of the bobbing animation.
 lda swY
 sec
 sbc #34
 cmp ypos
 bcs :+
 sta ypos
: lda post
 sec
 sbc #32
 sta xpos
 lda swell
 and #1
 beq :+
 lda #24
: clc
 adc #144
 sta base
 ldy #0
 ldx #60
@part:
 lda dockX,y
 clc
 adc xpos
 sta $203,x
 lda dockY,y
 clc
 adc ypos
 sta $200,x
 tya
 clc
 adc base
 sta $201,x
 lda #0
 sta $202,x
 inx
 inx
 inx
 inx
 cpx #112
 bne :+
 ldx #180
: iny
 cpy #24
 bne @part
 rts
dockX: .byte 0,8,16,24,32,40,48,56,0,8,16,24,32,40,48,56,0,8,16,24,32,40,48,56
dockY: .byte 17,17,17,17,17,17,17,17,25,25,25,25,25,25,25,25,33,33,33,33,33,33,33,33
; Reject distant beacons when the bank at that screen column is
; nearer than the foot of the marker. The current view owns its depth row.
cover:
 ldx pan
 lda bearingBank,x
 sta $5115
 lda bearingPage,x
 clc
 adc #1
 sta bearingPtr+1
 lda #224
 sta bearingPtr
 .repeat 3,k
 .if k = 2
 ldx #$a8
 .else
 ldx #$84+4*k
 .endif
 lda $203,x
 lsr
 lsr
 lsr
 tay
 lda $200,x
 clc
 adc #7
 cmp (bearingPtr),y
 bcs :+
 lda #255
 sta $200,x
:
 .endrepeat
 rts
depthY: .byte 39,40,41,42,43,44,45,46,47,48,50,52,54,56,58,60,62,65,68,71,75,79,83,88,93,99,106,113,121,130,140,151
spray:
 ldx gate
 lda course+1,x
 ldy lapNo
 cpy #1
 bne :+
 lda #160
 sec
 sbc course+1,x
: sec
 sbc swX
 cmp #128
 ror
 cmp #128
 ror
 clc
 adc hull
 clc
 adc farX
 sec
 sbc #12
 sta $287
 clc
 adc #16
 sta $28b
 lda hull
 clc
 adc aheadX
 sta $2ab
 lda #79
 sta $2a8
 lda #214
 sta $2a9
 lda #1
 sta $2aa
 lda swell
 lsr
 clc
 adc #65
 sta $284
 sta $288
 lda #214
 sta $285
 sta $289
 lda #1
 sta $286
 lda #0
 sta $28a
@foam:
 lda swDir
 beq @water
 .repeat 3,j
 lda hull
 clc
 adc #((8*j-12) & 255)
 sta $2af+j*4
 lda #224+j
 sta $2ad+j*4
 lda #3
 sta $2ae+j*4
 lda waterline
 sta $2ac+j*4
 .endrepeat
 rts
@water:
 lda power
 beq @end
 lda hull
 sec
 sbc #16
 sta $28f
 clc
 adc #24
 sta $293
 lda swY
 clc
 adc #46
 sta $28c
 sta $290
 lda clock
 lsr
 and #7
 clc
 adc #215
 sta $28d
 sta $291
 lda #$42
 sta $28e
 lda #2
 sta $292
@end:
 rts
pole:
 ldy #0
@next:
 tya
 and #1
 asl
 asl
 asl
 clc
 adc xpos
 sta $203,x
 tya
 and #6
 asl
 asl
 clc
 adc ypos
 sta $200,x
 tya
 clc
 adc base
 sta $201,x
 lda kind
 and #1
 sta $202,x
 inx
 inx
 inx
 inx
 iny
 cpy #8
 bne @next
 rts
impact:
 ldx impactAge
 bne :+
 jmp trailFoam
: lda impactSpread,x
 sta temp
 lda landingY
 sec
 sbc impactRise,x
 sta row
 ; The two fans break into droplets. Their origin stays on the water.
 .repeat 4,j
 lda landingX
 sec
 sbc temp
 sbc #6
 sta $2e3+j*8
 lda landingX
 clc
 adc temp
 sta $2e7+j*8
 lda row
 sta $2e0+j*8
 clc
 adc #(j .mod 3)+1
 sta $2e4+j*8
 txa
 lsr
 and #7
 clc
 adc #242
 .if j=0
 txa
 and #3
 clc
 adc #250
 .endif
 sta $2e1+j*8
 sta $2e5+j*8
 lda #2
 sta $2e2+j*8
 lda #$42
 sta $2e6+j*8
 lda temp
 sec
 sbc #4
 bcs :+
 lda #3
: sta temp
 lda row
 clc
 adc #7
 sta row
 .endrepeat
 rts
; When close, the dock must pass under the hull. Eight dock sprites
; plus three rider sprites would exceed the NES scanline limit.
approachDock:
 lda #0
 sta dockHi
 lda result
 bne @out
 lda swDir
 beq @approach
 cmp #26
 bcc @out
 ; Keep the launch point fixed while the ski clears the lip.
 eor #255
 clc
 adc #33
 asl
 asl
 asl
 clc
 adc #168
 jmp @project
@approach:
 lda kind
 bne @out
 lda swAge
 cmp #208
 bcc @out
 lda post
 sec
 sbc #28
 lsr
 lsr
 lsr
 cmp #25
 bcc :+
 lda #24
: sta dockColumn
 ; The nose climbs the last fourteen pixels of the ramp.
 lda swX
 sec
 sbc ringX
 clc
 adc #22
 cmp #45
 bcs @position
 lda swAge
 cmp #232
 bcc @position
 sec
 sbc #232
 lsr
 sta temp
 lda #144
 sec
 sbc temp
 sta swY
@position:
 lda swAge
 sec
 sbc #88
@project:
 pha
 and #7
 asl
 asl
 asl
 asl
 asl
 sta dockFine
 pla
 lsr
 lsr
 lsr
 tax
 and #7
 asl
 asl
 asl
 asl
 asl
 ora dockColumn
 sta dockLo
 txa
 lsr
 lsr
 lsr
 ora #$20
 sta dockHi
@out:
 rts

; Restore the normal water tile numbers, then stamp the dock in vblank.
; Each tile row shares one nametable high byte.
updateDeck:
 lda lastHi
 beq @paint
 ldy #4
@restore:
 lda lastHi
 sta $2006
 ldx lastLo
 stx $2006
 .repeat 8
 stx $2007
 inx
 .endrepeat
 lda lastLo
 clc
 adc #32
 sta lastLo
 bcc :+
 inc lastHi
: dey
 bne @restore
@paint:
 lda dockHi
 sta lastHi
 beq @done
 lda dockLo
 sta lastLo
 ldx dockFine
 ldy #4
@write:
 lda dockHi
 sta $2006
 lda dockLo
 sta $2006
 .repeat 8
 stx $2007
 inx
 .endrepeat
 lda dockLo
 clc
 adc #32
 sta dockLo
 bcc :+
 inc dockHi
: dey
 bne @write
@done:
 rts

; ExRAM writes are only available during rendering. The water map
; transfer above replaces the old attributes every frame.
deckAttributes:
 lda lastHi
 beq @done
 clc
 adc #$3c
 sta dockPtr+1
 lda lastLo
 sta dockPtr
 ldy #0
 lda #$c3
 .repeat 4,j
 ldy #(32*j)
 .repeat 8
 sta (dockPtr),y
 iny
 .endrepeat
 .endrepeat
@done:
 rts
; The last eight OAM entries alternate between the splash and two
; curling arms of foam. Drift the wake opposite the steering input.
trailFoam:
 lda power
 beq @out
 lda swDir
 bne @out
 lda swY
 clc
 adc #51
 sta row
 lda hull
 sta temp
 ldx #0
@pair:
 lda temp
 sec
 sbc frame
 clc
 adc #2
 sta temp
 sec
 sbc spread,x
 sta $2e3,x
 lda temp
 clc
 adc spread,x
 sec
 sbc #8
 sta $2e7,x
 lda row
 sta $2e0,x
 clc
 adc #1
 sta $2e4,x
 adc #6
 sta row
 lda clock
 lsr
 clc
 adc seed,x
 and #7
 clc
 adc #227
 sta $2e1,x
 eor #3
 clc
 adc #2
 sta $2e5,x
 lda #$42
 sta $2e2,x
 lda #2
 sta $2e6,x
 txa
 clc
 adc #8
 tax
 cpx #32
 bne @pair
@out:
 rts
spread: .byte 20,0,0,0,0,0,0,0,26,0,0,0,0,0,0,0,33,0,0,0,0,0,0,0,41
seed: .byte 1,0,0,0,0,0,0,0,4,0,0,0,0,0,0,0,2,0,0,0,0,0,0,0,7
pointerSide: .byte 0,6,242
dirs:.byte 0,2,8,0
tens:.byte 192,192,192,192,192,192,192,192,192,192,193,193,193
units:.byte 192,193,194,195,196,197,198,199,200,201,192,193,194
verdict:.byte 202,203,204,255,255,205,206,207,208,255
wait:
 bit $2002
 bpl wait
 rts
sound:
 lda clock
 and #7
 bne @done
 inc tone
 lda tone
 and #31
 tax
 ; Pulse 1 is reserved for gate chimes. Let pulse 2 decay between phrases.
 lda notes,x
 beq @root
 sta $4006
 lda #$43
 sta $4004
 lda #$08
 sta $4005
 lda #$18
 sta $4007
@root:
 txa
 and #3
 bne @done
 txa
 lsr
 lsr
 tax
 lda roots,x
 sta $400a
 lda #$a5
 sta $4008
 lda #$19
 sta $400b
@done: rts
; E G A G / D E G, with the response over A minor and G.
notes: .byte 0,169,142,126,142,0,190,169,142,0,126,142,106,126,142,0
.byte 169,0,142,126,106,0,126,142,190,169,142,0,169,190,213,0
roots: .byte 171,171,84,84,251,251,84,171
waterIRQ:
 pha
 lda $5204
 lda #0
 sta $5130
 pla
 rti
.segment "VECTORS"
.word reset,reset,waterIRQ

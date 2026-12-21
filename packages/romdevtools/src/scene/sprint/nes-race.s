; Race coordinates are in quarter units across the bay. swX is the integer
; position. View projection is independent of the sideways speed of the ski.
swX=$a0
swY=$a1
buttons=$a2
frame=$a3
swell=$a7
ringX=$a8
swAge=$aa
swDir=$ab
gate=$ac
hits=$ad
result=$ae
power=$af
lapNo=$b4
charge=$b5
bankAngle=$b6
fraction=$b7
impactAge=$b8
landingX=$b9
landingY=$ba
hull=$bb
post=$bc
kind=$bd
project=$be
projectHi=$bf
pan=$c0
foamPhase=$c1
turn=$c2
aheadX=$c3
farX=$c4
engineTick=$c7
cruiseView=$c8
selectLatch=$c9
travelHalf=$ca
init:
 lda #0
 ldx #38
: sta swX,x
 dex
 bpl :-
 lda #80
 sta swX
 sta ringX
 lda #0
 sta travelHalf
 sta engineTick
 sta cruiseView
 sta selectLatch
 lda #16
 sta bankAngle
 lda #128
 sta hull
 lda #186
 sta waterline
 rts
tick:
 lda result
 beq drive
 lda buttons
 and #17
 bne retry
 lda #2
 sta result
 rts
retry:
 lda result
 cmp #2
 bne :+
 jmp init
: rts
drive:
 ; Select toggles a higher chase camera independently of steering.
 lda pad
 and #$20
 beq @latch
 cmp selectLatch
 beq @latch
 pha
 lda cruiseView
 eor #72
 sta cruiseView
 pla
@latch:
 sta selectLatch
 inc engineTick
 lda impactAge
 beq :+
 dec impactAge
: lda buttons
 and #17
 beq coast
 lda power
 beq gas
 lda engineTick
 and #1
 bne steer
 lda charge
 cmp #4
 lda power
 bcc :+
 cmp #6
 bcs steer
 bcc gas
: cmp #5
 bcs steer
gas:
 inc power
 bne steer
coast:
 lda power
 beq settle
 lda buttons
 and #4
 bne brakeSki
 ; Steeper water slows the ski sooner than a downhill glide.
 lda waterline
 cmp #186
 bcs :+
 lda engineTick
 and #3
 beq brakeSki
 bne steer
: lda engineTick
 and #7
 bne steer
brakeSki:
 dec power
steer:
 lda buttons
 and #2
 beq :+
 lda bankAngle
 cmp #24
 bcs translate
 inc bankAngle
 bne translate
: lda buttons
 and #8
 beq settle
 lda bankAngle
 cmp #9
 bcc translate
 dec bankAngle
 bne translate
settle:
 lda bankAngle
 cmp #16
 beq translate
 bcc :+
 dec bankAngle
 bne translate
: inc bankAngle
translate:
 ; Carry angular momentum into a jump. A full carve takes eight ticks.
 lda bankAngle
 clc
 adc fraction
 sta fraction
 and #3
 tax
 lda fraction
 lsr
 lsr
 sec
 sbc #4
 clc
 adc swX
 cmp #18
 bcs :+
 lda #18
: cmp #142
 bcc :+
 lda #142
: sta swX
 stx fraction
 ldx bankAngle
 lda pose,x
 sta frame
 lda swDir
 beq run
 dec swDir
 bne run
 lda #20
 sta impactAge
 ; Level the hull at touchdown to carry a little speed out of the jump.
 lda bankAngle
 sec
 sbc #14
 cmp #5
 bcs :+
 lda swAge
 clc
 adc #8
 sta swAge
: lda hull
 sta landingX
 lda waterline
 sta landingY
 lda #$84
 sta $400c
 lda #$09
 sta $400e
 lda #$18
 sta $400f
run:
 ; Integrate half-units every frame, preserving odd speeds while coasting.
 ; Steering, flight, engine sound and input still run at full frame rate.
 lda power
 clc
 adc travelHalf
 lsr
 tax
 lda #0
 rol
 sta travelHalf
 txa
 clc
 adc swAge
 bcs cross
 sta swAge
 jmp camera
cross:
 lda swX
 sec
 sbc ringX
 clc
 adc #22
 cmp #45
 bcs miss
 ldx kind
 beq jump
 cpx #1
 beq yellow
 cmp #35
 bcs miss
 bcc clear
yellow:
 cmp #10
 bcc miss
 bcs clear
jump:
 ; Crossing the deck launches even if the rider just let off the gas.
 lda #32
 sta swDir
clear:
 inc hits
 inc charge
 jmp next
miss:
 lda #0
 sta charge
 lda #1
 sta power
next:
 inc gate
 lda gate
 cmp #12
 bcc place
 lda hits
 cmp #9
 bcc finish
 inc lapNo
 lda lapNo
 cmp #3
 bcs finish
 lda #0
 sta gate
 sta hits
place:
 ldx gate
 lda course,x
 ldy lapNo
 cpy #1
 bne :+
 lda #160
 sec
 sbc course,x
: sta ringX
 lda #0
 sta swAge
 sta travelHalf
 jmp camera
finish:
 inc result
 lda #0
 sta swDir
 sta impactAge
 rts
camera:
 ; The helmet stays near center. The horizon responds to heading and
 ; the next buoy moves in camera space as the craft crosses its line.
 lda swX
 lsr
 clc
 adc #72
 adc bankAngle
 sta hull
 lda gate
 and #7
 asl
 asl
 asl
 asl
 asl
 sta temp
 lda swAge
 lsr
 lsr
 lsr
 ora temp
 tax
 lda gate
 cmp #8
 bcs later
 lda drift,x
 sta $c5
 lda bend,x
 sta turn
 lda ahead,x
 sta aheadX
 lda farther,x
 sta farX
 lda azimuth,x
 jmp bearingReady
later:
 lda drift+256,x
 sta $c5
 lda bend+256,x
 sta turn
 lda ahead+256,x
 sta aheadX
 lda farther+256,x
 sta farX
 lda azimuth+256,x
bearingReady:
 ; Integrate signed heading change. Doubling also cancels the
 ; 128-unit wrap when the bow passes north.
 pha
 lda $c6
 sec
 sbc $c5
 asl
 ldy lapNo
 cpy #1
 bne :+
 eor #255
 clc
 adc #1
: clc
 adc swX
 cmp #18
 bcs :+
 lda #18
: cmp #143
 bcc :+
 lda #142
: sta swX
 lda $c5
 sta $c6
 pla
 ldy lapNo
 cpy #1
 bne :+
 sta temp
 lda #0
 sec
 sbc turn
 sta turn
 lda #0
 sec
 sbc aheadX
 sta aheadX
 lda #0
 sec
 sbc farX
 sta farX
 lda #72
 sec
 sbc temp
: sta temp
 lda bankAngle
 lsr
 lsr
 clc
 adc temp
 clc
 adc #68
 cmp #72
 bcc :+
 sbc #72
 cmp #72
 bcc :+
 sbc #72
: ldy swDir
 cpy #4
 bcc @cruise
 cpy #29
 bcs @cruise
 clc
 adc #72
 ldy cruiseView
 bne @high
 ldy swDir
 cpy #10
 bcc @ground
 cpy #23
 bcs @ground
@high:
 clc
 adc #72
 jmp @ground
@cruise:
 clc
 adc cruiseView
@ground:
 sta pan
 lda swAge
 lsr
 lsr
 lsr
 ora #$a0
 sta projectHi
 lda #0
 sta project
 lda swAge
 lsr
 lsr
 lsr
 lsr
 cmp #14
 bcc :+
 lda #13
: sta swell
 ldx gate
 lda flags,x
 beq deck
 ldy lapNo
 cpy #1
 bne :+
 eor #3
: sta kind
 cmp #1
 beq west
 lda ringX
 clc
 adc #14
 jmp position
west:
 lda ringX
 sec
 sbc #14
 jmp position
deck:
 sta kind
 lda ringX
position:
 sec
 sbc swX
 tay
 lda #$87
 sta $5115
 lda (project),y
 clc
 adc hull
 clc
 adc turn
 sta post
 lda #$86
 sta $5115
 rts
course: .byte 80,80,80,80,80,80,80,80,80,80,80,80,80
; 0 jumping dock, 1 leave yellow to port, 2 leave red to starboard.
flags: .byte 0,2,1,0,1,2,2,0,1,2,0,2,0
jumpArc: .byte 0,7,14,20,26,32,37,42,46,50,54,57,59,61,63,64,64,64,63,62,60,58,55,52,49,46,42,38,34,29,24,19,14

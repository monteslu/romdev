; Reef Rush Sprint. 160-wide play surface. N,E,S,W,fire.
swX=$a0
swY=$a1
buttons=$a2
frame=$a3
swTime=$a4
face=$a5
deep=$a6
swell=$a7
ringX=$a8
ringY=$a9
swAge=$aa
swDir=$ab
gate=$ac
hits=$ad
result=$ae
power=$af
lapNo=$b4
charge=$b5
helm=$b6
scene=$b9
trim=$ba
leanStep=$bb
leanFrac=$bc
distanceFrac=$bd
oldHelm=$b7
burst=$b8
init:
 lda #0
 sta trim
 sta leanFrac
 sta distanceFrac
 sta helm
 sta scene
 lda #4
 sta leanStep
 lda #0
 sta burst
 lda #0
 sta lapNo
 sta charge
 lda #80
 sta swX
 sta ringX
 lda #145
 sta swY
 lda #70
 sta ringY
 lda #0
 sta swDir
 sta swTime
 sta face
 sta frame
 sta deep
 sta gate
 sta hits
 sta result
 sta power
 sta swAge
 sta swell
impact:
 rts
tick:
 inc swTime
 lda result
 beq driving
 lda buttons
 and #17
 bne retry
 lda #2
 sta result
 rts
retry:
 lda result
 cmp #2
 bne impact
 jmp init
driving:
 ; Half-pixel steering. A released stick unwinds over four ticks.
 lda buttons
 and #2
 beq :+
 lda leanStep
 cmp #8
 bcs slideSki
 inc leanStep
 bne slideSki
: lda buttons
 and #8
 beq easeSki
 lda leanStep
 beq slideSki
 dec leanStep
 jmp slideSki
easeSki:
 lda leanStep
 cmp #4
 beq slideSki
 bcc :+
 dec leanStep
 bne slideSki
: inc leanStep
slideSki:
 ldx leanStep
 lda leanPose,x
 sta face
 txa
 clc
 adc leanFrac
 lsr
 tax
 lda #0
 rol
 sta leanFrac
 txa
 clc
 adc swX
 sec
 sbc #2
 cmp #18
 bcs :+
 lda #18
: cmp #143
 bcc :+
 lda #142
: sta swX
: lda burst
 beq :+
 dec burst
 lda burst
 lsr
 lsr
 tax
 lda splashPose,x
 sta face
: lda swTime
 and #8
 ora face
 ora deep
 sta frame
 ; Sample a travelling swell across the hull's lateral position.
 lda swX
 lsr
 lsr
 lsr
 clc
 adc swTime
 lsr
 lsr
 and #15
 tax
 lda bob,x
 ldx swDir
 beq :+
 sec
 sbc jumpArc,x
 dec swDir
 bne :+
 ldx #16
 stx burst
: sta swY
 ; Lift the bow as the hull reaches the sloping deck.
 lda swDir
 bne noLip
 lda swAge
 cmp #224
 bcc noLip
 lda swX
 sec
 sbc ringX
 clc
 adc #16
 cmp #33
 bcs noLip
 lda swAge
 sec
 sbc #224
 lsr
 lsr
 sta trim
 lda swY
 sec
 sbc trim
 sta swY
noLip:
 lda buttons
 and #17
 beq coast
 lda power
 beq accelerate
 lda swTime
 and #1
 bne roll
 lda charge
 cmp #4
 lda power
 bcc :+
 cmp #6
 bcs roll
 bcc accelerate
: cmp #6
 bcc :+
 dec power
: cmp #5
 bcs roll
accelerate:
 inc power
 bne roll
coast:
 lda power
 beq stop
 lda buttons
 and #4
 bne shed
 lda swY
 cmp #143
 bcs :+
 lda swTime
 and #CLIMB_MASK
 beq shed
 bne roll
: lda swTime
 and #GLIDE_MASK
 bne roll
shed:
 dec power
 beq stop
roll:
 ; Straighten and tuck through the spray. Add thrust before the normal
 ; carry check so a fast landing still crosses the next timing line.
 lda burst
 beq cruise
 lda buttons
 and #30
 cmp #20
 bne cruise
 lda swAge
 clc
 adc #2
 bcs cross
 sta swAge
cruise:
 ; Carry thirds of a distance unit. Full-rate machines draw twice as
 ; often, so the same approach takes the same time at either tick rate.
 lda gate
 ora lapNo
 beq opening
 lda power
 .if DISTANCE_SCALE = 2
 asl
 .endif
 clc
 adc distanceFrac
 ldx #0
 sec
divideStep:
 cmp #3
 bcc remainder
 sbc #3
 inx
 bne divideStep
remainder:
 sta distanceFrac
 txa
 jmp addStep
opening:
 lda power
addStep:
 clc
 adc swAge
 bcs cross
 sta swAge
 lsr
 lsr
 lsr
 tax
 lda approach,x
 sta ringY
 lda swAge
 lsr
 lsr
 lsr
 lsr
 cmp #14
 bcc :+
 lda #13
: sta swell
 jsr turnView
stop:
 rts
cross:
 lda swX
 sec
 sbc ringX
 clc
 adc #21
 cmp #43
 bcs miss
 cmp #5
 bcc :+
 cmp #38
 bcs :+
 lda #32
 sta swDir
: inc hits
 inc charge
 lda #0
 sta deep
 beq gateNext
miss:
 lda #16
 sta deep
 lda #0
 sta charge
 lda #1
 sta power
gateNext:
 inc gate
 ldx gate
 cpx #12
 bcc nextPost
 lda hits
 cmp #9
 bcc finish
 inc lapNo
 lda lapNo
 cmp #3
 bcs finish
 ldx #0
 stx hits
 stx gate
nextPost:
 lda lapNo
 cmp #1
 bne :+
 lda #160
 sec
 sbc course,x
 jmp placePost
: lda course,x
placePost:
 sta ringX
 lda #0
 sta swAge
 sta swell
 lda #69
 sta ringY
 rts
finish:
 lda #0
 sta swDir
 lda #80
 sta ringX
 lda #95
 sta ringY
 inc result
 lda hits
 cmp #9
 lda #14
 bcs :+
 lda #15
: sta swell
 rts
jumpArc: .byte 0,5,9,14,18,21,24,28,30,33,35,37,38,40,40,41,42,42,41,41,40,39,37,36,34,31,29,26,23,19,15,11,7
approach: .byte 69,70,71,72,73,74,75,76,77,79,81,83,85,87,89,91,93,95,97,99,102,105,108,111,114,117,120,124,128,132,136,140
splashPose: .byte 5,4,2,1
course: .byte 80,64,88,96,80,72,88,96,72,64,80,88
turnView:
 lda helm
 sta oldHelm
 lda gate
 asl
 asl
 asl
 asl
 sta helm
 lda swAge
 lsr
 lsr
 lsr
 lsr
 ora helm
 tax
 lda progressView,x
 sta scene
 ldy gate
 lda lapNo
 cmp #1
 beq mirrorBay
 lda course,y
 clc
 adc bends,x
 jsr aim
 lda headings,x
 jmp steerBay
mirrorBay:
 lda #160
 sec
 sbc course,y
 sec
 sbc bends,x
 jsr aim
 lda #128
 sec
 sbc headings,x
 and #127
steerBay:
 sta helm
 lda oldHelm
 sec
 sbc helm
 asl
 clc
 adc swX
 cmp #18
 bcs :+
 lda #18
: cmp #143
 bcc :+
 lda #142
: sta swX
 rts
; Keep the widest MARIA object on the playfield.
aim:
 cmp #60
 bcs :+
 lda #60
: cmp #101
 bcc :+
 lda #100
: sta ringX
 rts
leanPose: .byte 0,0,0,3,3,3,6,6,6
bob: .byte 145,143,141,141,142,144,146,149,149,148,145,144,143,144,146,147

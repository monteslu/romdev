    rend
    org $16000
    rorg $1000
; Bank 44: flight simulation and sound. Fire is active-low INPT4.
Init
    lda #0
    ldx #47
Erase
    sta $80,x
    dex
    bpl Erase
    lda #80
    sta plane
    sta lane
    sta aim
    lda #3
    sta lives
    lda #1
    sta zone
    lda #210
    sta fuel
    lda #10
    sta delay
    rts
Logic
    inc tick
    lda $280
    eor #255
    and #$f0
    sta pad
    lda $282
    and #1
    beq NewGame
    lda mode
    cmp #1
    beq Live
    cmp #2
    beq LostJet
    bit $4c
    bpl Trigger
    lda #0
    sta fire
    rts
Trigger
    lda fire
    bne Done
NewGame
    jsr Init
    inc mode
    inc fire
Done
    rts
LostJet
    dec timer
    bne Done
    dec lives
    bne Respawn
    lda #4
    sta mode
    rts
Respawn
    lda #80
    sta plane
    lda #185
    sta fuel
    lda #70
    sta inv
    lda #1
    sta mode
    rts
Live
    lda inv
    beq Control
    dec inv
Control
    lda pad
    and #$c0
    beq Edge
    cmp #$80
    beq Right
    dec plane
    jmp Edge
Right
    inc plane
Edge
    lda plane
    cmp #15
    bcs NotLeft
    lda #15
    sta plane
NotLeft
    cmp #146
    bcc Border
    lda #145
    sta plane
Border
    sec
    sbc #80
    jsr Absolute
    clc
    adc #4
    cmp limit
    bcc Guns
    lda inv
    bne Guns
    jmp Crash
Guns
    lda #0
    sta fire
    bit $4c
    bmi Airspeed
    inc fire
    lda shot
    bne Airspeed
    lda #1
    sta shot
    lda plane
    sta aim
    lda length
    bne Airspeed
    lda #1
    sta fx
    lda #5
    sta length
Airspeed
    inc phase
    ldx #3
    lda pad
    and #$20
    beq Cruise
    ldx #5
Cruise
    cpx phase
    bcc Advance
    beq Advance
    rts
Advance
    lda #0
    sta phase
    lda plane
    clc
    adc turn
    sta plane
    inc palette
    lda palette
    cmp #168
    bcc NextView
    lda #0
    sta palette
NextView
    inc view
    bne Check
    inc view+1
Check
    lda view+1
    beq BurnFuel
    lda view
    cmp #248
    bcc BurnFuel
    lda zone
    cmp #3
    bne More
    dec view
    lda #3
    sta mode
    lda #0
    sta kind
    sta shot
    rts
More
    inc zone
    lda #0
    sta view
    sta view+1
    sta serial
    sta kind
    lda #12
    sta delay
BurnFuel
    dec fuel
    bne TargetLogic
    jmp Crash
TargetLogic
    lda shot
    beq Objects
    ldx #5
    lda pad
    and #$10
    beq Launch
    ldx #8
Launch
    txa
    clc
    adc shot
    cmp #48
    bcc SaveShot
    lda #0
SaveShot
    sta shot
Objects
    lda delay
    beq CheckObject
    dec delay
CheckObject
    lda kind
    beq EmptyLane
    cmp #5
    bne Fly
    dec flash
    bne Return
    lda #0
    sta kind
    rts
EmptyLane
    lda delay
    bne Return
    ldx serial
    cpx #12
    bcs Return
    inc serial
    lda Pattern,x
    sta kind
    lda Lanes,x
    ldy zone
    cpy #2
    bne SetLane
    sta temp
    lda #160
    sec
    sbc temp
SetLane
    sta lane
    lda #36
    sta dist
    lda #42
    sec
    sbc zone
    sta delay
Return
    rts
Fly
    dec dist
    beq Pass
    lda kind
    cmp #1
    bne NoWiggle
    lda dist
    and #8
    beq Wiggle
    dec lane
    jmp NoWiggle
Wiggle
    inc lane
NoWiggle
    lda kind
    cmp #3
    beq Return
    cmp #4
    bne CanHit
    lda dist
    cmp #22
    bcs Return
CanHit
    lda shot
    beq Return
    sec
    sbc dist
    jsr Absolute
    cmp #5
    bcs Return
    lda aim
    sec
    sbc lane
    jsr Absolute
    cmp #11
    bcs Return
    lda #0
    sta shot
    lda #5
    sta kind
    sta flash
    inc score
    lda #2
    sta fx
    lda #12
    sta length
    rts
Pass
    ldx kind
    lda #0
    sta kind
    cpx #4
    beq Crash
    lda plane
    sec
    sbc lane
    jsr Absolute
    cmp #12
    bcs GoOn
    cpx #3
    bne Crash
    lda #229
    sta fuel
    lda #3
    sta fx
    lda #21
    sta length
GoOn
    rts
Crash
    lda inv
    bne GoOn
    lda #2
    sta mode
    lda #43
    sta timer
    lda #4
    sta fx
    lda #32
    sta length
    lda #0
    sta shot
    rts
Absolute
    bpl Positive
    eor #255
    clc
    adc #1
Positive
    rts
Pattern
    .byte 1,2,3,4,1,2,3,1,4,2,3,4
Lanes
    .byte 80,58,96,71,105,66,64,94,83,54,98,70

; A square-wave lead and independent noise/engine voice.
Audio
    inc beat
    lda beat
    cmp #12
    bcc Music
    lda #0
    sta beat
    inc music
Music
    lda music
    and #63
    tax
    lda Melody,x
    sta $57
    lda #12
    sta $55
    lda beat
    lsr
    tax
    lda Volume,x
    sta $59
    lda length
    beq Motor
    dec length
    ldx fx
    cpx #3
    beq Refill
    lda #8
    sta $56
    lda length
    lsr
    lsr
    clc
    adc #2
    sta $5a
    cpx #1
    beq Blast
    lda #27
    bne Frequency
Blast
    lda #8
    sec
    sbc length
Frequency
    sta $58
    rts
Refill
    lda #4
    sta $56
    lda length
    lsr
    lsr
    tax
    lda Chime,x
    sta $58
    lda #5
    sta $5a
    rts
Motor
    lda #0
    ldx mode
    cpx #1
    bne Silent
    lda #3
    sta $56
    lda #26
    sta $58
    lda #1
Silent
    sta $5a
    rts
Volume
    .byte 4,4,3,3,2,1
Chime
    .byte 9,11,14,16,19,22
Melody
    .byte 19,19,15,12,12,14,15,19,23,19,15,15,19,19,21,23
    .byte 24,24,21,15,12,12,14,15,17,17,21,21,19,17,14,17
    .byte 15,12,9,9,10,12,15,19,19,15,11,12,12,15,19,21
    .byte 23,19,14,14,11,12,14,19,20,20,17,14,12,12,17,20

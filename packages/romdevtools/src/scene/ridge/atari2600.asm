; Lower switchable 2 KiB banks are mapped at $1000. Code shared across
; switches and the display kernel live in the upper 2 KiB at $1800.
angle=$80
cell=$81
height=$83
jump=$84
score=$85
bits=$86
tick=$87
delay=$88
oldx=$89
oldy=$8a
face=$8b
sound=$8c
note=$8d
spin=$8e
fire=$8f
tx=$90
ty=$91
target=$92
cy=$93
foxX=$94
gemX=$95
gem=$96
bank=$98
ptr=$99
mask=$9b
feet=$9c
stride=$9d
aux=$9e
keys=$9f
shape=$a0
ink=$cc
WSYNC=$42
PF0=$4d
PF1=$4e
PF2=$4f
    rorg $1000
Logic
    inc tick
    lda jump
    beq NoAir
    dec jump
NoAir
    lda $280
    eor #$ff
    and #$f0
    sta keys
    lda $282
    and #1
    bne Pad
    jmp ResetState
Pad
    IFCONST FOX_HOLLOW
    lda fhLives
    bne ContinuePlay
    rts
ContinuePlay
    ENDIF
    bit $4c
    bpl Press
    lda #0
    sta fire
    sta spin
    beq Ready
Press
    lda keys
    and #$c0
    beq Leap
    lda #1
    sta fire
    lda delay
    bne WaitStep
    lda spin
    beq Rotate
    dec spin
    rts
Rotate
    ldx angle
    lda Cam,x
    clc
    adc face
    sta aux
    lda #8
    sta spin
    lda #1
    bit keys
    bvc Turn
    lda #$ff
Turn
    clc
    adc angle
    bpl PositiveYaw
    lda #27
PositiveYaw
    cmp #28
    bcc SaveYaw
    lda #0
SaveYaw
    sta angle
    tax
    lda aux
    sec
    sbc Cam,x
    and #7
    sta face
    rts
Leap
    lda fire
    ora jump
    bne Ready
    inc fire
    lda #36
    sta jump
    lda #9
    sta sound
    lda #20
    sta note
Ready
    lda delay
    beq Step
WaitStep
    dec delay
    rts
Step
    lda keys
    bne Move
    rts
Move
    lsr
    lsr
    lsr
    lsr
    tax
    lda Dir,x
    sta face
    ldx angle
    clc
    adc Cam,x
    and #7
    tax
    lda #0
    sta aux
    lda Delta,x
    bpl Forward
    dec aux
Forward
    clc
    adc cell
    tay
    lda cell+1
    adc aux
    sta keys
    ora #$10
    sta ptr+1
    jsr ReadHeight
    cmp #255
    beq Block
    ldx jump
    bne Accept
    sec
    sbc height
    bmi Accept
    cmp #11
    bcs Block
Accept
    jsr ReadHeight
    sta height
    sty cell
    lda keys
    sta cell+1
    lda tx
    sta oldx
    lda ty
    sta oldy
    lda #15
    sta delay
    inc stride
    lda height
    ora jump
    bne Search
    lda #4
    sta sound
    lda #28
    sta note
Search
    ldx #6
Next
    lda GemsL,x
    cmp cell
    bne More
    lda GemsH,x
    cmp cell+1
    bne More
    IFCONST FOX_HOLLOW
    jsr fhTouch
    bcc More
    ENDIF
    lda Flags,x
    and bits
    bne More
    lda Flags,x
    ora bits
    sta bits
    inc score
    lda #12
    sta sound
    lda #15
    sta note
    lda score
    cmp #7
    bne Block
    lda #48
    sta sound
    rts
More
    dex
    bpl Next
Block
    rts
; TIA has one spare player. Track the nearest remaining crystal.
; The 44-byte staging buffer can be borrowed during overscan.
Nearest
    lda cell
    and #31
    sta shape
    lda cell+1
    lsr
    lda cell
    ror
    lsr
    lsr
    lsr
    lsr
    sta shape+1
    lda cell+1
    and #2
    asl
    asl
    asl
    ora shape+1
    sta shape+1
    lda #100
    sta shape+2
    ldx #6
Consider
    lda Flags,x
    IFCONST FOX_HOLLOW
    cpx #6
    bne Eligible
    lda bits
    cmp #63
    bne Later
    lda Flags,x
Eligible
    ENDIF
    and bits
    bne Later
    lda GoalX,x
    sec
    sbc shape
    bcs PosX
    eor #255
    adc #1
PosX
    sta shape+3
    lda GoalZ,x
    sec
    sbc shape+1
    bcs PosZ
    eor #255
    adc #1
PosZ
    clc
    adc shape+3
    cmp shape+2
    bcs Later
    sta shape+2
    stx target
Later
    dex
    bpl Consider
    rts
    IFCONST FOX_HOLLOW
; HOLLOW
    ENDIF
GoalX
    .byte 25,20,11,6,11,20,26
GoalZ
    .byte 17,11,8,15,21,24,22
Dir
    .byte 0,4,0,0,6,5,7,6,2,3,1,2,0,4,0,0
Cam
    .byte 0,0,1,1,1,1,2,2,2,3,3,3,3,4,4,4,5,5,5,5,6,6,6,7,7,7,7,8
Delta
    .byte 32,33,1,225,224,223,255,31
    rend
    org $16800
    rorg $1000
Prepare
    lda #0
    ldx #43
Clear
    sta shape,x
    dex
    bpl Clear
    lda cell+1
    ora #$10
    sta ptr+1
    ldy cell
    jsr Project
    sta bank
    and #63
    sta ty
    stx tx
    lda aux
    sta mask
    lda delay
    beq Rest
    lsr
    lsr
    tax
    lda oldx
    sec
    sbc tx
    jsr Ease
    clc
    adc tx
    sta tx
    lda oldy
    sec
    sbc ty
    jsr Ease
    clc
    adc ty
    sta ty
Rest
    lda #5
    bit bank
    bpl Wide
    lda #0
Wide
    sta $44
    lda tx
    sec
    sbc #8
    bcs Inside
    lda #1
Inside
    bit bank
    bpl Full
    ; Compensate for the horizontal position strobe timing.
    clc
    adc #4
Full
    ; Compensate for the horizontal position strobe timing.
    clc
    adc #11
    cmp #149
    bcc Safe
    lda #148
Safe
    sta foxX
    lda #0
    sta cy
    lda #42
    sec
    sbc ty
    sta feet
    ; The shadow stays on the ground even as the fox jumps.
    tay
    lda mask
    and #1
    bne NoShadow
    lda height
    beq NoShadow
    lda #$3c
    sta shape-1,y
    lda #$00
    sta ink-1,y
NoShadow
    lda jump
    beq Dry
    tax
    lda Arc,x
    tax
Up
    inc feet
    lsr mask
    dex
    bne Up
    lda #24
    bne Paint
Dry
    lda face
    and #3
    beq Flat
    lda #16
    bne Paint
Flat
    lda face
    asl
Paint
    ; Each direction has an eight, seven and five row pose. The far
    ; pose also uses single-width player pixels.
    bit bank
    bmi Small
    bvc FullSize
    clc
    adc #32
    ldy #7
    bne DrawPose
Small
    clc
    adc #64
    ldy #5
    bne DrawPose
FullSize
    ldy #8
DrawPose
    sty keys
    tax
    ldy feet
Row
    lsr mask
    bcs Hide
    lda Colors,x
    sta ink,y
    lda Draw,x
    sta shape,y
Hide
    iny
    inx
    cpy #44
    bcs EndFox
    dec keys
    bne Row
EndFox
    ldy feet
    lda jump
    bne FindGem
    lda height
    bne Legs
    lda shape,y
    beq FindGem
    lda #$9e
    sta ink,y
    lda #$0e
    sta ink+1,y
    lda tick
    and #4
    beq Tiny
    lda #$a5
    bne Wave
Tiny
    lda #$42
Wave
    sta shape,y
    lda #$7e
    sta shape+1,y
    jmp FindGem
Legs
    lda stride
    and #1
    beq FindGem
    lda shape,y
    beq FindGem
    lda #$34
    sta shape,y
FindGem
    lda #60
    sta gemX
    ; Index beyond the last diamond pixel once all seven are gone.
    lda #47
    sta aux
    lda score
    cmp #7
    beq Found
    ldx target
    lda GemsH,x
    ora #$10
    sta ptr+1
    ldy GemsL,x
    jsr Project
    and #63
    sec
    sbc cy
    bcs Clip
    lda #4
Clip
    cmp #42
    bcc Place
    lda #41
Place
    sta aux
    txa
    clc
    adc #7
    cmp #149
    bcc GemInside
    lda #148
GemInside
    sta gemX
    IFCONST FOX_HOLLOW
    ldx target
    lda Flags,x
    and fhGuards
    beq Found
    lda tick
    and #32
    beq Found
    inc gemX
    inc gemX
    inc gemX
    ENDIF
Found
    lda #<Diamond
    clc
    adc aux
    sta gem
    lda #>Diamond
    adc #0
    sta gem+1
    rts
Ease
    cpx #0
    beq Zero
    cmp #128
    ror
    cpx #2
    beq Done
    cmp #128
    ror
    cpx #1
    beq Done
    sta aux
    asl
    clc
    adc aux
Done
    rts
Zero
    lda #0
    rts
Arc
    .byte 0,1,1,2,2,2,3,3,3,3,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,3,3,3,3,2,2,2,1,1,1
Draw
    .byte $66,$3c,$18,$7e,$3c,$db,$ff,$c3
    .byte $66,$3e,$1e,$7e,$7e,$ff,$ff,$c3
    .byte $36,$3c,$bc,$78,$3f,$7b,$7e,$66
    .byte $66,$18,$3c,$ff,$3c,$db,$ff,$c3
    .byte $24,$3c,$18,$7e,$5a,$7e,$42,0
    .byte $24,$3e,$1e,$7e,$7e,$7e,$42,0
    .byte $36,$bc,$78,$3f,$7b,$7e,$66,0
    .byte $66,$18,$ff,$3c,$db,$ff,$c3,0
    .byte $66,$3c,$7e,$db,$e7,0,0,0
    .byte $66,$3e,$7e,$ff,$e7,0,0,0
    .byte $36,$bc,$3f,$7b,$66,0,0,0
    .byte $66,$ff,$3c,$db,$e7,0,0,0
Colors
    .byte $00,$34,$0e,$36,$0e,$32,$38,$32
    .byte $00,$0e,$34,$36,$32,$34,$38,$32
    .byte $00,$34,$0e,$36,$0e,$32,$38,$32
    .byte $00,$34,$0e,$36,$0e,$32,$38,$32
    .byte $00,$36,$0e,$0e,$32,$38,$32,0
    .byte $00,$0e,$34,$36,$32,$36,$32,0
    .byte $00,$36,$34,$0e,$32,$38,$32,0
    .byte $00,$36,$34,$0e,$32,$38,$32,0
    .byte $00,$34,$0e,$32,$38,0,0,0
    .byte $00,$0e,$34,$36,$38,0,0,0
    .byte $00,$34,$0e,$32,$38,0,0,0
    .byte $00,$34,$0e,$32,$38,0,0,0
    rend
    org $1f800
    rorg $1800
Start
    sei
    cld
    ldx #$ff
    txs
    lda #0
Boot
    sta $00,x
    dex
    bne Boot
    jsr ResetState
Frame
    lda #2
    sta $41
    sta $40
    sta WSYNC
    sta WSYNC
    sta WSYNC
    lda #0
    sta $40
    lda #43
    sta $296
    lda #45
    sta $3f
    jsr Prepare
    lda angle
    lsr
    sta $3f
    lda face
    cmp #5
    lda #0
    bcc Right
    lda #8
Right
    sta $4b
    lda tick
    and #16
    beq Spark
    lda #$0e
    bne Shine
Spark
    lda #$1e
Shine
    IFCONST FOX_HOLLOW
    ldx target
    ldy fhLives
    beq Fallen
    pha
    lda Flags,x
    and fhGuards
    beq NoBat
    pla
    lda #$48
    bne SetInk
NoBat
    pla
    jmp SetInk
Fallen
    lda #0
SetInk
    ENDIF
    sta $47
    sta WSYNC
    sta $6b
    lda foxX
    sta WSYNC
    sec
Fine0
    sbc #15
    bcs Fine0
    eor #7
    asl
    asl
    asl
    asl
    sta $50
    sta $60
    lda gemX
    sta WSYNC
    sec
Fine1
    sbc #15
    bcs Fine1
    eor #7
    asl
    asl
    asl
    asl
    sta $51
    sta $61
    sta WSYNC
    sta $6a
Burn
    lda $284
    bne Burn
    sta WSYNC
    sta $41
    lda #1
    sta $4a
    lda #$90
    sta $49
    ldx score
    IFCONST FOX_HOLLOW
    ldy fhRound
    lda Skies,y
    sta $49
    ENDIF
    lda Bar,x
    sta PF1
    IFCONST FOX_HOLLOW
    ldx fhLives
    lda Bar,x
    sta PF2
    ENDIF
    lda #$1e
    sta $48
    sta WSYNC
    sta WSYNC
    lda #$2a
    sta $48
    sta WSYNC
    sta WSYNC
    sta WSYNC
    sta WSYNC
    lda #$24
    sta $48
    sta WSYNC
    sta WSYNC
    lda #0
    sta PF1
    IFCONST FOX_HOLLOW
    sta PF2
    ENDIF
    sta WSYNC
    sta WSYNC
    sta WSYNC
    sta WSYNC
    lda #0
    sta $4a
    lda #$64
    sta $49
    lda #$1e
    sta $48
    sta WSYNC
    sta WSYNC
    sta WSYNC
    sta WSYNC
    sta WSYNC
    sta WSYNC
    sta WSYNC
    sta WSYNC
    sta WSYNC
    sta WSYNC
    sta WSYNC
    ldy #42
    ldx cy
    lda angle
    lsr
    lda shape-1,y
    bcs Odd
    jmp Layer
Odd
    jmp OddLayer
; Two views per 3F bank. Separate absolute loads let both kernels
; finish the first PF1 write by cycle 24, ahead of the left edge.
Layer
    sta WSYNC
    sta $5b
    lda ink-1,y
    sta $46
    lda $1000,x
    sta PF0
    lda $102a,x
    sta PF1
    lda $1054,x
    sta PF2
    lda $107e,x
    sta PF0
    lda $10a8,x
    sta PF1
    lda $10d2,x
    sta PF2
    lda (gem),y
    sta WSYNC
    sta $5c
    lda River,y
    sta $49
    lda $1100,x
    sta PF0
    lda $112a,x
    sta PF1
    lda $1154,x
    sta PF2
    lda $117e,x
    sta PF0
    lda $11a8,x
    sta PF1
    lda $11d2,x
    sta PF2
    sta WSYNC
    lda Meadow,y
    sta $48
    bit $80
    lda $1200,x
    sta PF0
    lda $122a,x
    sta PF1
    lda $1254,x
    sta PF2
    lda $127e,x
    sta PF0
    lda $12a8,x
    sta PF1
    lda $12d2,x
    sta PF2
    sta WSYNC
    bit $80
    bit $80
    nop
    nop
    lda $1300,x
    sta PF0
    lda $132a,x
    sta PF1
    lda $1354,x
    sta PF2
    lda $137e,x
    sta PF0
    lda $13a8,x
    sta PF1
    lda $13d2,x
    sta PF2
    inx
    dey
    beq SkipOdd
    lda shape-1,y
    jmp Layer
SkipOdd
    jmp Tail
OddLayer
    sta WSYNC
    sta $5b
    lda ink-1,y
    sta $46
    lda $1400,x
    sta PF0
    lda $142a,x
    sta PF1
    lda $1454,x
    sta PF2
    lda $147e,x
    sta PF0
    lda $14a8,x
    sta PF1
    lda $14d2,x
    sta PF2
    lda (gem),y
    sta WSYNC
    sta $5c
    lda River,y
    sta $49
    lda $1500,x
    sta PF0
    lda $152a,x
    sta PF1
    lda $1554,x
    sta PF2
    lda $157e,x
    sta PF0
    lda $15a8,x
    sta PF1
    lda $15d2,x
    sta PF2
    sta WSYNC
    lda Meadow,y
    sta $48
    bit $80
    lda $1600,x
    sta PF0
    lda $162a,x
    sta PF1
    lda $1654,x
    sta PF2
    lda $167e,x
    sta PF0
    lda $16a8,x
    sta PF1
    lda $16d2,x
    sta PF2
    sta WSYNC
    bit $80
    bit $80
    nop
    nop
    lda $1700,x
    sta PF0
    lda $172a,x
    sta PF1
    lda $1754,x
    sta PF2
    lda $177e,x
    sta PF0
    lda $17a8,x
    sta PF1
    lda $17d2,x
    sta PF2
    inx
    dey
    beq Tail
    lda shape-1,y
    jmp OddLayer
Tail
    sta WSYNC
    lda #0
    sta $49
    sta PF0
    sta PF1
    sta PF2
    sta $5b
    sta $5c
    sta WSYNC
    lda #2
    sta $41
    lda #35
    sta $296
    lda #44
    sta $3f
    jsr Logic
    jsr Nearest

    lda #4
    sta $55
    ldx sound
    beq Mute
    dec sound
    lda score
    cmp #7
    beq Fanfare
    dec note
    lda note
    jmp Tone
Fanfare
    txa
    lsr
    lsr
    lsr
    tax
    lda Song,x
Tone
    sta $57
    lda #6
    bne Volume
Mute
    lda #0
Volume
    sta $59
Overscan
    lda $284
    bne Overscan
    sta WSYNC
    jmp Frame
Song
    .byte 5,7,10,14,16,21,25
    IFCONST FOX_HOLLOW
Skies
    .byte $90,$30,$b0
    ENDIF
Bar
    .byte 0,128,192,224,240,248,252,254
ReadHeight
    lda #42
    sta $3f
    lda (ptr),y
    ldx #44
    stx $3f
    rts
; The shared table stores the low and high bytes separately. Fetch all
; three fields together before returning to the preparation bank.
Project
    lda #43
    sta $3f
    lda (ptr),y
    tax
    lda ptr+1
    ora #4
    sta ptr+1
    lda (ptr),y
    sta ptr+1
    stx ptr
    lda angle
    clc
    adc #14
    sta $3f
    ldy #2
    lda (ptr),y
    sta aux
    dey
    lda (ptr),y
    pha
    dey
    lda (ptr),y
    tax
    sty ptr
    lda #45
    sta $3f
    pla
    rts
ResetState
    lda #0
    ldx #31
ResetLoop
    sta $80,x
    dex
    bpl ResetLoop
    IFCONST FOX_HOLLOW
    lda #0
    sta fhRound
    lda #3
    sta fhLives
    lda #106
    sta fhGuards
    ENDIF
    lda #242
    sta cell
    lda #1
    sta cell+1
    lda #41
    sta height
    rts
Flags
    .byte 1,2,4,8,16,32,64
GemsL
    .byte 57,116,11,230,171,20,218
GemsH
    .byte 2,1,1,1,2,3,2
Diamond
    ds 42,0
    .byte $18,$3c,$6e,$3c,$18
    ds 48,0
    align 256
River
    ds 7,$96
    ds 6,$94
    ds 6,$a4
    ds 7,$a2
    ds 5,$b2
    ds 2,$82
    ds 2,$64
    ds 2,$86
    ds 1,$2c
    ds 1,$2a
    ds 1,$38
    ds 1,$36
    ds 2,$54
Meadow
    ds 5,$dc
    ds 6,$da
    ds 6,$ca
    ds 6,$ba
    ds 5,$b8
    ds 3,$a8
    ds 2,$8a
    ds 2,$9a
    ds 1,$2a
    ds 1,$2c
    ds 6,$1e
    rend
    org $1fffc
    .word Start,Start

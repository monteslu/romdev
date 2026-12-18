; Bank 42: path geometry. X positions are color clocks and depth
; is distance along the winding course in projection steps.
view=$80
mode=$82
plane=$83
fuel=$84
lives=$85
score=$86
zone=$87
tick=$88
timer=$89
phase=$8a
kind=$8b
lane=$8c
dist=$8d
delay=$8e
serial=$8f
shot=$90
aim=$91
inv=$92
pad=$93
turn=$94
limit=$95
flash=$96
fire=$97
fx=$98
length=$99
p0x=$9a
p1x=$9b
boltX=$9c
p1row=$9d
boltRow=$9e
p1size=$9f
p1ink=$a0
path=$a1
temp=$a3
sign=$a4
mul=$a5
bullet=$a6
count=$a8
ptr=$a9
music=$ab
beat=$ac
palette=$ad
jetGfx=$ae
target=$b0
hud=$da
WSYNC=$42
PF0=$4d
PF1=$4e
PF2=$4f
Geometry
    ldx view
    lda view+1
    bne HighPath
    lda Half,x
    sta limit
    lda Drift,x
    jmp GotTurn
HighPath
    lda Half+256,x
    sta limit
    lda Drift+256,x
GotTurn
    sta turn
    lda view
    sta path
    lda view+1
    ora #$10
    sta path+1
    lda lane
    ldy dist
    jsr Project
    sta p1x
    stx p1row
    lda aim
    ldy shot
    jsr Project
    sta boltX
    stx boltRow
    rts
Project
    clc
    adc (path),y
    ldx #0
    stx temp
    ldx #0
    stx mul
    sty count
    ldy #0
    sec
    sbc (path),y
    sec
    sbc #80
    sta sign
    bpl Ppos
    eor #255
    clc
    adc #1
Ppos
    sta temp
    ldy count
    ldx Scale,y
    lda #8
Multiply
    clc
    adc temp
    bcc NoCarry
    inc mul
NoCarry
    dex
    bne Multiply
    lsr mul
    ror
    lsr mul
    ror
    lsr mul
    ror
    lsr mul
    ror
    bit sign
    bpl PosX
    eor #255
    clc
    adc #1
PosX
    clc
    adc #80
    ldx Depth,y
    rts
    rend
    org $15800
    rorg $1000
; Bank 43: stage sprites and status panel while blanked.
Prepare
    ldx #41
    lda #0
BlankTarget
    sta target,x
    dex
    bpl BlankTarget
    lda plane
    clc
    adc #3
    sta p0x
    lda #0
    sta p1size
    sta $4b
    ldx #0
    lda pad
    and #$c0
    beq Flat
    ldx #1
    and #$80
    beq Flat
    lda #8
    sta $4b
Flat
    lda inv
    and #4
    beq Visible
    ldx #3
Visible
    lda mode
    cmp #2
    bne Flying
    ldx #2
Flying
    lda PlaneLo,x
    sta jetGfx
    lda PlaneHi,x
    sta jetGfx+1
    lda #<Beam
    sec
    sbc boltRow
    sta bullet
    lda #>Beam
    sbc #0
    sta bullet+1
    lda boltX
    clc
    adc #10
    sta boltX
    lda shot
    bne HasShot
    lda #<Empty
    sta bullet
    lda #>Empty
    sta bullet+1
HasShot
    ldx kind
    bne HaveActor
    jmp DrawHud
HaveActor
    lda Tints,x
    sta p1ink
    lda dist
    cmp #22
    bcs Small
    lda #5
    sta p1size
    cpx #4
    bne FullSize
    lda #7
    sta p1size
    lda p1x
    sec
    sbc #8
    sta p1x
    jmp FullSize
Small
    cpx #4
    bne Mini
    lda #5
    sta p1size
    jmp FullSize
Mini
    lda p1x
    clc
    adc #4
    sta p1x
    txa
    clc
    adc #5
    tax
FullSize
    lda p1x
    clc
    adc #3
    sta p1x
    txa
    asl
    asl
    asl
    tax
    ldy p1row
    dey
    dey
    dey
    lda #8
    sta count
Stamp
    lda Art,x
    sta target,y
    iny
    inx
    dec count
    bne Stamp
DrawHud
    ldx #29
    lda mode
    beq Menu
    cmp #3
    beq Medal
    cmp #4
    beq Ended
    ldx #29
FillHud
    lda Instruments,x
    sta hud,x
    dex
    bpl FillHud
    lda fuel
    lsr
    lsr
    lsr
    lsr
    tax
    lda Meter1,x
    sta hud+7
    sta hud+13
    sta hud+19
    lda lives
    jsr Digit
    ldy #2
    jsr HighRev
    lda zone
    jsr Digit
    ldy #4
    jsr ZoneDigit
    lda score
    ldx #0
Tens
    cmp #10
    bcc DoneTen
    sec
    sbc #10
    inx
    bne Tens
DoneTen
    pha
    txa
    jsr Digit
    ldy #5
    jsr LowRev
    pla
    jsr Digit
    ldy #5
    jmp HighRev
Menu
    lda Title,x
    sta hud,x
    dex
    bpl Menu
    rts
Medal
    lda Clear,x
    sta hud,x
    dex
    bpl Medal
    rts
Ended
    lda Lost,x
    sta hud,x
    dex
    bpl Ended
    rts
Digit
    sta temp
    asl
    asl
    clc
    adc temp
    tax
    lda #5
    sta count
    rts
HighRev
    lda Backwards,x
    asl
    asl
    asl
    asl
    ora hud,y
    sta hud,y
    tya
    clc
    adc #6
    tay
    inx
    dec count
    bne HighRev
    rts
LowRev
    lda Backwards,x
    ora hud,y
    sta hud,y
    tya
    clc
    adc #6
    tay
    inx
    dec count
    bne LowRev
    rts
ZoneDigit
    lda Numbers,x
    asl
    asl
    asl
    asl
    asl
    ora hud,y
    sta hud,y
    tya
    clc
    adc #6
    tay
    inx
    dec count
    bne ZoneDigit
    rts

PlaneLo
    .byte <Jet,<Banked,<Flare,<Empty
PlaneHi
    .byte >Jet,>Banked,>Flare,>Empty
Tints
    .byte $00,$4e,$2e,$ce,$2a,$1e
Art
    .byte 0,0,0,0,0,0,0,0
    .byte 0,$24,$18,$7e,$ff,$99,$42,$81
    .byte 0,$18,$3c,$7e,$ff,$3c,$18,$08
    .byte $7e,$42,$52,$5a,$52,$5e,$42,$7e
    .byte $42,$42,$ff,$ff,$66,$42,$42,$42
    .byte $49,$3a,$7e,$ff,$7f,$3e,$51,$24
    .byte 0,0,0,$18,$7e,$42,0,0
    .byte 0,0,0,$3c,$7e,$18,0,0
    .byte 0,0,$3c,$24,$2c,$3c,0,0
    .byte 0,0,$ff,$ff,$42,0,0,0
    .byte 0,$42,$3c,$7e,$ff,$3c,$22,0

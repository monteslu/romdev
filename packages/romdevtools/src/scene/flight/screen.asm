; Fixed 2 KiB. All writes to TIA through $40 mirrors except 3F select.
    rend
    org $1f800
    rorg $1800
Start
    sei
    cld
    ldx #255
    txs
    lda #0
Boot
    sta $00,x
    dex
    bne Boot
    lda #44
    sta $3f
    jsr Init
    lda #42
    sta $3f
    jsr Geometry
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
    lda #43
    sta $3f
    jsr Prepare
    lda palette
    lsr
    lsr
    sta $3f
    lda #$15
    sta $44
    lda p1size
    sta $45
    ldx zone
    lda WaterLo-1,x
    sta ptr
    lda WaterHi-1,x
    sta ptr+1
    lda GroundLo-1,x
    sta sign
    lda GroundHi-1,x
    sta sign+1
    lda p1ink
    sta $47
    sta WSYNC
    sta $6b
    lda p0x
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
    lda p1x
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
    lda boltX
    sta WSYNC
    sec
Fine2
    sbc #15
    bcs Fine2
    eor #7
    asl
    asl
    asl
    asl
    sta $52
    sta $62
    sta WSYNC
    sta $6a
Burn
    lda $284
    bne Burn
    sta WSYNC
    sta $41
    sta $4a
    sta $49
    lda #$1e
    sta $48
    lda fuel
    cmp #48
    bcs Ready
    lda #$46
    sta $48
Ready
    sta WSYNC
    sta WSYNC
    sta WSYNC
    ldx #0
    ldy #3
HudRow
    sta WSYNC
    bit $80
    bit $80
    nop
    nop
    lda hud,x
    sta PF0
    lda hud+1,x
    sta PF1
    lda hud+2,x
    sta PF2
    lda hud+3,x
    sta PF0
    lda hud+4,x
    sta PF1
    lda hud+5,x
    sta PF2
    dey
    bne HudRow
    txa
    clc
    adc #6
    tax
    ldy #3
    cpx #30
    bcc HudRow
    sta WSYNC
    lda #0
    sta PF0
    sta PF1
    sta PF2
    sta WSYNC
    sta WSYNC
    sta WSYNC
    lda #$72
    sta $49
    lda #$1e
    sta $48
    sta WSYNC
    sta WSYNC
    ldy #42
    ldx #0
    lda palette
    and #2
    beq BaseIndex
    ldx #42
BaseIndex
    lda palette
    lsr
    lda (jetGfx),y
    bcs Odd
    jmp Layer
Odd
    jmp OddLayer
; Reuse Ridge's two asymmetric playfield kernels. Each iteration writes
; four scanlines, two player shapes, a cannon missile and depth colors.
Layer
    sta WSYNC
    sta $5b
    lda JetInk,y
    sta $46
    lda $1000,x
    sta PF0
    lda $1054,x
    sta PF1
    lda $10a8,x
    sta PF2
    lda $1100,x
    sta PF0
    lda $1154,x
    sta PF1
    lda $11a8,x
    sta PF2
    lda target-1,y
    sta WSYNC
    sta $5c
    lda (ptr),y
    sta $49
    lda $1000,x
    sta PF0
    lda $1054,x
    sta PF1
    lda $10a8,x
    sta PF2
    lda $1100,x
    sta PF0
    lda $1154,x
    sta PF1
    lda $11a8,x
    sta PF2
    sta WSYNC
    lda (sign),y
    sta $48
    bit $80
    lda $1200,x
    sta PF0
    lda $1254,x
    sta PF1
    lda $12a8,x
    sta PF2
    lda $1300,x
    sta PF0
    lda $1354,x
    sta PF1
    lda $13a8,x
    sta PF2
    sta WSYNC
    lda (bullet),y
    sta $5d
    nop
    lda $1200,x
    sta PF0
    lda $1254,x
    sta PF1
    lda $12a8,x
    sta PF2
    lda $1300,x
    sta PF0
    lda $1354,x
    sta PF1
    lda $13a8,x
    sta PF2
    inx
    dey
    beq SkipOdd
    lda (jetGfx),y
    jmp Layer
SkipOdd
    jmp Tail
OddLayer
    sta WSYNC
    sta $5b
    lda JetInk,y
    sta $46
    lda $1400,x
    sta PF0
    lda $1454,x
    sta PF1
    lda $14a8,x
    sta PF2
    lda $1500,x
    sta PF0
    lda $1554,x
    sta PF1
    lda $15a8,x
    sta PF2
    lda target-1,y
    sta WSYNC
    sta $5c
    lda (ptr),y
    sta $49
    lda $1400,x
    sta PF0
    lda $1454,x
    sta PF1
    lda $14a8,x
    sta PF2
    lda $1500,x
    sta PF0
    lda $1554,x
    sta PF1
    lda $15a8,x
    sta PF2
    sta WSYNC
    lda (sign),y
    sta $48
    bit $80
    lda $1600,x
    sta PF0
    lda $1654,x
    sta PF1
    lda $16a8,x
    sta PF2
    lda $1700,x
    sta PF0
    lda $1754,x
    sta PF1
    lda $17a8,x
    sta PF2
    sta WSYNC
    lda (bullet),y
    sta $5d
    nop
    lda $1600,x
    sta PF0
    lda $1654,x
    sta PF1
    lda $16a8,x
    sta PF2
    lda $1700,x
    sta PF0
    lda $1754,x
    sta PF1
    lda $17a8,x
    sta PF2
    inx
    dey
    beq Tail
    lda (jetGfx),y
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
    sta $5d
    sta WSYNC
    lda #2
    sta $41
    lda #35
    sta $296
    lda #44
    sta $3f
    jsr Logic
    jsr Audio
    lda #42
    sta $3f
    jsr Geometry
Overscan
    lda $284
    bne Overscan
    sta WSYNC
    jmp Frame
    align 256
JetInk
    ds 6,$2c
    .byte $28,$3a,$44,$0e,$48,$46,$0e
    ds 30,$1e
River
    ds 9,$96
    ds 6,$94
    ds 7,$84
    ds 7,$82
    ds 4,$92
    ds 2,$44
    ds 2,$36
    ds 2,$56
    ds 2,$54
    ds 2,$72
Meadow
    ds 7,$cc
    ds 9,$ca
    ds 8,$ba
    ds 6,$b8
    ds 3,$b6
    ds 3,$96
    ds 2,$2c
    ds 5,$1e
Jet
    ds 6,0
    .byte $24,$66,$3c,$ff,$7e,$18,$18
    ds 30,0
Banked
    ds 5,0
    .byte $c0,$60,$3c,$3e,$3b,$1f,$06,$02
    ds 30,0
Flare
    ds 5,0
    .byte $42,$2c,$7e,$bb,$ff,$7c,$2a,$81
    ds 30,0
Empty
    ds 46,0
Beam
    .byte 2,2
    ds 43,0
WaterLo
    .byte <River,<Dusk,<Night
WaterHi
    .byte >River,>Dusk,>Night
GroundLo
    .byte <Meadow,<Canyon,<Ice
GroundHi
    .byte >Meadow,>Canyon,>Ice
    align 256
Dusk
    ds 8,$88
    ds 7,$86
    ds 8,$84
    ds 10,$82
    ds 2,$76
    ds 2,$8a
    ds 2,$8c
    ds 2,$8e
    ds 2,$a6
Canyon
    ds 10,$2c
    ds 8,$28
    ds 6,$36
    ds 9,$34
    ds 3,$46
    ds 7,$1e
Night
    ds 9,$66
    ds 7,$64
    ds 9,$62
    ds 8,$72
    ds 2,$52
    ds 2,$54
    ds 2,$56
    ds 2,$58
    ds 2,$5a
Ice
    ds 11,$ac
    ds 7,$aa
    ds 7,$a8
    ds 8,$a6
    ds 3,$94
    ds 7,$3e
    rend
    org $1fffc
    .word Start,Start

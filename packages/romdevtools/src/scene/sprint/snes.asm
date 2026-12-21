lorom
org $00ffc0
 db "REEF RUSH SPRINT     "
 db $20,$00,$09,$00,$01,$33,$00
 dw $ffff,$0000
org $00fffc
 dw reset,reset
org $008000
reset:
 sei
 clc
 xce
 cld
 rep #$10
 ldx #$1fff
 txs
 sep #$20
 lda #$80
 sta $2100
 sta $2115
 stz $4200
 stz $420c
 lda #$01
 sta $2105
 sta $4200
 lda #$40
 sta $210b
 lda #$50
 sta $2107
 lda #$59
 sta $2108
 lda #$01
 sta $212d
 lda #$02
 sta $2130
 ; Blend only spray and reflection sprites. BG2 is solid deck paint.
 lda #$50
 sta $2131
 stz $2133
 lda #$13
 sta $212c
 lda #$03
 sta $2101
 stz $2121
 ldx #$0000
pal:
 lda colors,x
 sta $2122
 inx
 cpx #$00a0
 bne pal
 lda #$80
 sta $2121
 ldx #$0000
objpal:
 lda colors,x
 sta $2122
 inx
 cpx #$0020
 bne objpal
 lda #$c0
 sta $2121
 ldx #$0000
wakepal:
 lda colors,x
 sta $2122
 inx
 cpx #$0020
 bne wakepal
 ldx #$1801
 stx $4300
 ldx #$0000
 stx $2116
 ldx #$8000
 stx $4302
 stx $4305
 lda #$01
 sta $4304
 sta $420b
 ldx #$8000
 stx $4302
 stx $4305
 lda #$02
 sta $4304
 lda #$01
 sta $420b
 lda #$00
 ldy #$5000
 ldx #$0200
 jsr map
 jsr UploadTune
 ldx #$021f
clear:
 stz $0200,x
 dex
 bpl clear
 ldx #$01fc
 lda #$f0
hide:
 sta $0201,x
 dex
 dex
 dex
 dex
 bpl hide
 ldx #$003f
clearvars:
 stz $00,x
 dex
 bpl clearvars
 stz $210d
 stz $210d
 stz $210e
 stz $210e
home:
 stz $06
 stz $47
 stz $48
 stz $49
 stz $4a
 stz $50
 stz $51
 stz $52
 stz $53
 stz $54
 stz $55
 stz $45
 stz $46
 stz $43
 stz $44
 stz $40
 stz $41
 stz $42
 lda #$20
 sta $20
 sta $21
 sta $22
 stz $29
 lda #$80
 sta $00
 lda #$95
 sta $01
 stz $02
 stz $04
 jsr splash
loop:
 lda $00
 sta $2f
 lda $01
 sta $30
 stz $02
 lda $4219
 sta $05
 and #$10
 beq +
 jmp home
+
 lda $42
 beq .race
 lda $4218
 ora $05
 and #$88
 beq .armed
 lda $42
 cmp #$02
 bne +
 jmp home
+
 jmp .same
.armed:
 lda #$02
 sta $42
 jmp .same
.race:
 jsr steer
 jsr throttle
 bcs .fast
 jmp .place
.fast:
 jsr carve
 inc $06
 lda $06
 cmp #$3c
 bcs +
 jmp .place
+
 lda $00
 sec
 sbc $08
 clc
 adc #$22
 cmp #$45
 bcs .miss
 cmp #$02
 bcc .side
 cmp #$43
 bcs .side
 lda #$38
 sta $43
.side:
 inc $41
 inc $46
 stz $04
 bra .next
.miss:
 stz $46
 lda #$80
 sta $04
.next:
 stz $06
 inc $40
 lda $40
 cmp #$0c
 bcc .place
 lda $41
 cmp #$09
 bcc .over
 inc $45
 lda $45
 cmp #$03
 bcs .over
 stz $40
 stz $41
 bra .place
.over:
 stz $47
 stz $43
 inc $42
 lda #$80
 sta $08
 lda #$64
 sta $0a
 lda $41
 cmp #$09
 lda #$3c
 bcs .result
.loss:
 lda #$3e
.result:
 sta $06
 jmp .same
.place:
 ldx $40
 rep #$20
 txa
 and #$00ff
 tax
 sep #$20
 lda $45
 cmp #$01
 bne .normalLane
 lda lanes,x
 eor #$ff
 inc
 bra +
.normalLane:
 lda lanes,x
+
 clc
 adc $52
 sta $08
 rep #$20
 lda $06
 and #$003f
 tax
 sep #$20
 lda depth,x
 sta $0a
.same:
 lda $44
 beq .lift
 dec $44
.lift:
 lda #$95
 sta $01
 ; Sample the two-frame ocean phase along the hull's current lane.
 lda $00
 lsr
 lsr
 lsr
 lsr
 sta $4b
 lda $03
 lsr
 lsr
 lsr
 clc
 adc $4b
 and #$0f
 rep #$20
 and #$000f
 tax
 sep #$20
 lda waveHeight,x
 sta $01
 lda $43
 bne .airborne
 ; Ride up the deck during the last six phases before launch.
 lda $42
 bne .sea
 lda $06
 cmp #$36
 bcc .sea
 lda $00
 sec
 sbc $08
 clc
 adc #$20
 cmp #$41
 bcs .sea
 lda $06
 sec
 sbc #$35
 asl
 sta $4b
 lda $01
 sec
 sbc $4b
 sta $01
 stz $04
 bra .sea
.airborne:
 rep #$20
 and #$00ff
 tax
 sep #$20
 lda $01
 sec
 sbc arc,x
 sta $01
 dec $43
 bne .sea
 lda #$18
 sta $53
 lda $00
 sta $54
 lda #$95
 sta $55
 stz $29
 lda $02
 bne .sea
 lda $05
 and #$04
 beq .sea
 lda #$18
 sta $44
.sea:
 inc $03
 lda $03
 and #$07
 bne .done
 inc $0c
.done:
 jsr wake
 jsr draw
 jsr meter
 jsr blank
 jsr skyline
 lda $43
 rep #$20
 and #$00ff
 tax
 sep #$20
 lda arc,x
 lsr
 lsr
 sta $210e
 stz $210e
 lda $03
 lsr
 and #$3f
 ; Two extra map rows let us tilt down over the waves at the apex.
 ; Include one padding word so map can distinguish the dock DMA.
 ldy #$5180
 ldx #$0482
 jsr map
 lda $06
 ora #$40
 ldy #$5800
 ldx #$0480
 jsr map
 lda $06
 ora #$80
 ldy #$4010
 ldx #$0800
 jsr map
 stz $2102
 stz $2103
 ldx #$0400
 stx $4310
 ldx #$0200
 stx $4312
 stz $4314
 ldx #$0220
 stx $4315
 lda #$02
 sta $420b
 rep #$20
 lda #$0080
 sec
 sbc $08
 sep #$20
 sta $210f
 xba
 sta $210f
 lda #$48
 sec
 sbc $0a
 sta $2110
 stz $2110
 lda #$0f
 sta $2100
.poll:
 lda $4212
 and #$01
 bne .poll
 jmp loop
waveHeight: db 149,150,152,152,150,149,147,146,147,149,150,150,149,148,147,148
arc:
 db AIRTABLE
depth:
 db 79,79,80,80,81,81,82,82,83,83,84,84,85,86,87,87,88,89,90,91,92,92,93,94,95,96,98,99,100,101,102,103,105,106,107,108,110,111,113,114,116,117,119,120,122,123,125,127,128,130,132,134,135,137,139,141,143,145,147,149
route:
 db $80,$4e,$aa,$7d,$c5,$73,$3e,$86,$bb,$6b,$a5,$55
map:
 sty $2116
 stx $4305
 sta $10
 lsr
 lsr
 lsr
 lsr
 clc
 adc #$03
 sta $4304
 lda $10
 and #$0f
 asl
 asl
 asl
 ora #$80
 cpx #$0482
 bne .ready
 ora #$03
.ready:
 sta $4303
 stz $4302
 lda #$01
 sta $420b
 rts
splash:
 stz $06
 lda $00
 sta $08
 lda $01
 sta $0a
 rts
blank:
 lda $4212
 bmi blank
.v:
 lda $4212
 bpl .v
 rts
draw:
 lda $00
 sec
 sbc #$10
 sta $12
 lda $0c
 and #$01
 adc $01
 sec
 sbc #$19
 sta $13
 lda $04
 beq .surface
 lda $13
 clc
 adc #$09
 sta $13
.surface:
 lda $03
 lsr
 and #$04
 ora $02
 asl
 asl
 asl
 asl
 sta $14
 lda $04
 beq .out
 lda $14
 and #$3f
 ora #$80
 sta $14
.out:
 ldx #$0000
 lda #$04
 sta $15
.row:
 ldy #$0004
 lda $12
 sta $16
.tile:
 lda $16
 sta $0200,x
 clc
 adc #$08
 sta $16
 lda $13
 sta $0201,x
 lda $14
 inc $14
 sta $0202,x
 lda #$30
 sta $0203,x
 inx
 inx
 inx
 inx
 dey
 bne .tile
 lda $13
 clc
 adc #$08
 sta $13
 dec $15
 bne .row
 ; Broken reflection follows the swimmer. Other droplets stay at impact.
 lda $04
 bne .noReflection
 lda $00
 sec
 sbc #$08
 sta $0200,x
 clc
 adc #$08
 sta $0204,x
 lda #$95
 clc
 adc #$06
 sta $0201,x
 sta $0205,x
 lda $03
 lsr
 and #$0e
 clc
 adc #$c8
 sta $0202,x
 inc
 sta $0206,x
 lda #$20
 sta $0203,x
 sta $0207,x
 bra .glints
.noReflection:
 lda #$f0
 sta $0201,x
 sta $0205,x
.glints:
 ldx #$0048
 lda $53
 beq .gateSpray
 dec $53
 lda $54
 sta $56
 lda $55
 sta $57
 lda #$17
 sec
 sbc $53
 bra .particles
.gateSpray:
 ; Keep water glints at the pontoons, never over the deck.
 lda $08
 sta $56
 lda $0a
 sta $57
 lda $06
 cmp #$14
 bcs .particles
 lda #$3f
.particles:
 rep #$20
 and #$003f
 asl
 tay
 lda glintOffset,y
 tay
 sep #$20
.next:
 iny
 iny
 lda glintPoints,y
 sta $17
 dey
 dey
 lda $17
 beq .clear
 sta $0202,x
 lda glintPoints,y
 bmi .left
 clc
 adc $56
 bcs .skip
 bra .show
.left:
 clc
 adc $56
 bcc .skip
.show:
 sta $0200,x
 iny
 lda glintPoints,y
 dey
 clc
 adc $57
 cmp #$40
 bcc .skip
 cmp #$df
 bcs .skip
 sta $0201,x
 lda #$30
 sta $0203,x
 inx
 inx
 inx
 inx
.skip:
 iny
 iny
 iny
 bra .next
.clear:
 lda #$f0
.hide:
 sta $0201,x
 inx
 inx
 inx
 inx
 cpx #$00d0
 bcc .hide
 rts

 ; Three independent world-space wake centers. Mark old slots inactive
 ; after 32 frames. Spawn every 13 frames only while swimming at the surface.
wake:
 ldx #$0002
.advance:
 lda $20,x
 cmp #$20
 bcs .next
 inc $20,x
.next:
 dex
 bpl .advance
 lda $29
 beq .ready
 dec $29
.ready:
 lda $06
 cmp #$36
 bcs .draw
 lda $43
 bne .draw
 lda $04
 bne .draw
 lda $00
 cmp $2f
 bne .move
 lda $01
 cmp $30
 beq .draw
.move:
 lda $29
 bne .draw
 ldx #$0002
.free:
 lda $20,x
 cmp #$20
 bcs .spawn
 dex
 bpl .free
 bra .draw
.spawn:
 lda #$0d
 sta $29
 stz $20,x
 lda $00
 sta $23,x
 lda $01
 sta $26,x
.draw:
 ldx #$0108
 ldy #$0002
.slot:
 sty $2a
 lda $0020,y
 cmp #$20
 bcs .nextslot
 sta $2c
 lda $0023,y
 sta $2d
 lda $0026,y
 sta $2e
 rep #$20
 lda $2c
 and #$001f
 asl
 tay
 lda wakeIndex,y
 tay
 sep #$20
.tile:
 lda wakeData,y
 beq .nextslot
 sec
 sbc #$40
 bmi .left
 clc
 adc $2d
 bcs .skip
 bra .show
.left:
 clc
 adc $2d
 bcc .skip
.show:
 sta $0200,x
 iny
 lda wakeData,y
 clc
 adc $2e
 sta $0201,x
 iny
 lda wakeData,y
 sta $0202,x
 iny
 lda wakeData,y
 sta $0203,x
 inx
 inx
 inx
 inx
 iny
 bra .tile
.skip:
 iny
 iny
 iny
 iny
 bra .tile
.nextslot:
 ldy $2a
 dey
 bpl .slot
 lda #$f0
.hide:
 cpx #$0200
 bcs .done
 sta $0201,x
 inx
 inx
 inx
 inx
 bra .hide
.done:
 rts

meter:
 ldx #$0007
.loop:
 lda hudX,x
 sta $18
 rep #$20
 txa
 asl
 asl
 tay
 sep #$20
 lda $18
 sta $02e8,y
 lda #$09
 sta $02e9,y
 lda #$30
 sta $02eb,y
 lda hudTile,x
 cpx #$0004
 bcc .digit
 txa
 sec
 sbc #$04
 cmp $46
 lda #$f5
 bcs .put
 inc
 bra .put
.digit:
 cpx #$0001
 bne .pos
 lda $45
 cmp #$03
 bcc .lap
 lda #$02
.lap:
 clc
 adc #$f0
 bra .put
.pos:
 cpx #$0002
 bne .put
 lda $41
 cmp #$09
 bcc .count
 lda #$09
.count:
 clc
 adc #$e6
.put:
 sta $02ea,y
 dex
 bpl .loop
 rts
hudX:
 db 10,18,228,236,111,119,127,135
hudTile:
 db 243,240,230,244,245,245,245,245

lanes:
 db 128,96,144,160,128,112,144,160,112,96,128,144
; Signed eighths of a pixel. Lean into a turn, coast sideways on release.
steer:
 lda $05
 and #$03
 beq .ease
 cmp #$01
 beq .right
 lda $49
 cmp #$f8
 beq .move
 dec $49
 bra .move
.right:
 lda $49
 cmp #$08
 beq .move
 inc $49
 bra .move
.ease:
 lda $49
 beq .done
 bmi .recover
 dec $49
 bra .move
.recover:
 inc $49
.move:
 lda $49
 beq .done
 bmi .left
 lda #$01
 sta $02
 lda $4a
 clc
 adc $49
 cmp #$08
 bcc .save
 sbc #$08
 pha
 lda $00
 cmp #$ef
 bcs +
 inc $00
+
 pla
 bra .save
.left:
 lda #$03
 sta $02
 lda $4a
 clc
 adc $49
 bcs .save
 adc #$08
 pha
 lda $00
 cmp #$11
 bcc +
 dec $00
+
 pla
.save:
 sta $4a
.done:
 rts

; $47 velocity, $48 fractional travel. 64 units per viewpoint.
; Down without gas brakes. Down with gas still braces for landing.
throttle:
 lda $4218
 ora $05
 and #$88
 bne .gas
 lda $05
 and #$04
 bne .brake
 lda $03
 and #$01
 bne .advance
 lda $47
 beq .advance
 dec $47
 bra .advance
.brake:
 lda $47
 sec
 sbc #$03
 bcs +
 lda #$00
+
 sta $47
 bra .advance
.gas:
 lda #$20
 sta $4b
 lda $46
 cmp #$04
 bcc +
 lda #$28
 sta $4b
+
 lda $47
 cmp $4b
 beq .advance
 bcs .slow
 inc $47
 bra .advance
.slow:
 dec $47
.advance:
 lda $47
 beq .idle
 lda $44
 beq .normal
 lda $47
 clc
 adc #$20
 cmp #$40
 bcc .add
 lda #$40
 bra .add
.normal:
 lda $47
.add:
 clc
 adc $48
 ; Keep the opening run-up. The next deck is 50% farther away.
 sta $4b
 lda $40
 ora $45
 beq .opening
 lda $4b
 cmp #$60
 bcc .save
 sbc #$60
 bra .save
.opening:
 lda $4b
 cmp #$40
 bcc .save
 sbc #$40
.save:
 sta $48
 rts
.idle:
 clc
 rts
carve:
 ldx $50
 lda forces,x
 sta $59
 lda $45
 cmp #$01
 bne .noFlip
 lda $59
 eor #$ff
 inc
 sta $59
.noFlip:
 lda $59
 asl
 sta $58
 lda $00
 sec
 sbc $58
 cmp #$10
 bcs .low
 lda #$10
.low:
 cmp #$f0
 bcc .in
 lda #$ef
.in:
 sta $00
 inx
 cpx #$02d0
 bcc .save
 ldx #$0000
.save:
 stx $50
 lda leads,x
 sta $59
 lda $45
 cmp #$01
 bne .dir
 lda $59
 eor #$ff
 inc
 sta $59
.dir:
 lda $59
 sta $52
 rts
skyline:
 ldx $50
 lda bearings,x
 sta $59
 lda $45
 cmp #$01
 bne .forward
 lda $59
 eor #$ff
 inc
 sta $59
.forward:
 lda $59
 and #$7f
 pha
 lsr
 lsr
 lsr
 lsr
 lsr
 clc
 adc #$10
 sta $4304
 pla
 and #$1f
 asl
 asl
 ora #$80
 sta $4303
 stz $4302
 ldx #$5000
 stx $2116
 ldx #$0300
 stx $4305
 lda #$01
 sta $420b
 rts
UploadTune:
        ldy #$0000
.ready:
        dey
        beq .done
        lda $2140
        cmp #$AA
        bne .ready
        lda $2141
        cmp #$BB
        bne .ready
        ldx #$0200
        stx $2142
        lda #$01
        sta $2141
        lda #$CC
        sta $2140
        ldy #$0000
.kick:
        dey
        beq .done
        cmp $2140
        bne .kick
        ldx #$0000
.send:
        lda TUNE,x
        sta $2141
        txa
        sta $2140
        ldy #$0000
.echo:
        dey
        beq .done
        cmp $2140
        bne .echo
        inx
        cpx.w #(TUNE_END-TUNE)
        bne .send
        txa
        inc
        inc
        ldx #$0218
        stx $2142
        stz $2141
        sta $2140
.done:
        rts

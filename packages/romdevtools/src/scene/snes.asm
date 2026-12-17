org $00ffc0
 db "TIDEGLASS SUPER FX   "
 db $20,$15,@ROMSIZE@,$05,$01,$33,$00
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
 stz $2107
 stz $210b
 stz $210d
 stz $210d
 stz $210e
 stz $210e
 stz $212d
 stz $2130
 stz $2131
 stz $2133
 lda #$11
 sta $212c
 lda #$02
 sta $2101
 stz $2121
 ldx #$0000
paletteLoop:
 lda colors,x
 sta $2122
 inx
 cpx #$0020
 bne paletteLoop
 lda #$80
 sta $2121
 ldx #$0020
spritePalette:
 lda colors,x
 sta $2122
 inx
 cpx #$0028
 bne spritePalette
 lda #$90
 sta $2121
spriteGold:
 lda colors,x
 sta $2122
 inx
 cpx #$0030
 bne spriteGold
 ldx #$0000
 stx $2116
 ; A common 32x28 map. The active half changes with BG12NBA.
 rep #$20
 lda #$0080
mapLoop:
 sta $2118
 inc
 cmp #$0400
 bne mapLoop
 sep #$20
 ldx #$4000
 stx $2116
 lda #$01
 sta $4300
 lda #$18
 sta $4301
 ldx #actors
 stx $4302
 stz $4304
 ldx #$0c80
 stx $4305
 lda #$01
 sta $420b
 ldx #$03ff
walkLoop:
 lda terrain,x
 sta $1800,x
 dex
 bpl walkLoop
 jsr UploadTune
 sep #$10
 stz $2102
 stz $2103
 ldx #$00
 lda #$f0
clearOam:
 sta $2104
 sta $2104
 inx
 bne clearOam
 ldx #$20
clearHigh:
 stz $2104
 dex
 bne clearHigh
 ldx #$00
copyRunner:
 lda runner,x
 sta $0500,x
 inx
 cpx.b #(endRunner-runner)
 bne copyRunner
 stz $3034
 stz $3037
 stz $3038
 stz $3039
 lda #$80
 sta $3037
 stz $26
 jmp restart

refresh:
 lda $12
 inc
 sta $4304
 sta $4314
 lda #$80
 sta $4303
 stz $4302
 lda $26
 eor #$04
 sta $26
 asl
 asl
 asl
 asl
 ora #$08
 sta $2117
 stz $2116
 lda #$05
 sta $27
 ; Fill the hidden half in five vblanks. The old view remains on screen.
upload:
 jsr waitBlank
 lda $27
 dec
 beq finalChunk
 lda #$80
finalChunk:
 sta $4305
 lda #$16
 sta $4306
 lda #$01
 sta $420b
 dec $27
 bne upload
 ; DMA projection pages from the last 4 KiB to WRAM.
 stz $4310
 lda #$80
 sta $4311
 stz $4312
 lda #$f0
 sta $4313
 stz $4315
 lda #$10
 sta $4316
 stz $2181
 lda #$08
 sta $2182
 stz $2183
 lda #$02
 sta $420b

frameLoop:
 jsr player
 ; Super FX converts the projected player size to a six-tile OBJ frame,
 ; and translates the centre/feet to a top-left origin.
 lda $1d
 sta $3000
 stz $3001
 lda $1b
 sta $3002
 stz $3003
 lda $1c
 sta $3004
 stz $3005
 jsr $0500
 lda $3008
 sta $28
 lda $3002
 sta $1b
 lda $3004
 sta $1c
 ldx #$00
spriteLoop:
 lda $1b
 sta $0200,x
 clc
 adc #$08
 sta $0204,x
 lda $1c
 sta $0201,x
 sta $0205,x
 clc
 adc #$08
 sta $1c
 lda $28
 sta $0202,x
 inc
 sta $0206,x
 inc
 sta $28
 lda #$30
 sta $0203,x
 sta $0207,x
 txa
 clc
 adc #$08
 tax
 cpx #$18
 bne spriteLoop
 lda $1e
 cmp #$06
 bcc gems
 lda #$f0
 sta $0211
 sta $0215
 lda $1e
 cmp #$0e
 bcc gems
 lda #$f0
 sta $0209
 sta $020d
gems:
 lda #$03
 sta $1f
nextLight:
 ldy $1f
 lda bits,y
 and $13
 beq onGround
 tya
 asl
 asl
 asl
 clc
 adc #$08
 sta $1b
 lda #$13
 sta $1c
 bra render
onGround:
 lda spotHi,y
 pha
 lda spotLo,y
 tay
 pla
 jsr lookup
 lda $1e
 cmp #$04
 bcc render
 lda #$f8
 sta $1c
render:
 lda $1b
 sec
 sbc #$04
 sta $0200,x
 lda $1c
 sec
 sbc #$08
 sta $0201,x
 lda #$60
 sta $0202,x
 lda #$32
 sta $0203,x
 txa
 clc
 adc #$04
 tax
 dec $1f
 bne nextLight
 jsr waitBlank
 lda $26
 sta $210b
 stz $2102
 stz $2103
 ldx #$00
sendOam:
 lda $0200,x
 sta $2104
 inx
 cpx #$24
 bne sendOam
 lda #$0f
 sta $2100
poll:
 lda $4212
 and #$01
 bne poll
 lda $4219
 and #$9f
 sta $14
 lda $4218
 and #$80
 lsr
 ora $14
 sta $14
 jmp controls
waitBlank:
 lda $4212
 bmi waitBlank
waitStart:
 lda $4212
 bpl waitStart
 rts
chime:
 lda $13
 sta $2140
 rts

; Execute from WRAM while the GSU owns ROM. The STOP delay slot is NOP.
runner:
 lda #$18
 sta $303a
 lda.b #gsu
 sta $301e
 lda.b #gsu>>8
 sta $301f
waitGSU:
 lda $3030
 and #$20
 bne waitGSU
 stz $303a
 rts
endRunner:
gsu:
 db $50,$20,$13,$50,$53,$20,$14 ; R4 = 2*R0 + 4*R0
 db $b1,$3e,$68,$20,$11         ; R1 -= 8
 db $b2,$3e,$6c,$3e,$6c,$20,$12 ; R2 -= 24
 db $00,$01
actors:
 incbin "actors.bin"
colors:
 incbin "colors.bin"
terrain:
 incbin "walk.bin"
; Send a small SPC program after display init. All polls have timeouts,
; so a missing sound CPU cannot take the animation down with it.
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
        ldx #$0204
        stx $2142
        stz $2141
        sta $2140
.done:
        rts

; SPC700 ARAM $0200: one sample directory entry, then its player.
; One looping BRR block is a soft 16-sample triangle. Each 16-bit
; pitch is clocked from timer 0, which ticks 62.5 times per second.
TUNE:
arch spc700
base $0200
        dw Wave, Wave
        mov $f2, #$6c
        mov $f3, #$20
        mov $f2, #$5d
        mov $f3, #$02
        mov $f2, #$0c
        mov $f3, #$7f
        mov $f2, #$1c
        mov $f3, #$7f
        mov $f2, #$00
        mov $f3, #$50
        mov $f2, #$01
        mov $f3, #$50
        mov $f2, #$04
        mov $f3, #$00
        mov $f2, #$05
        mov $f3, #$00
        mov $f2, #$07
        mov $f3, #$55
        mov $fa, #$80
        mov $f1,#$01
        mov x,$f4
listen:
        mov a,$f4
        mov $00,x
        cmp a,$00
        beq listen
        mov x,a
        mov $f2,#$02
        mov $f3,#$70
        mov $f2,#$03
        mov $f3,#$05
        mov $f2,#$5c
        mov $f3,#$00
        mov $f2,#$4c
        mov $f3,#$01
        mov y,#$0a
ring:
        mov a,$fd
        beq ring
        dec y
        bne ring
        mov $f2,#$5c
        mov $f3,#$01
        bra listen
Wave:
        db $B3,$02,$46,$76,$42,$0E,$CA,$9A,$CE
base off
arch 65816
TUNE_END:

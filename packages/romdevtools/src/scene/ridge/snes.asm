lorom
org $00ffc0
 db "RIDGE SUPER FX       "
 db $20,$15,$0b,$05,$01,$33,$00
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
 stz $210b
 stz $212d
 stz $2130
 stz $2131
 stz $2133
 lda #$11
 sta $212c
 lda #$03
 sta $2101
 stz $2121
 ldx #$0000
pal:
 lda colors,x
 sta $2122
 inx
 cpx #$0060
 bne pal
 lda #$80
 sta $2121
objPal:
 lda colors,x
 sta $2122
 inx
 cpx #$0078
 bne objPal
 ldx #$1801
 stx $4300
 ldx #$0000
 stx $2116
 ldx #$8000
 stx $4302
 stx $4305
 lda #$3d
 sta $4304
 lda #$01
 sta $420b
 ldx #$6100
 stx $2116
 ldx #icons
 stx $4302
 stz $4304
 ldx #$0400
 stx $4305
 sta $420b
 jsr UploadTune
 ldx #$0000
copyRunner:
 lda runner,x
 sta $0500,x
 inx
 cpx.w #(endRunner-runner)
 bne copyRunner
 stz $3034
 stz $3038
 stz $3039
 lda #$80
 sta $3037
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
 rep #$30
restart:
 ldx #$007e
.clean:
 stz $00,x
 dex
 dex
 bpl .clean
 lda #$01f2
 sta $00
 sta $02
 lda #$0004
 sta $08
 lda #$0043
 sta $14
 jmp rotate
loop:
 rep #$30
 lda $4218
 tax
 eor $0e
 and $4218
 sta $10
 stx $0e
 bit #$1000
 bne restart
 inc $16
 jsr audio
 lda $06
 bne advance
 lda $0e
 bit #$8030
 beq input
 bit #$0220
 bne back
 inc $04
 lda $04
 cmp #$003c
 bcc rotate
 stz $04
 bra rotate
back:
 dec $04
 bpl rotate
 lda #$003b
 sta $04
 bra rotate
advance:
 inc $06
 lda $06
 cmp #$0010
 bcc animate
 stz $06
 lda $00
 sta $02
 bra animate
rotate:
 lda $14
 eor #$0010
 sta $14
 and #$00f0
 xba
 sta $2116
 lda #$8000
 sta $4302
 lda #$a000
 sta $20
 sep #$20
 lda $04
 inc
 sta $4304
 sta $22
 jsr blank
 jsr halfMap
 jsr blank
 jsr halfMap
 inc $62
 rep #$20
 bra display
halfMap:
 ldx #$1000
 stx $4305
 lda #$01
 sta $420b
 rts
input:
 jsr move
animate:
 lda $0a
 beq .ground
 dec $0a
 bra display
.ground:
 lda $10
 bit #$0080
 beq display
 lda #$001f
 sta $0a
display:
 jsr locate
 jsr draw
 sep #$20
 jsr blank
 ; Overwrite the high 128 terrain tiles only on the map flip.
 lda $62
 beq .reuse
 stz $62
 ldx #$3800
 stx $2116
 ldx #$c000
 stx $4302
 jsr halfMap
.reuse:
 ; Upload fox patterns to OBJ tile zero.
 lda $44
 asl
 and #$06
 ora #$d0
 sta $4303
 stz $4302
 lda $44
 lsr
 lsr
 inc
 sta $4304
 ldx #$6000
 stx $2116
 ldx #$01e0
 stx $4305
 lda #$01
 sta $420b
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
 lda $14
 sta $2107
 lda $28
 sta $210d
 lda $29
 sta $210d
 lda $2a
 sta $210e
 lda $2b
 sta $210e
 lda #$0f
 sta $2100
.poll:
 lda $4212
 and #$01
 bne .poll
 jmp loop
blank:
 lda $4212
 bmi blank
.v:
 lda $4212
 bpl .v
 rts
move:
 lda $0e
 and #$0f00
 beq .done
 xba
 asl
 tax
 lda dirs,x
 sta $08
 ldx $04
 txa
 asl
 tax
 lda angles,x
 clc
 adc $08
 and #$0007
 asl
 tax
 lda motion,x
 clc
 adc $00
 tax
 lda walk,x
 and #$00ff
 cmp #$00ff
 beq .done
 ldy $00
 sec
 sbc walk,y
 and #$00ff
 cmp #$0080
 bcs .take
 cmp #$000f
 bcc .take
 lda $0a
 bne .take
 lda $10
 bit #$0080
 beq .done
.take:
 stx $00
 inc $06
 ldx #$000c
.test:
 lda gems,x
 cmp $00
 beq .gem
 dex
 dex
 bpl .test
.done:
 rts
.gem:
 lda bits,x
 bit $0c
 bne .done
 ora $0c
 sta $0c
 inc $1a
 lda #$000e
 sta $1c
 lda $0c
 cmp #$007f
 bne .done
 lda #$0040
 sta $1c
 rts
locate:
 lda $02
 asl
 asl
 asl
 tay
 lda [$20],y
 sta $3002
 iny
 iny
 lda [$20],y
 sta $3006
 lda $00
 asl
 asl
 asl
 tay
 lda [$20],y
 sta $3004
 iny
 iny
 lda [$20],y
 sta $3008
 lda $06
 sta $300a
 sep #$20
 jsr $0500
 rep #$20
 lda $300c
 sta $24
 sec
 sbc #$0080
 bpl .x
 lda #$0000
.x:
 cmp #$0100
 bcc .sx
 lda #$0100
.sx:
 sta $28
 lda $300e
 sta $26
 sec
 sbc #$0088
 bpl .y
 lda #$0000
.y:
 cmp #$0120
 bcc .sy
 lda #$0120
.sy:
 sta $2a
 lda $24
 sec
 sbc $28
 sec
 sbc #$000c
 sta $30
 lda $26
 sec
 sbc $2a
 sta $32
 stz $12
 lda $00
 ldx $06
 beq .selected
 cpx #$0008
 bcs .selected
 lda $02
.selected:
 tax
 asl
 asl
 asl
 clc
 adc #$0004
 tay
 lda [$20],y
 sta $34
 iny
 iny
 lda [$20],y
 sta $36
 xba
 and #$000f
 asl
 tay
 lda frames,y
 sta $44
 lda $0a
 beq .land
 asl
 tax
 lda jump,x
 sta $38
 lda $44
 clc
 adc #$000a
 sta $44
 bra .pose
.land:
 stz $38
 lda walk,x
 and #$00ff
 bne .run
 inc $12
.run:
 lda $06
 and #$0008
 beq .pose
 lda $44
 clc
 adc #$0005
 sta $44
.pose:
 lda $08
 asl
 tax
 lda face,x
 clc
 adc $44
 sta $44
 rts
; Work from WRAM while the GSU owns cartridge ROM.
runner:
 lda #$18
 sta $303a
 lda.b #gsu
 sta $301e
 lda.b #gsu>>8
 sta $301f
.wait:
 lda $3030
 and #$20
 bne .wait
 stz $303a
 rts
endRunner:
gsu:
 ; R6 = R1 + ((R2 - R1) * R5 >> 4), R7 likewise for y.
 db $b2,$61,$85,$96,$96,$96,$96,$51,$20,$16
 db $b4,$63,$85,$96,$96,$96,$96,$53,$20,$17
 db $00,$01

draw:
 ldx #$0060
 lda #$f000
.clear:
 sta $0200,x
 dex
 dex
 dex
 dex
 bpl .clear
 lda $38
 lsr
 lsr
 and #$fffe
 tax
 lda maskBit,x
 sta $48
 lda $32
 sec
 sbc $38
 sec
 sbc #$0008
 sta $4a
 lda $12
 beq .dry
 lda $32
 sta $4a
.dry:
 ldx #$0000
 lda #$000c
 sta $4c
.row:
 stz $4e
.col:
 ldy $4e
 lda $0034,y
 and #$00ff
 bit $48
 bne .skip
 lda $12
 beq .show
 cpx #$000c
 bcc .skip
.show:
 lda $4e
 asl
 asl
 asl
 clc
 adc $30
 and #$00ff
 sta $0200,x
 lda $4a
 sep #$20
 sta $0201,x
 rep #$20
 lda $08
 cmp #$0005
 bcc .normal
 lda #$7002
 sec
 sbc $4e
 bra .write
.normal:
 lda #$3000
 clc
 adc $4e
.write:
 clc
 adc $4c
 sta $0202,x
.skip:
 inx
 inx
 inx
 inx
 inc $4e
 lda $4e
 cmp #$0003
 bne .col
 asl $48
 lda $4a
 sec
 sbc #$0008
 sta $4a
 lda $4c
 sec
 sbc #$0003
 sta $4c
 bpl .row
 lda $35
 bit #$0001
 bne .crystals
 lda $12
 beq .shadow
 lda $16
 lsr
 and #$000e
 tay
 lda waves,y
 ora #$3000
 sta $50
 lda $30
 sta $52
 lda $32
 sec
 sbc #$0004
 xba
 and #$ff00
 sta $54
.water:
 lda $52
 ora $54
 sta $0200,x
 lda $50
 sta $0202,x
 inc $50
 lda $52
 clc
 adc #$0008
 sta $52
 inx
 inx
 inx
 inx
 cpx #$0048
 bcc .water
 bra .crystals
.shadow:
 lda $32
 sec
 sbc #$0004
 xba
 and #$ff00
 ora $30
 clc
 adc #$0004
 sta $0200,x
 clc
 adc #$0008
 sta $0204,x
 lda #$3012
 sta $0202,x
 lda #$7012
 sta $0206,x
.crystals:
 ldx #$0048
 stz $56
 lda #$0808
 sta $58
.next:
 ldy $56
 lda bits,y
 bit $0c
 beq .world
 lda $58
 sta $0200,x
 clc
 adc #$000a
 sta $58
 bra .amber
.world:
 lda gems,y
 asl
 asl
 asl
 tay
 lda [$20],y
 sec
 sbc $28
 sec
 sbc #$0004
 cmp #$0100
 bcs .skipGem
 sta $0200,x
 iny
 iny
 lda [$20],y
 sec
 sbc $2a
 sec
 sbc #$000c
 cmp #$00e0
 bcs .hideGem
 xba
 ora $0200,x
 sta $0200,x
 iny
 iny
 iny
 lda [$20],y
 and #$0003
 beq .amber
.hideGem:
 lda #$f000
 sta $0200,x
 bra .skipGem
.amber:
 lda #$3011
 sta $0202,x
.skipGem:
 inx
 inx
 inx
 inx
 inc $56
 inc $56
 cpx #$0064
 bcc .next
 rts
audio:
 lda $1c
 beq .bg
 dec $1c
 and #$0007
 bne .done
 lda $1c
 lsr
 lsr
 and #$000e
 eor #$000e
 tax
 lda bells,x
 sta $2141
 lda #$0002
 bra .key
.bg:
 lda $16
 and #$001f
 bne .done
 lda $16
 lsr
 lsr
 lsr
 lsr
 and #$001e
 tax
 lda notes,x
 sta $2141
 lda #$0001
.key:
 sep #$20
 sta $2143
 inc $60
 lda $60
 sta $2140
 rep #$20
.done:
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
        mov $f2,#$07
        mov $f3,#$27
        mov $f2,#$10
        mov $f3,#$4a
        mov $f2,#$11
        mov $f3,#$59
        mov $f2,#$14
        mov $f3,#$00
        mov $f2,#$15
        mov $f3,#$00
        mov $f2,#$17
        mov $f3,#$48
        mov $f2,#$5c
        mov $f3,#$00
        mov $02,#$00
listen:
        mov a,$f4
        cmp a,$02
        beq listen
        mov $02,a
        mov $f2,#$02
        mov $f3,$f5
        mov $f2,#$03
        mov $f3,$f6
        mov $f2,#$12
        mov $f3,$f5
        mov $f2,#$13
        mov $f3,$f6
        mov $f2,#$4c
        mov $f3,$f7
        mov y,#$08
ring:
        mov a,$fd
        beq ring
        dec y
        bne ring
        mov $f2,#$07
        mov $f3,#$a8
        mov $f2,#$17
        mov $f3,#$ac
        mov a,$f4
        cmp a,$02
        beq waitNote
        bra refresh
waitNote:
        mov a,$f4
        cmp a,$02
        beq waitNote
refresh:
        mov $f2,#$07
        mov $f3,#$27
        mov $f2,#$17
        mov $f3,#$48
        bra listen
Wave:
 db $b3,$02,$46,$76,$42,$0e,$ca,$9a,$ce
base off
arch 65816
TUNE_END:

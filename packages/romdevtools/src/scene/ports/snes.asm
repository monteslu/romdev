lorom
org $00ffc0
 db "UTAH TEAPOT          "
 db $20,$00,$0c,$00,$01,$33,$00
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
 sta $212c
 lda #$40
 sta $2107
 stz $210b
 stz $210d
 stz $210d
 stz $210e
 stz $210e
 stz $212d
 stz $2130
 stz $2131
 stz $2133
 lda #$01
 sta $4300
 lda #$18
 sta $4301
 jsr UploadTune
 sep #$10
 stz $9b
 stz $94
 stz $95
 stz $96
 stz $97
restart:
 stz $90
 stz $91
 stz $92
 stz $93
 lda #$ff
 sta $99
 sta $9a
 jmp show
frame:
 lda $4219
 and #$9f
 sta $95
 lda $4218
 and #$80
 lsr
 ora $95
 sta $95
 eor $94
 and $95
 sta $96
 lda $95
 sta $94
 and #$10
 bne restart
 lda $96
 and #$cc
 beq .quiet
 inc $97
 lda $97
 sta $2140
.quiet:
 lda $96
 and #$40
 beq .next
 lda $92
 eor #$01
 sta $92
.next:
 lda $96
 and #$80
 beq .tilt
 lda $93
 clc
 adc #$20
 and #$7f
 sta $93
.tilt:
 lda $96
 and #$08
 beq .down
 inc $91
 lda $91
 cmp #$05
 bne .down
 stz $91
.down:
 lda $96
 and #$04
 beq .move
 dec $91
 bpl .move
 lda #$04
 sta $91
.move:
 lda $95
 lsr
 bcs .nextYaw
 lsr
 bcc .auto
 dec $90
 bpl show
 lda #119
 sta $90
 bra show
.auto:
 lda $92
 bne show
.nextYaw:
 inc $90
 lda $90
 cmp #120
 bne show
 stz $90
show:
 ldx $90
 ldy $91
 lda bank,x
 clc
 adc base,y
 sta $98
 lda lo,x
 sta $4302
 lda hi,x
 sta $4303
 lda $91
 cmp $99
 beq normal
 sta $99
 lda $9b
 eor #$40
 sta $9b
 lda $91
 clc
 adc #$e5
 sta $4304
 rep #$10
 ldx #$8000
 stx $4302
 stz $2116
 lda $9b
 sta $2117
 ldy #$0005
.prefill:
 jsr waitBlank
 ldx #$1500
 stx $4305
 lda #$01
 sta $420b
 dey
 bne .prefill
 sep #$10
 ldx $90
 lda lo,x
 sta $4302
 lda hi,x
 sta $4303
 bra normal
normal:
 jsr waitBlank
transfer:
 lda $98
 sta $4304
 rep #$10
 stz $2116
 lda $9b
 ora #$3c
 sta $2107
 sta $2117
 lda $9b
 lsr
 lsr
 lsr
 lsr
 sta $210b
 ldx #$0700
 stx $4305
 lda #$01
 sta $420b
 stz $2116
 lda $9b
 ora #$34
 sta $2117
 ldx #$0e00
 stx $4305
 lda #$01
 sta $420b
 sep #$10
 lda $93
 cmp $9a
 beq .done
 sta $9a
 tax
 stz $2121
 ldy #32
.load:
 lda ramps,x
 sta $2122
 inx
 dey
 bne .load
.done:
 lda #$0f
 sta $2100
waitActive:
 lda $4212
 bmi waitActive
 jmp frame
waitBlank:
 lda $4212
 bmi waitBlank
.wait:
 lda $4212
 bpl .wait
 rts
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

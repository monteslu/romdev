.segment "FIXED"
.incbin "actors.bin"
.incbin "walk.bin"
boot:
 sei
 cld
 ldx #$ff
 txs
 lda #7
 sta $01
 lda #$60
 sta $3c
 lda #4
 sta $283
 lda #0
 sta $282
 sta $19
 sta $1a
 sta $66
 sta $67
 sta $68
 lda #$88
 sta $20
 ldx #0
palette:
 lda colors,x
 sta $21,x
 lda colors+1,x
 sta $22,x
 lda colors+2,x
 sta $23,x
 txa
 clc
 adc #4
 tax
 cpx #28
 bne palette
 ; Five background spans and room for four direct sprite headers per zone.
 .repeat 26,z
 .repeat 5,j
 lda #((z .mod 6)*40+j*8)
 sta $1800+z*64+j*4
 lda #($80+(z/6)*8)
 sta $1802+z*64+j*4
 lda #(j*32)
 sta $1803+z*64+j*4
 .endrepeat
 .endrepeat
 lda #>dll
 sta $2c
 lda #<dll
 sta $30
 jmp restart
colors:
 .byte $84,$9c,$0e,0,$c2,$c6,$cc,0,$32,$46,$2c,0,$02,$08,$0e,0
 .byte $00,$44,$0e,0,$32,$2a,$0e,0,$02,$cc,$0e,0
empty: .byte 0,0
dll:
 .byte 15,>empty,<empty
 .repeat 26,z
 .byte 7,>($1800+z*64),<($1800+z*64)
 .endrepeat
 .repeat 4
 .byte 15,>empty,<empty
 .endrepeat

refresh:
 jsr blank
 lda $52
 sta $8000
 .repeat 26,z
 .repeat 5,j
 lda $b800+z*5+j
 sta $1801+z*64+j*4
 .endrepeat
 .endrepeat
 lda #6
 sta $67
 jmp redraw
frameLoop:
 jsr blank
redraw:
 ; Each zone ends just after its final live entry.
 ldx #25
 lda #20
clear:
 sta $1f00,x
 dex
 bpl clear
 jsr player
 lda $5e
 cmp #6
 bcs lights
 lda $5d
 asl
 asl
 sta $69
 lda #$9c
 sta $6a
 jsr stamp
lights:
 lda #3
 sta $5f
nextLight:
 ldx $5f
 lda bits,x
 and $53
 beq world
 txa
 asl
 asl
 asl
 clc
 adc #6
 sta $5b
 lda #16
 sta $5c
 lda #$dc
 jmp light
world:
 ldy spotLo,x
 lda spotHi,x
 jsr lookup
 lda $5e
 cmp #4
 bcs skip
 lda #$bc
light:
 sta $6a
 lda #64
 sta $69
 jsr stamp
skip:
 dec $5f
 bne nextLight
 .repeat 26,z
 ldx $1f00+z
 lda #0
 sta $1801+z*64,x
 .endrepeat
 lda #$40
 sta $3c
 lda $66
 beq quiet
 dec $66
quiet:
 lda $66
 sta $19
 lda $280
 eor #$ff
 lsr
 lsr
 lsr
 lsr
 tax
 lda pad,x
 sta $54
 lda $282
 and #1
 bne buttons
 lda #$10
 sta $54
buttons:
 lda $67
 beq check
 dec $67
 jmp controls
check:
 bit $08
 bpl other
 lda #$80
 sta $54
other:
 bit $09
 bpl done
 bit $08
 bpl rotateLeft
 lda #$10
 bne saveButtons
rotateLeft:
 lda #$40
saveButtons:
 sta $54
done:
 jmp controls
pad:
 .repeat 16,i
 .byte ((i&1)*8)+((i&2)*2)+((i&4)/2)+((i&8)/8)
 .endrepeat
blank:
 bit $28
 bmi blank
wait:
 bit $28
 bpl wait
 rts

; Page $48 holds the bottom row, $5f the top. Blank pages on both
; sides allow arbitrary vertical alignment without copying sprite data.
stamp:
 lda $5c
 beq return
 sec
 sbc #1
 pha
 and #7
 clc
 adc #$41
 sta $6b
 pla
 lsr
 lsr
 lsr
 tax
 lda #4
 sta $6c
row:
 lda lo,x
 sta $6d
 lda hi,x
 sta $6e
 ldy $1f00,x
 lda $69
 sta ($6d),y
 iny
 lda $6a
 sta ($6d),y
 iny
 lda $6b
 sta ($6d),y
 iny
 lda $5b
 sec
 sbc #8
 sta ($6d),y
 iny
 tya
 sta $1f00,x
 lda $69
 cmp #64
 bne more
 lda $6c
 cmp #3
 beq return
more:
 lda $6b
 clc
 adc #8
 sta $6b
 dex
 bmi return
 dec $6c
 bne row
return:
 rts
lo:
 .repeat 26,z
 .byte <($1800+z*64)
 .endrepeat
hi:
 .repeat 26,z
 .byte >($1800+z*64)
 .endrepeat
chime:
 lda #4
 sta $15
 lda #10
 sta $66
 lda $53
 eor #15
 sta $17
 rts
irq:
 rti

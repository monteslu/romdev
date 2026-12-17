; 6502/65816 movement. $10..11 cell, $12 camera, $13 lights, $14 pad
; $16 step timer, $17..18 page pointer, $19..1a scratch
; $1b..1e projected X, feet, scale, clip. $1f object. $20..21 previous cell.
restart:
 lda #$00
 sta $12
 sta $13
 sta $16
 sta $17
 lda spotLo
 sta $10
 lda spotHi
 sta $11
 jmp refresh
controls:
 lda $14
 and #$10
 bne restart
 lda $14
 and #$c0
 beq walking
 lda #$00
 sta $16
 bit $14
 bmi clockwise
 dec $12
 jmp wrapCamera
clockwise:
 inc $12
wrapCamera:
 lda $12
 and #@MASK@
 sta $12
 jmp refresh
walking:
 lda $16
 beq checkMove
 dec $16
 jmp frameLoop
checkMove:
 lda $14
 and #$0f
 bne moving
 jmp frameLoop
moving:
 lda $12
 asl
 asl
 tax
 lda $14
directionLoop:
 lsr
 bcs directionReady
 inx
 jmp directionLoop
directionReady:
 lda directions,x
 sta $1a
 ldy $10
 lda $11
 ora #@WALK@
 sta $18
 lda ($17),y
 sta $19
 lda $1a
 asl
 lda #$00
 bcc positive
 lda #$ff
positive:
 tax
 clc
 lda $10
 adc $1a
 tay
 txa
 adc $11
 cmp #$04
 bcs blocked
 ora #@WALK@
 sta $18
 lda ($17),y
 sec
 sbc $19
 clc
 adc #$0c
 cmp #$19
 bcs blocked
 lda $10
 sta $20
 lda $11
 sta $21
 sty $10
 lda $18
 and #$03
 sta $11
 lda #$05
 sta $16
 ldx #$03
collect:
 tya
 cmp spotLo,x
 bne skipLight
 lda $11
 cmp spotHi,x
 bne skipLight
 lda bits,x
 and $13
 bne skipLight
 lda bits,x
 ora $13
 sta $13
 jsr chime
skipLight:
 dex
 bne collect
blocked:
 jmp frameLoop

lookup:
 ora #@PROJECT@
 sta $18
 lda ($17),y
 sta $1b
 jsr nextPage
 sta $1c
 jsr nextPage
 sta $1d
 jsr nextPage
 sta $1e
 rts
nextPage:
 clc
 lda $18
 adc #$04
 sta $18
 lda ($17),y
 rts

; Interpolate screen coordinates over the six frames of a legal step.
player:
 ldy $10
 lda $11
 jsr lookup
 lda $16
 beq arrived
 ldy $20
 lda $21
 ora #@PROJECT@
 sta $18
 lda ($17),y
 ldx #$00
 jsr blend
 jsr nextPage
 inx
 jsr blend
arrived:
 rts
blend:
 sec
 sbc $1b,x
 sta $22
 bpl magnitude
 eor #$ff
 clc
 adc #$01
magnitude:
 sta $23
 sty $24
 ldy $16
 lda #$03
accumulate:
 clc
 adc $23
 dey
 bne accumulate
divide:
 cmp #$06
 bcc finishBlend
 sbc #$06
 iny
 bne divide
finishBlend:
 tya
 bit $22
 bpl addOffset
 eor #$ff
 clc
 adc #$01
addOffset:
 clc
 adc $1b,x
 sta $1b,x
 ldy $24
 rts

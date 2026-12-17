; Tideglass. A/B orbit, D-pad moves relative to camera, Start resets.
ptr = 0
pos = 2
view = 4
pad = 5
old = 6
delay = 7
found = 8
slot = 9
px = 10
py = 11
scale = 12
cut = 13
object = 14
floor = 15
delta = 16
turn = 17
palette:
.byte $21,$01,$11,$30, $21,$0b,$1a,$2a, $21,$06,$16,$28, $21,$02,$10,$30
.byte $21,$0f,$16,$30, $21,$06,$28,$30, $21,$0f,$2a,$30, $21,$0f,$28,$30
bits: .byte 0,1,2,4

reset:
 sei
 cld
 ldx #$ff
 txs
 inx
 stx $2000
 stx $2001
 stx $4010
 lda #$40
 sta $4017
 jsr wait
 jsr wait
 lda #3
 sta $5100
 sta $5101
 lda #$ff
 sta $5117
 stx $5105
 stx $5130
: txa
 sta $5120,x
 inx
 cpx #8
 bne :-
 lda #$3f
 sta $2006
 lda #0
 sta $2006
 tax
: lda palette,x
 sta $2007
 inx
 cpx #32
 bne :-
 lda #1
 sta $4015
restart:
 lda #0
 sta view
 sta pad
 sta found
 sta delay
 sta turn
 sta ptr
 lda spotLo
 sta pos
 lda spotHi
 sta pos+1
refresh:
 lda #0
 sta delay
 jsr wait
 lda #0
 sta $2001
 lda view
 ora #$80
 sta $5114
 lda #2
 sta $5104
 lda #$20
 sta $2006
 lda #0
 sta $2006
 ldx #0
: .repeat 4, page
 lda $8400+page*256,x
 sta $5c00+page*256,x
 .endrepeat
 inx
 bne :-
 .repeat 4, page
: lda $8000+page*256,x
 sta $2007
 inx
 bne :-
 .endrepeat
 lda #1
 sta $5104
loop:
 jsr draw
 jsr wait
 lda #0
 sta $2003
 sta $2005
 sta $2005
 lda #2
 sta $4014
 lda #$1e
 sta $2001
 lda pad
 sta old
 lda #1
 sta $4016
 lsr
 sta $4016
 ldx #8
: lda $4016
 lsr
 rol pad
 dex
 bne :-
 lda old
 eor #$ff
 and pad
 and #$10
 beq :+
 jmp restart
: lda pad
 and #$c0
 bne :+
 sta turn
 jmp walk
: ldx turn
 beq :+
 dec turn
 jmp loop
: ldx #7
 stx turn
 asl
 bcc :+
 inc view
 jmp rotate
: dec view
rotate:
 lda view
 and #MASK
 sta view
 jmp refresh

walk:
 lda delay
 beq :+
 dec delay
 jmp loop
: lda pad
 and #15
 bne :+
 jmp loop
: ldx view
 lsr
 bcc :+
 lda right,x
 jmp move
: lsr
 bcc :+
 lda left,x
 jmp move
: lsr
 bcc :+
 lda down,x
 jmp move
: lda up,x
move:
 sta delta
 ldy pos
 lda pos+1
 ora #$98
 sta ptr+1
 lda (ptr),y
 sta floor
 lda delta
 asl
 lda #0
 bcc :+
 lda #$ff
: tax
 clc
 lda pos
 adc delta
 tay
 txa
 adc pos+1
 cmp #4
 bcs blocked
 ora #$98
 sta ptr+1
 lda (ptr),y
 sec
 sbc floor
 clc
 adc #12
 cmp #25
 bcs blocked
 lda pos
 sta $20
 lda pos+1
 sta $21
 sty pos
 lda ptr+1
 and #3
 sta pos+1
 lda #5
 sta delay
 ldx #3
: lda found
 and bits,x
 bne skip
 tya
 cmp spotLo,x
 bne skip
 lda pos+1
 cmp spotHi,x
 bne skip
 lda found
 ora bits,x
 sta found
 lda #$88
 sta $4000
 lda #0
 sta $4001
 lda #$90
 ldy found
 cpy #7
 bne tone
 lda #$48
tone:
 sta $4002
 lda #$08
 sta $4003
skip:
 dex
 bne :-
blocked:
 jmp loop

; Table pages $88/$8c/$90/$94 contain center, feet, scale and hidden rows.
lookup:
 ora #$88
 sta ptr+1
 lda (ptr),y
 sta px
 jsr next
 sta py
 jsr next
 sta scale
 jsr next
 sta cut
 rts
next:
 clc
 lda ptr+1
 adc #4
 sta ptr+1
 lda (ptr),y
 rts

draw:
 lda #$ff
 ldx #0
: sta $200,x
 inx
 bne :-
 ldy pos
 lda pos+1
 jsr lookup
 lda delay
 beq arrived
 ldy $20
 lda $21
 ora #$88
 sta ptr+1
 lda (ptr),y
 ldx #0
 jsr blend
 jsr next
 inx
 jsr blend
arrived:
 lda scale
 asl
 adc scale
 asl
 clc
 adc #4
 sta slot
 lda py
 sec
 sbc #8
 sta py
 ldx #0
row:
 lda scale
 clc
 adc #9
 cmp cut
 beq advance
 lda cut
 cmp #8
 bcc visible
 sbc #8
 sta cut
 jmp advance
visible:
 lda py
 sta $200,x
 sta $204,x
 lda slot
 sta $201,x
 clc
 adc #1
 sta $205,x
 lda #0
 sta $202,x
 sta $206,x
 lda px
 sta $207,x
 sec
 sbc #8
 sta $203,x
advance:
 dec slot
 dec slot
 lda py
 sec
 sbc #8
 sta py
 txa
 clc
 adc #8
 tax
 cpx #24
 bne row
 lda #3
 sta object
gem:
 ldy object
 lda found
 and bits,y
 beq field
 tya
 asl
 asl
 asl
 adc #10
 sta px
 lda #25
 sta py
 lda #2
 jmp place
field:
 lda spotHi,y
 pha
 lda spotLo,y
 tay
 pla
 jsr lookup
 lda cut
 cmp #5
 bcs hidden
 lda #1
place:
 sta $202,x
 lda px
 sec
 sbc #4
 sta $203,x
 lda py
 sec
 sbc #8
 sta $200,x
 lda #96
 sta $201,x
 txa
 clc
 adc #4
 tax
hidden:
 dec object
 bne gem
 rts

blend:
 sec
 sbc px,x
 sta $22
 bpl magnitude
 eor #$ff
 clc
 adc #$01
magnitude:
 sta $23
 sty $24
 ldy delay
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
 adc px,x
 sta px,x
 ldy $24
 rts

wait:
 bit $2002
 bpl wait
 rts
irq:
 rti
.segment "VECTORS"
.word irq,reset,irq

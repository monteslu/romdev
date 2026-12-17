.segment "FIXED"
.incbin "common.bin"
angle=$80
pitch=$81
stopped=$82
glaze=$83
prev=$84
held=$85
pressed=$86
tone=$87
current=$88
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
 sta prev
 sta tone
restart:
 lda #0
 sta angle
 sta pitch
 sta stopped
 sta glaze
 jmp show
frame:
 lda $280
 eor #$ff
 and #$f0
 bit $08
 bpl :+
 ora #1
: bit $09
 bpl :+
 ora #2
: sta held
 eor prev
 and held
 sta pressed
 lda held
 sta prev
 and #3
 cmp #3
 beq restart
 lda $282
 and #1
 beq restart
 lda pressed
 and #$33
 beq :+
 lda #7
 sta tone
: lda pressed
 and #1
 beq :+
 lda stopped
 eor #1
 sta stopped
: lda pressed
 and #2
 beq :+
 lda glaze
 clc
 adc #32
 and #127
 sta glaze
: lda pressed
 and #16
 beq :+
 inc pitch
 lda pitch
 cmp #3
 bne :+
 lda #0
 sta pitch
: lda pressed
 and #32
 beq :+
 dec pitch
 bpl :+
 lda #2
 sta pitch
: bit held
 bmi forward
 bvc auto
 dec angle
 bpl show
 lda #119
 sta angle
 jmp show
auto:
 lda stopped
 bne show
forward:
 inc angle
 lda angle
 cmp #120
 bne show
 lda #0
 sta angle
show:
 bit $28
 bmi show
wait:
 bit $28
 bpl wait
 ldx angle
 lda bank,x
 ldy pitch
 clc
 adc base,y
 sta current
 sta $8000
 .repeat 4, i
 lda angle+i
 sta $90+i
 .endrepeat
 lda current
 sta $98
 lda dllHi,x
 sta $2c
 lda dllLo,x
 sta $30
 ldx glaze
 ldy #0
palette:
 lda ramps,x
 sta $21,y
 lda ramps+1,x
 sta $22,y
 lda ramps+2,x
 sta $23,y
 tya
 clc
 adc #4
 tay
 txa
 clc
 adc #4
 tax
 cpy #32
 bne palette
 lda tone
 sta $19
 beq :+
 dec tone
 lda #4
 sta $15
 ldx pitch
 lda notes,x
 sta $17
: lda #$40
 sta $3c
 jmp frame
notes: .byte 14,10,19
base: .byte 0,10,20
bank:
 .repeat 120,i
 .byte i/12
 .endrepeat
dllHi:
 .repeat 120,i
 .byte >($bb80+(i .mod 12)*96)
 .endrepeat
dllLo:
 .repeat 120,i
 .byte <($bb80+(i .mod 12)*96)
 .endrepeat
ramps:
 .incbin "ramps.bin"
irq:
 rti
.segment "VECTORS"
.byte $ff,$47
.word irq,boot,irq

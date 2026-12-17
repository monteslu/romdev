; MMC5 display. Each map is four pages of extended attributes, eight maps per bank.
.segment "FIXED"
angle=$00
tilt=$01
glaze=$02
frozen=$03
pad=$04
edge=$05
prev=$06
ptr=$07
tick=$09
reverse=$0a
muted=$0b
timer=$0c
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
 jsr blank
 jsr blank
 lda #3
 sta $5100
 sta $5101
 lda #$ff
 sta $5117
 stx $5105
 stx $5130
 stx $5120
 lda #$20
 sta $2006
 stx $2006
 .repeat 4,k
: lda screen+k*256,x
 sta $2007
 inx
 bne :-
 .endrepeat
 lda #3
 sta $4015
 ldx #15
 lda #0
: sta $00,x
 dex
 bpl :-
 lda #2
 sta tilt
main:
 lda angle
 and #7
 asl
 asl
 ora #$80
 sta ptr+1
 lda angle
 lsr
 lsr
 lsr
 ldx tilt
 clc
 adc group,x
 ora #$80
 sta $5114
 jsr blank
 lda #2
 sta $5104
 lda #$3f
 sta $2006
 lda #0
 sta $2006
 lda glaze
 asl
 asl
 asl
 asl
 tax
 .repeat 16,i
 lda ramps+i,x
 sta $2007
 .endrepeat
 lda #0
 sta $2006
 sta $2006
 sta $2005
 sta $2005
 lda #$0a
 sta $2001
 ; ExRAM is writable in mode 2 during blanking. Start at the top and
 ; stay ahead of the beam in extended attribute mode during active video.
 ldx #0
 ldy #0
first:
 .repeat 16,j
 lda (ptr),y
 sta $5c00+j,x
 iny
 .endrepeat
 tya
 tax
 cpx #160
 beq :+
 jmp first
: lda #1
 sta $5104
 ldx #42
: dex
 bne :-
 .repeat 4,k
 .if k=0
 ldx #160
 .else
 inc ptr+1
 ldx #0
 ldy #0
 .endif
: .repeat 16,j
 lda (ptr),y
 sta $5c00+256*k+j,x
 iny
 .endrepeat
 tya
 tax
 .if k=3
 cpx #192
 .endif
 beq :+
 jmp :-
:
 .endrepeat
 jsr music
 lda pad
 sta prev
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
 lda prev
 eor #255
 and pad
 sta edge
 and #$10
 beq :+
 lda frozen
 eor #1
 sta frozen
: lda edge
 and #$20
 beq :+
 lda muted
 eor #1
 sta muted
 lda #$30
 sta $4000
 sta $4004
: lda edge
 and #$40
 beq :+
 inc glaze
 lda glaze
 and #3
 sta glaze
: bit edge
 bpl :+
 lda reverse
 eor #1
 sta reverse
: lda edge
 and #8
 beq :+
 lda tilt
 cmp #4
 bcs :+
 inc tilt
: lda edge
 and #4
 beq :+
 lda tilt
 beq :+
 dec tilt
: lda pad
 and #1
 bne forward
 lda pad
 and #2
 bne backward
 lda frozen
 bne done
 lda reverse
 bne backward
forward:
 inc angle
 lda angle
 cmp #VIEWS
 bcc done
 lda #0
 sta angle
 jmp done
backward:
 lda angle
 bne :+
 lda #VIEWS
 sta angle
: dec angle
done:
 jmp main
blank:
 bit $2002
 bpl blank
 rts
music:
 lda muted
 bne rest
 inc timer
 lda timer
 cmp #15
 bne rest
 lda #0
 sta timer
 lda tick
 and #31
 tax
 lda #$84
 sta $4000
 lda melody,x
 sta $4002
 lda #8
 sta $4003
 txa
 and #3
 bne :+
 txa
 lsr
 lsr
 tay
 lda #$47
 sta $4004
 lda bass,y
 sta $4006
 lda #9
 sta $4007
: inc tick
rest:
 rts
group: .byte 0,VIEWS/8,VIEWS/4,VIEWS*3/8,VIEWS/2
ramps:
 .byte $0f,$0c,$1c,$2c, $0f,$1c,$2c,$3c, $0f,$2c,$3c,$30, $0f,$2c,$3c,$30
 .byte $0f,$06,$16,$27, $0f,$16,$27,$28, $0f,$27,$28,$37, $0f,$28,$37,$30
 .byte $0f,$03,$13,$23, $0f,$13,$23,$24, $0f,$23,$24,$34, $0f,$24,$34,$30
 .byte $0f,$00,$10,$20, $0f,$00,$10,$20, $0f,$10,$20,$30, $0f,$10,$20,$30
melody:
 .byte 169,134,112,84, 95,112,134,142, 126,106,84,63, 71,84,106,126
 .byte 142,112,95,71, 84,95,112,134, 169,134,112,95, 106,126,142,190
bass: .byte 171,171,81,81,124,124,171,253
screen: .incbin "screen.bin"
irq:
 rti
.segment "VECTORS"
.word irq,reset,irq

.setcpu "huc6280"
yaw=$00
level=$01
glaze=$02
pressed=$03
new=$04
paused=$05
reverse=$06
ticks=$07
bank=$08
age=$09
note=$0a
.macro vdc reg,value
 st0 #reg
 st1 #<value
 st2 #>value
.endmacro
.segment "CODE"
reset:
 sei
 csh
 cld
 lda #$ff
 tam #1
 lda #$f8
 tam #2
 ldx #$ff
 txs
 lda #7
 sta $1402
 stz $c00
 stz $400
 stz $402
 lda #1
 sta $403
 stz $404
 stz $405
 ldx #$10
: stz $00,x
 dex
 bpl :-
 vdc 5,8
 vdc 9,0
 vdc 10,$0202
 vdc 11,$041f
 vdc 12,$0f02
 vdc 13,223
 vdc 14,4
 vdc 15,0
 vdc 7,0
 vdc 8,0
 jsr audioInit
 lda #1
 sta level
 jsr loadTiles
loop:
 jsr pad
 lda new
 and #8
 beq :+
 lda paused
 eor #1
 sta paused
: lda new
 and #1
 beq :+
 lda reverse
 eor #1
 sta reverse
: lda new
 and #2
 beq :+
 inc glaze
 lda glaze
 cmp #3
 bcc :+
 stz glaze
: lda new
 and #$10
 beq lower
 lda level
 cmp #2
 beq lower
 inc level
 jsr loadTiles
lower:
 lda new
 and #$40
 beq rotate
 lda level
 beq rotate
 dec level
 jsr loadTiles
rotate:
 lda pressed
 and #$80
 bne back
 lda pressed
 and #$20
 bne forward
 lda paused
 bne show
 lda reverse
 bne back
forward:
 inc yaw
 lda yaw
 cmp #136
 bcc show
 stz yaw
 bra show
back:
 lda yaw
 bne :+
 lda #136
 sta yaw
: dec yaw
show:
 jsr music
 lda yaw
 lsr
 lsr
 clc
 adc bank
 adc #8
 tam #4
 jsr blank
 jsr palette
 vdc 0,0
 st0 #2
 lda yaw
 and #3
 asl
 tax
 jmp (choices,x)
choices: .word copy0,copy1,copy2,copy3
copy0:
 tia $4000,$0002,1792
 bra shown
copy1:
 tia $4800,$0002,1792
 bra shown
copy2:
 tia $5000,$0002,1792
 bra shown
copy3:
 tia $5800,$0002,1792
shown:
 vdc 5,$0088
 inc ticks
 jmp loop
blank:
 lda a:$0000
 and #$20
 beq blank
 rts
loadTiles:
 jsr blank
 vdc 5,8
 ldx level
 lda banks,x
 sta bank
 vdc 0,$0400
 st0 #2
 ldx #0
: txa
 clc
 adc bank
 tam #4
 tia $4000,$0002,8192
 inx
 cpx #7
 bne :-
 txa
 clc
 adc bank
 tam #4
 tia $4000,$0002,6144
 lda a:$0000
 rts
banks: .byte 1,43,85
palette:
 stz $0402
 stz $0403
 lda glaze
 beq cyan
 cmp #1
 beq copper
 tia lavender,$0404,32
 rts
cyan:
 tia teal,$0404,32
 rts
copper:
 tia amber,$0404,32
 rts
teal: .word $000,$00a,$00b,$04b,$04c,$08c,$0cd,$10e,$14e,$156,$197,$19f,$1df,$1e7,$1f7,$1ff
amber: .word $000,$008,$010,$018,$019,$061,$069,$0b1,$0b9,$0fa,$13a,$17a,$17b,$1bb,$1fd,$1ff
lavender: .word $000,$009,$00a,$00b,$014,$01d,$065,$06e,$077,$0b7,$0bf,$0ff,$13f,$17f,$1bf,$1ff
pad:
 lda #1
 sta $1000
 lda #3
 sta $1000
 lda #1
 sta $1000
 pha
 pla
 lda $1000
 asl
 asl
 asl
 asl
 tax
 stz $1000
 pha
 pla
 lda $1000
 and #15
 stx new
 ora new
 eor #255
 tax
 eor pressed
 stx pressed
 and pressed
 sta new
 rts
audioInit:
 stz $800
 stz $804
 ldx #0
: lda wave,x
 sta $806
 inx
 cpx #32
 bne :-
 lda #$ff
 sta $801
 sta $805
 rts
music:
 inc age
 lda age
 cmp #24
 bcc :+
 stz age
 inc note
: lda note
 and #15
 asl
 tax
 lda chimes,x
 sta $802
 lda chimes+1,x
 sta $803
 ldx age
 lda env,x
 ora #$80
 sta $804
 rts
wave: .byte 16,19,22,24,26,28,29,30,31,30,29,28,26,24,22,19,16,13,10,8,6,4,3,2,1,2,3,4,6,8,10,13
chimes: .word 428,286,214,170,191,286,340,214,382,255,191,143,170,255,286,340
env: .byte 16,23,22,21,20,19,18,17,16,15,14,13,12,11,10,9,8,7,6,5,4,3,2,1
.segment "VEC"
.word reset,reset,reset,reset,reset

.setcpu "huc6280"
xx=$12
yaw=$11
pressed=$03
new=$04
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
 vdc 9,$60
 vdc 10,$0202
 vdc 11,$041f
 vdc 12,$0f02
 vdc 13,223
 vdc 14,4
 vdc 15,0
 vdc 7,0
 vdc 8,0
 jsr audioInit
 lda #7
 tam #4
 vdc 0,$2000
 st0 #2
 ldx #1
: txa
 tam #8
 tia $6000,$0002,8192
 inx
 cpx #7
 bne :-
 stz $402
 stz $403
 tia colors,$404,32
 stz $402
 lda #1
 sta $403
 tia spritepal,$404,96
 ldx #0
: stz $2200,x
 stz $2300,x
 inx
 bne :-
 jsr init

 vdc 9,$60
 lda #0
 sta yaw
loop:
 jsr pad
 lda pressed
 lsr
 lsr
 lsr
 lsr
 sta buttons
 lda pressed
 and #3
 beq :+
 lda buttons
 ora #16
 sta buttons
: jsr tick
 lda swTime
 and #1
 bne :+
 inc yaw
 lda yaw
 cmp #60
 bcc :+
 stz yaw
: lda scene
 lsr
 cmp #60
 bcc :+
 sbc #60
: jsr bank
 vdc 0,0
 st0 #2
 .repeat 28,j
 .if j=14
 lda yaw
 jsr bank
 .endif
 tia $8000+j*64,$0002,64
 vdc 0,(128*(j+1))
 st0 #2
 .endrepeat
 lda swell
 jsr bank
 vdc 0,$1000
 st0 #2
 tia $8800,$0002,7680
 lda frame
 ora #$40
 sta $21
 stz $20
 ldy #0
copy:
 lda ($20),y
 sta $2400,y
 iny
 bne copy
 vdc 0,$7c00
 st0 #2
 tia $2400,$0002,128
 vdc 0,$7c80
 st0 #2
 tia $2480,$0002,128
 lda swY
 clc
 adc #40
 sta $2200
 ldx swX
 lda screenX,x
 clc
 adc #24
 sta $2202
 lda #0
 adc #0
 sta $2203
 lda #<$3e0
 sta $2204
 lda #>$3e0
 sta $2205
 lda deep
 beq :+
 lda #2
: ora #$80
 sta $2206
 lda #$10
 sta $2207
 ldx ringX
 lda screenX,x
 sec
 sbc #64
 sta xx
 lda #0
 sbc #0
 sta $13
 .repeat 60,i
 lda ringY
 clc
 adc #21+16*(i/12)
 sta $2208+8*i
 lda xx
 clc
 adc #(i .mod 12)*16
 sta $220a+8*i
 lda $13
 adc #0
 and #3
 sta $220b+8*i
 lda #<($80+2*i)
 sta $220c+8*i
 lda #0
 sta $220d+8*i
 lda #$81
 sta $220e+8*i
 lda #0
 sta $220f+8*i
 .endrepeat
 vdc 0,$7f00
 st0 #2
 tia $2200,$0002,512
 vdc 19,$7f00
 jsr music
 jsr blank
 vdc 5,$00c8
 jmp loop
bank:
 asl
 clc
 adc #8
 tam #16
 inc a
 tam #32
 rts
colors: .word COLORS
spritepal: .word 0,1,$079,$1ff
 .res 24,0
 .word 0,$04c,$17f,$1ff
 .res 24,0
 .word 0,$003,$04f,$0ef
 .res 24,0
blank:
 lda a:$0000
 and #$20
 beq blank
 rts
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
strike:
 lda env,x
 ora #$80
 sta $804
 rts
wave: .byte 16,19,22,24,26,28,29,30,31,30,29,28,26,24,22,19,16,13,10,8,6,4,3,2,1,2,3,4,6,8,10,13
chimes: .word 428,286,214,170,191,286,340,214,382,255,191,143,170,255,286,340
env: .byte 16,23,22,21,20,19,18,17,16,15,14,13,12,11,10,9,8,7,6,5,4,3,2,1
.segment "VEC"
.word reset,reset,reset,reset,reset

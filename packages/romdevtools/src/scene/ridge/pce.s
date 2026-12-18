.setcpu "huc6280"
level=$01
glaze=$02
pressed=$03
new=$04
paused=$05
reverse=$06
ticks=$07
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
flip=$10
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
 tia spritepal,$404,64
 ldx #0
: stz $2200,x
 stz $2300,x
 inx
 bne :-
 jsr init
 jsr update
loop:
 jsr pad
 lda pressed
 lsr
 lsr
 lsr
 lsr
 sta buttons
 lda pressed
 asl
 asl
 asl
 asl
 and #48
 ora buttons
 sta buttons
 lda pressed
 and #8
 beq :+
 lda #64
 sta buttons
: jsr tick
 jsr location
 sec
 lda sy
 ldx jump
 sbc arc,x
 clc
 adc #32
 sta $2200
 clc
 lda sx
 adc #24
 sta $2202
 lda sx+1
 adc #0
 sta $2203
 lda #<$3e0
 sta $2204
 lda #>$3e0
 sta $2205
 lda #$80
 sta $2206
 lda #$10
 sta $2207
 lda frame
 ora #$40
 sta copy+2
 ldx #0
copy:
 lda $4000,x
 sta $2400,x
 inx
 bne copy
 ; Hide the sprite behind the terrain, including partial canopy coverage.
 ldx #0
row:
 txa
 lsr
 lsr
 lsr
 tay
 lda bits,y
 and mask
 bne erase
 lda wet
 beq keep
 cpx #6
 bcs keep
erase:
 txa
 and #15
 eor #15
 asl
 cpx #16
 bcs :+
 ora #128
: tay
 lda #0
 .repeat 2,p
 sta $2400+p*32,y
 sta $2401+p*32,y
 .endrepeat
keep:
 inx
 cpx #32
 bne row
 lda wet
 beq :+
 lda mask
 and #1
 bne :+
 lda ticks
 and #8
 beq ripple
 lda #$78
 jmp splash
ripple:
 lda #$38
splash:
 sta $24b2
 sta $24b3
: ldx #6
stones:
 stx num
 txa
 asl
 asl
 asl
 tay
 lda #0
 sta $2208,y
 sta $2209,y
 ldx num
 jsr gem
 bcc skip
 lda num
 asl
 asl
 asl
 tay
 lda sy
 clc
 adc #44
 sta $2208,y
 sta $2209,y
 lda #0
 adc #0
 sta $2209,y
 lda sx
 clc
 adc #24
 sta $220a,y
 lda sx+1
 adc #0
 sta $220b,y
 lda #<$3e8
 sta $220c,y
 lda #>$3e8
 sta $220d,y
 lda #$81
 sta $220e,y
.ifdef FOX_HOLLOW
 lda bits,x
 and fhGuards
 beq :+
 lda #$80
 sta $220e,y
:
.endif
skip:
 ldx num
 dex
 bpl stones
 lda yaw
 cmp lastview
 bne :+
 jmp steady
:
 sta lastview
 lda flip
 eor #2
 sta flip
 bne :+
 jmp mapLeft
:
 .repeat 64,k
 vdc 0,(k*128+64)
 st0 #2
 tia $8000+k*128,$0002,128
 .endrepeat
 jmp steady
mapLeft:
 .repeat 64,k
 vdc 0,(k*128)
 st0 #2
 tia $8000+k*128,$0002,128
 .endrepeat
steady:
 ; Stage the sprite list before vblank DMA. Scroll registers latch after it.
 vdc 0,$7f00
 st0 #2
 tia $2200,$0002,512
 vdc 19,$7f00
 jsr music
 inc ticks
 jsr blank
.ifdef FOX_HOLLOW
 ldx fhRound
 lda #14
 sta $402
 stz $403
 lda fhSeason,x
 sta $404
 lda #1
 sta $405
 ldx fhLives
 lda #2
 sta $402
 lda #1
 sta $403
 lda fhFur,x
 sta $404
 stz $405
.endif
 st0 #7
 lda cam
 sta a:$0002
 lda cam+1
 ora flip
 sta a:$0003
 st0 #8
 lda cam+2
 sta a:$0002
 lda cam+3
 sta a:$0003
 vdc 0,$7c00
 st0 #2
 tia $2400,$0002,128
 vdc 0,$7c80
 st0 #2
 tia $2480,$0002,128
 vdc 0,$7d00
 st0 #2
 tia $5800,$0002,128
 vdc 5,$00c8
 jmp loop
bank:
 lda yaw
 asl
 clc
 adc #8
 tam #16
 inc a
 tam #32
 rts
ping:
 stz age
 lda #3
 sta note
 rts
center: .byte 128,0,122,0
bounds: .word 256,288
colors: .word $00b,$04c,$08d,$0ce,$117,$041,$081,$082,$0c2,$10a,$14b,$153,$19b,$1a3,$1eb,$1fd
spritepal: .word 0,1,$079,$1ff
 .res 24,0
 .word 0,1,$1b8,$1ff
 .res 24,0
.ifdef FOX_HOLLOW
fhSeason: .byte $eb,$37,$ff
fhFur: .byte $00,$38,$78,$79
.endif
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
 lda gems
 cmp #127
 bne ordinary
 inc age
 lda age
 cmp #12
 bcc :+
 stz age
 inc note
: lda note
 and #7
 asl
 tax
 lda finale,x
 sta $802
 lda finale+1,x
 sta $803
 lda age
 asl
 tax
 jmp strike
finale: .word 286,227,191,143,170,143,113,95
ordinary:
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

.segment "VECTORS"
.word boot,boot,boot
.segment "BOOT"
boot:
 sei
 cld
 ldx #$ff
 txs
 lda #$2f
 sta $00
 lda #$37
 sta $01
 lda #0
 sta $d011
 sta $d020
 tax
 ; Ultimax exposes the first 4 KiB of RAM. Switch modes from there.
copyTrampoline:
 lda trampoline,x
 sta $0300,x
 inx
 bne copyTrampoline
 jmp $0300
trampoline:
 lda #$07
 sta $de02
 .repeat 32,page
 lda $8000+page*256,x
 sta $2000+page*256,x
 .endrepeat
 inx
 beq launch
 jmp $0305
launch:
 jmp $2000

.segment "GAME"
game:
 lda #$7f
 sta $dc0d
 sta $dd0d
 lda #0
 sta $dc02
 sta $d010
 sta $d017
 sta $d01b
 sta $d01d
 sta $d015
 sta $26
 lda #3
 sta $dd02
 lda #2
 sta $dd00
SCREENW=320
SCREENH=200
flip=$20
ticks=$21
song=$22
high=$23
actors=$24
base=$25
restart=$26
 lda #1
 sta $de00
 ldx #0
: .repeat 16,p
 lda $8000+p*256,x
 sta $6000+p*256,x
 .endrepeat
 inx
 bne :-
 lda #13
: .repeat 4,p
 sta $d800+256*p,x
 .endrepeat
 inx
 bne :-
 lda #6
 sta $d021
 lda #0
 sta $d022
 sta $d025
 sta flip
 sta restart
 sta song
 sta ticks
 lda #13
 sta $d023
 lda #255
 sta $d01c
 lda #1
 sta $d026
 lda #1
 sta $d017
 lda #8
 sta $d027
 ldx #7
: lda #7
 sta $d027,x
 lda #184
 sta $47f8,x
 sta $4bf8,x
 dex
 bne :-
 lda #64
 sta $47f8
 lda #65
 sta $4bf8
 lda #$0b
 sta $d418
 lda #$22
 sta $d405
 lda #$35
 sta $d406
 lda #$11
 sta $d404
 jsr init
 jsr update
loop:
 lda $dc00
 eor #255
 and #31
 tax
 cpx #17
 beq combo
 lda #0
 sta restart
 jmp regular
combo:
 lda restart
 bne joyset
.ifdef FOX_HOLLOW
 lda fhLives
 beq fhReset
.endif
 lda gems
 cmp #127
 bne :+
fhReset:
 lda #64
 sta restart
 bne joyset
:
regular:
 lda joy,x
joyset:
 sta buttons
 jsr tick
 jsr location
 lda flip
 eor #1
 sta flip
 lda #1
 sta actors
 lda #0
 sta high
 ldx #0
 jsr place
 ldx jump
 sec
 lda $0401
 sbc arc,x
 sec
 sbc #20
 sta $0401
 ldx #6
: jsr gem
 bcc :+
 ldx num
 inx
 jsr place
: ldx num
 dex
 bpl :--
 lda frame
 lsr
 lsr
 ora #$68
 sta ptr+1
 lda frame
 ror
 ror
 ror
 and #$c0
 sta ptr
 ldy #0
 lda flip
 beq :+
 ldy #64
: sty base
 ldy #62
row:
 tya
 clc
 adc base
 tax
 lda rowbit,y
 and mask
 bne erase
 lda wet
 beq keep
 cpy #48
 bcc keep
erase:
 lda #0
 beq blit
keep:
 lda (ptr),y
blit:
 sta $5000,x
 dey
 bpl row
 lda wet
 beq :+
 lda mask
 and #1
 bne :+
 ldx base
 lda ticks
 and #8
 beq ripple
 lda #$3c
 jmp splash
ripple:
 lda #$fc
splash:
 sta $5030,x
 sta $5032,x
: lda cam+2
 lsr
 lsr
 lsr
 ldx cam+3
 beq :+
 ora #32
: tax
 lda cam+1
 lsr
 lda cam
 ror
 lsr
 lsr
 clc
 adc rowlo,x
 sta $70
 lda rowhi,x
 adc #0
 sta $71
 .repeat 24,i
 lda $70+2*i
 clc
 adc #80
 sta $72+2*i
 lda $71+2*i
 adc #0
 sta $73+2*i
 .endrepeat
 ldy #39
 lda flip
 beq left
 jmp right
left:
 .repeat 25,i
 lda ($70+i*2),y
 sta $4400+40*i,y
 .endrepeat
 dey
 bpl left
 jmp wait
right:
 .repeat 25,i
 lda ($70+i*2),y
 sta $4800+40*i,y
 .endrepeat
 dey
 bpl right
wait:
 bit $d011
 bmi wait
: bit $d011
 bpl :-
 lda flip
 asl
 asl
 asl
 asl
 clc
 adc #$18
 sta $d018
 lda cam
 and #7
 eor #$17
 sta $d016
 lda cam+2
 and #7
 eor #$17
 sta $d011
 ldx #15
: lda $0400,x
 sta $d000,x
 dex
 bpl :-
 lda high
 sta $d010
 lda actors
 sta $d015
 inc ticks
.ifdef FOX_HOLLOW
 ldx fhRound
 lda fhGrass,x
 sta $d023
 ldx fhLives
 lda fhBorder,x
 sta $d020
 ldx #6
fhColor:
 lda bits,x
 and fhGuards
 beq fhGold
 lda #10
 bne fhTint
fhGold:
 lda #7
fhTint:
 sta $d028,x
 dex
 bpl fhColor
.endif
 lda ticks
 and #15
 bne :+
 inc song
 lda song
 and #15
 tax
 lda gems
 cmp #127
 bne normal
 lda finale,x
 jmp strike
normal:
 lda notes,x
strike:
 sta $d401
 lda #$11
 sta $d404
: lda ticks
 and #15
 cmp #10
 bne :+
 lda #$10
 sta $d404
: jmp loop
dark: .byte 6,2,11
light: .byte 3,8,12
finale: .byte 25,32,38,50,45,50,63,76,25,32,38,50,45,50,63,76
notes: .byte 17,25,34,40,38,25,20,34,19,28,38,47,40,28,25,20
bank:
 lda yaw
 clc
 adc #2
 sta $de00
 rts
ping:
 lda #42
 sta $d401
 lda #$11
 sta $d404
 lda #1
 sta ticks
 rts
place:
 lda actors
 ora bits,x
 sta actors
 txa
 asl
 tay
 clc
 lda sx
 adc #19
 sta $0400,y
 lda sx+1
 adc #0
 beq :+
 lda high
 ora bits,x
 sta high
: clc
 lda sy
 adc #36
 sta $0401,y
 rts
center: .byte 160,0,115,0
bounds: .word 320,200
rowlo:
.repeat 26,i
.byte <(80*i)
.endrepeat
rowhi:
.repeat 26,i
.byte >($8000+80*i)
.endrepeat
rowbit:
.repeat 21,i
.byte 1<<((20-i)/5),1<<((20-i)/5),1<<((20-i)/5)
.endrepeat
joy: .byte 0,1,4,0,8,9,12,0,2,3,6,0,0,0,0,0
.byte 16,17,32,0,24,25,40,0,18,19,34,0,0,0,0,0

.ifdef FOX_HOLLOW
fhGrass: .byte 13,8,3
fhBorder: .byte 2,10,7,0
.endif

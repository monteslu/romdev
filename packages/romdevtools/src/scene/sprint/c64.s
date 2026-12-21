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
flip=$20
ticks=$21
song=$22
high=$23
 lda #1
 sta $de00
 ldx #0
: .repeat 32,p
 lda $8000+p*256,x
 sta $6000+p*256,x
 .endrepeat
 inx
 beq :+
 jmp :-
: lda #9
: .repeat 4,p
 sta $d800+256*p,x
 .endrepeat
 inx
 bne :-
 lda #6
 sta $d021
 lda #14
 sta $d022
 lda #3
 sta $d023
 lda #0
 sta $d025
 sta flip
 sta song
 sta ticks
 sta yaw
 lda #127
 sta $d01c
 sta $d015
 lda #1
 sta $d026
 lda #127
 sta $d017
 lda #126
 sta $d01d
 lda #$18
 sta $d016
 ldx #6
: lda #8
 sta $d027,x
 dex
 bpl :-
 lda #$0b
 sta $d418
 lda #$22
 sta $d405
 lda #$35
 sta $d406
 lda #$11
 sta $d404
 jsr init

yaw=$28
wave=$29
loop:
 lda $dc00
 eor #255
 and #31
 tax
 lda joy,x
 sta buttons
 jsr tick
 lda scene
 lsr
 cmp #60
 bcc :+
 sbc #60
: clc
 adc #2
 sta wave
 inc yaw
 lda yaw
 cmp #60
 bcc :+
 lda #0
 sta yaw
: clc
 adc #2
 sta $de00
 lda flip
 eor #1
 sta flip
 ldx #0
 lda flip
 bne back
 jmp first
back:
 .repeat 6,k
 lda $8200+k*256,x
 sta $5800+512+k*256,x
 .endrepeat
 .repeat 3,k
 lda $8900+k*256,x
 sta $4800+256+k*256,x
 .endrepeat
 inx
 bne back
 lda wave
 sta $de00
: lda $8000,x
 sta $5800,x
 lda $8100,x
 sta $5800+256,x
 lda $8800,x
 sta $4800,x
 inx
 bne :-
 ldx #103
: lda $8900,x
 sta $4800+256,x
 dex
 bpl :-
 jmp done
first:
 .repeat 6,k
 lda $8200+k*256,x
 sta $5000+512+k*256,x
 .endrepeat
 .repeat 3,k
 lda $8900+k*256,x
 sta $4400+256+k*256,x
 .endrepeat
 inx
 bne first
 lda wave
 sta $de00
: lda $8000,x
 sta $5000,x
 lda $8100,x
 sta $5000+256,x
 lda $8800,x
 sta $4400,x
 inx
 bne :-
 ldx #103
: lda $8900,x
 sta $4400+256,x
 dex
 bpl :-
 jmp done
done:
 bit $d011
 bmi done
: bit $d011
 bpl :-
 lda #$14
 ldx flip
 beq :+
 lda #$26
: sta $d018
 lda #$1b
 sta $d011
 ldx swX
 clc
 lda screenX,x
 adc #12
 sta $d000
 lda screenHi,x
 adc #0
 sta high
 lda swY
 clc
 adc #22
 sta $d001
 lda deep
 beq :+
 lda #14
 bne :++
: lda #8
: sta $d027
 lda frame
 ora #128
 sta $47f8
 sta $4bf8
 lda swell
 asl
 sta wave
 asl
 clc
 adc wave
 adc #160
 sta wave
 ldx ringX
 .repeat 6,k
 lda wave
 clc
 adc #k
 sta $47f9+k
 sta $4bf9+k
 lda screenX,x
 sec
 sbc #48
 sta $2a
 lda screenHi,x
 sbc #0
 sta $2b
 lda $2a
 clc
 adc #(k .mod 3)*48
 sta $d002+k*2
 lda $2b
 adc #0
 beq :+
 lda high
 ora #(2<<k)
 sta high
: lda ringY
 clc
 adc #8+42*(k/3)
 sta $d003+k*2
 .endrepeat
 lda high
 sta $d010
 inc ticks
 lda ticks
 and #7
 bne :+
 inc song
 lda song
 and #15
 tax
 lda notes,x
 sta $d401
 lda #$11
 sta $d404
: lda ticks
 and #7
 cmp #5
 bne :+
 lda #$10
 sta $d404
: jmp loop
notes: .byte 9,13,17,20,19,13,10,17,10,14,19,23,20,14,13,10
joy: .byte 0,1,4,0,8,9,12,0,2,3,6,0,0,0,0,0
.byte 16,17,20,16,24,25,28,16,18,19,22,16,16,16,16,16

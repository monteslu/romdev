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
 lda #$18
 sta $d016
 ldx #0
 lda #9
: .repeat 4,page
 sta $d800+page*256,x
 .endrepeat
 inx
 bne :-
 lda #1
 sta $de00
 ldx #0
: .repeat 40,p
 lda $8000+p*256,x
 sta $4000+p*256,x
 .endrepeat
 inx
 beq :+
 jmp :-
: lda #0
 sta $d021
 sta $d011
 ldx #14
: sta $40,x
 dex
 bpl :-
 lda #2
 sta level
 lda #$0b
 sta $d418
 lda #$22
 sta $d405
 lda #$35
 sta $d406
 lda #$11
 sta $d404
yaw=$40
level=$41
mode=$42
pause=$43
buttons=$44
press=$45
flip=$46
ticks=$47
song=$48
offset=$49
loop:
 lda $dc00
 eor #255
 and #31
 tax
 eor buttons
 stx buttons
 and buttons
 sta press
 and #16
 beq :+
 lda pause
 eor #1
 sta pause
: lda press
 and #1
 beq :+
 lda level
 cmp #4
 beq :+
 inc level
: lda press
 and #2
 beq :+
 lda level
 beq :+
 dec level
: lda press
 and #16
 beq :+
 inc mode
 lda mode
 cmp #3
 bne :+
 lda #0
 sta mode
: lda buttons
 and #4
 bne left
 lda buttons
 and #8
 bne right
 lda pause
 bne draw
right:
 inc yaw
 lda yaw
 cmp #192
 bcc draw
 lda #0
 sta yaw
 beq draw
left:
 lda yaw
 bne :+
 lda #192
 sta yaw
: dec yaw
draw:
 ldx level
 lda yaw
 lsr
 lsr
 lsr
 lsr
 clc
 adc banks,x
 sta $de00
 lda yaw
 and #15
 asl
 asl
 ora #128
 .repeat 4,p
 .repeat 16,b
 sta transfer+2+6*(16*p+b)
 .endrepeat
 clc
 adc #1
 .endrepeat
 lda flip
 eor #4
 sta flip
 ora #$68
 .repeat 4,p
 .repeat 16,b
 sta transfer+5+6*(16*p+b)
 .endrepeat
 clc
 adc #1
 .endrepeat
 ldx #15
transfer:
 .repeat 64,b
 lda $8000+(b .mod 16)*16,x
 sta $6800+(b .mod 16)*16,x
 .endrepeat
 dex
 bmi :+
 jmp transfer
: bit $d011
 bmi :-
: bit $d011
 bpl :-
 lda level
 asl
 ldx flip
 beq :+
 ora #$10
: ora #$a0
 sta $d018
 lda #$1b
 sta $d011
 ldx mode
 lda dark,x
 sta $d022
 lda light,x
 sta $d023
 inc ticks
 lda ticks
 and #15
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
 and #15
 cmp #10
 bne :+
 lda #$10
 sta $d404
: jmp loop
dark: .byte 6,2,11
light: .byte 3,8,12
notes: .byte 17,25,34,40,38,25,20,34,19,28,38,47,40,28,25,20
banks: .byte 2,14,26,38,50

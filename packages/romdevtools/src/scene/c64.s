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
 sta $d018
 sta $d016
 lda #14
 sta $d021
 sta $d020
 lda #0
 sta $d025
 lda #1
 sta $d026
 lda #$0f
 sta $d01c
 sta $d418
 lda #2
 sta $d027
 ldx #0
copyActors:
 .repeat 5,page
 lda actors+256*page,x
 sta $4800+256*page,x
 sta $c800+256*page,x
 .endrepeat
 inx
 bne copyActors
 jmp restart

refresh:
 lda $12
 clc
 adc #1
 sta $de00
 lda $26
 eor #2
 sta $26
 ; $8000 bitmap, $a000 screen, $a400 color RAM, $a800 projection pages
 ; Render into the inactive VIC bank, including its screen matrix.
 ldx #0
 lda $26
 bne lowerBank
 jmp upperBank
lowerBank:
 .repeat 32,page
 lda $8000+page*256,x
 sta $6000+page*256,x
 .endrepeat
 .repeat 4,page
 lda $a000+page*256,x
 sta $4400+page*256,x
 .endrepeat
 inx
 bne lowerContinue
 jmp projections
lowerContinue:
 jmp lowerBank
upperBank:
 .repeat 32,page
 lda $8000+page*256,x
 sta $e000+page*256,x
 .endrepeat
 .repeat 4,page
 lda $a000+page*256,x
 sta $c400+page*256,x
 .endrepeat
 inx
 beq projections
 jmp upperBank
projections:
 ; Read movement tables directly from the selected cartridge window.
 jsr bottom
 jsr draw
 ; Color RAM is shared. Write in raster order ahead of the beam.
 .repeat 4,chunk
 ldx #0
: .repeat 40,i
 lda $a400+240*chunk+i,x
 sta $d800+240*chunk+i,x
 .endrepeat
 txa
 clc
 adc #40
 tax
 cpx #240
 beq :+
 jmp :-
:
 .endrepeat
 .repeat 40,i
 lda $a400+960+i
 sta $d800+960+i
 .endrepeat
 jmp readPad
bottom:
 bit $d011
 bmi bottom
waitBottom:
 bit $d011
 bpl waitBottom
 rts
frameLoop:
 jsr bottom
 jsr draw
 jmp readPad
draw:
 lda $26
 sta $dd00
 lda #$3b
 sta $d011
 lda #0
 sta $d010
 jsr player
 lda $1d
 clc
 adc #32
 sta $47f8
 sta $c7f8
 lda $1e
 cmp #6
 bcc showPlayer
 lda #0
 sta $d001
 jmp lights
showPlayer:
 lda $1c
 clc
 adc #30
 sta $d001
 lda $1b
 clc
 adc #6
 asl
 sta $d000
 rol $d010
lights:
 lda #3
 sta $1f
light:
 ldx $1f
 lda #48
 sta $47f8,x
 sta $c7f8,x
 lda #7
 sta $d027,x
 lda bits,x
 and $13
 beq inWorld
 lda #13
 sta $d027,x
 txa
 asl
 asl
 asl
 adc #15
 sta $1b
 lda #16
 sta $1c
 jmp place
inWorld:
 ldy spotLo,x
 lda spotHi,x
 jsr lookup
 lda $1e
 cmp #4
 bcc place
 lda #0
 sta $1c
place:
 lda $1b
 clc
 adc #8
 asl
 sta $25
 bcc lowX
 lda bits,x
 asl
 ora $d010
 sta $d010
lowX:
 txa
 asl
 tax
 lda $25
 sta $d000,x
 lda $1c
 clc
 adc #43
 sta $d001,x
 dec $1f
 bne light
 lda #15
 sta $d015
 rts
readPad:
 lda $dc00
 eor #$ff
 and #31
 tax
 lda padMap,x
 sta $14
 jmp controls
padMap:
 .repeat 16,i
 .byte ((i&1)*8)+((i&2)*2)+((i&4)/2)+((i&8)/8)
 .endrepeat
 .byte 128,128,16,16,64,64,16,16,128,128,16,16,128,128,16,16
chime:
 lda #$20
 sta $d404
 lda #$18
 sta $d405
 lda #$07
 sta $d406
 lda #$32
 sta $d401
 lda #$21
 sta $d404
 rts
actors:
 .incbin "actors.bin"

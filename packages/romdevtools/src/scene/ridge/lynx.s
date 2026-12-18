.setcpu "65SC02"
.export __BANK0BLOCKSIZE__: absolute = $800
.forceimport __STARTUP__
.export _main
.code
.include "lynx.inc"
angle=$80
score=$81
pos=$82
buttons=$84
page=$85
camx=$86
camy=$87
px=$88
py=$89
frame=$8a
block=$8b
heading=$8c
ptr=$a4
map=$a6
rows=$b0
skip=$a8
lines=$a9
tick=$8d
last=$8e
walk=$8f
face=$90
leap=$91
wet=$92
oldx=$93
oldy=$94
item=$95
cue=$96
beat=$97
song=$98
mid=$99
phase=$9a
pending=$9c
delta=$9d
tmp=$a0
hero=$ab
index=$ad
terrain=$3000
coords=$3400
_main:
 sei
 ldx #$7f
clear: stz $80,x
 dex
 bpl clear
 ldx #31
: lda palette,x
 sta $fda0,x
 dex
 bpl :-
 stz DISPADRL
 jsr initAudio
 lda #<vblank
 sta INTVECTL
 lda #>vblank
 sta INTVECTH
 lda #$9f
 sta TIM2CTLA
 cli
 lda #$b0
 sta page
restart:
.ifdef FOX_HOLLOW
 jsr fhStart
.endif
 stz angle
 stz score
 stz walk
 stz face
 stz heading
 stz cue
 stz leap
 stz pending
 lda #$f2 ; orchard start, grid cell $01f2
 sta pos
 lda #1
 sta pos+1
 jsr loadview
 jsr locate
 jmp draw
loop:
 lda JOYSTICK
 ora pending
 stz pending
 sta buttons
 and #3
 cmp #3
 bne :+
 jmp restart
.ifdef FOX_HOLLOW
:
 jsr fhTick
 bne :+
 jmp draw
.endif
: lda leap
 beq :+
 dec leap
: lda walk
 beq :+
 stz walk
 jmp draw
: lda buttons
 and #2
 beq walking
 lda buttons
 and #$20
 beq clockwise
 lda angle
 bne :+
 lda #48
: dec
 bra change
clockwise:
 lda angle
 inc
 cmp #48
 bcc change
 lda #0
change:
 sta angle
 tax
 lda heading
 sec
 sbc quadrants,x
 and #3
 sta face
 jsr loadview
 jsr locate
 jmp draw
walking:
 lda buttons
 and #1
 beq :+
 lda leap
 bne :+
 lda #6
 sta leap
 lda #12
 sta cue
: lda buttons
 and #$f0
 beq draw
 ldx #0
: asl
 bcs :+
 inx
 bra :-
: lda faceindex,x
 sta face
 ldx angle
 clc
 adc quadrants,x
 and #3
 sta heading
 lda angle
 asl
 asl
 ora face
 tax
 lda dirs,x
 sta tmp
 clc
 adc pos
 sta index
 lda tmp
 bpl :+
 lda #$ff
 bra :++
: lda #0
: adc pos+1
 sta index+1
 clc
 adc #>terrain
 sta ptr+1
 lda index
 sta ptr
 lda (ptr)
 cmp #255
 beq draw
 sec
 sbc wet
 clc
 adc #9
 cmp #19
 bcs draw
 lda px
 sta oldx
 lda py
 sta oldy
 lda index
 sta pos
 lda index+1
 sta pos+1
 jsr locate
 inc walk
draw:
 jsr camera
.ifdef FOX_HOLLOW
 ldx fhRound
 lda fhSeason,x
 sta $fdb9
 sta $fdba
 ldx fhLives
 lda fhFur,x
 sta $fdbd
.endif
 ; Render on the inactive page, then flip at a fixed five-vblank cadence.
 jsr background
 jsr actors
 lda tick
 sec
 sbc last
 sta delta
: lda tick
 sec
 sbc last
 cmp #5
 bcc :-
 lda tick
 sta last
 lda page
 sta DISPADRH
 eor #$68
 sta page
 inc frame
 jmp loop
lookup:
 asl
 sta ptr
 txa
 rol
 clc
 adc #>coords
 sta ptr+1
 ldy #1
 lda (ptr),y
 tax
 lda (ptr)
 sta ptr
 stx ptr+1
 rts
locate:
 lda pos
 sta ptr
 lda pos+1
 clc
 adc #>terrain
 sta ptr+1
 lda (ptr)
 sta wet
 lda pos
 ldx pos+1
 jsr lookup
 lda ptr
 sta hero
 lda ptr+1
 sta hero+1
 lda (ptr)
 sta px
 ldy #1
 lda (ptr),y
 sta py
 ldx #12
@find: lda gems,x
 cmp pos
 bne @more
 lda gems+1,x
 cmp pos+1
 bne @more
 txa
 lsr
 tax
.ifdef FOX_HOLLOW
 jsr fhTouch
 bcc @end
.endif
 lda bits,x
 bit score
 bne @end
 ora score
 sta score
 cmp #127
 bne :+
 lda #48
 bra :++
: lda #22
: sta cue
 rts
@more:
 dex
 dex
 bpl @find
@end: rts
camera:
 lda px
 ldx walk
 beq :+
 clc
 adc oldx
 ror
: sta mid
 sec
 sbc #40
 bcs :+
 lda #0
: cmp #81
 bcc :+
 lda #80
: sta camx
 lda py
 ldx walk
 beq :+
 clc
 adc oldy
 ror
: sta phase
 sec
 sbc #59
 bcs :+
 lda #0
: cmp #115
 bcc :+
 lda #114
: sta camy
 rts
vblank:
 pha
 phx
 lda INTSET
 sta INTRST
 and #4
 beq :+
 inc tick
 jsr music
 lda JOYSTICK
 and #1
 ora pending
 sta pending
: plx
 pla
 rti
; HOLLOW
.ifdef FOX_HOLLOW
fhSeason: .byte $46,$2e,$f9
fhFur: .byte 0,$04,$2a,$2f
.endif
quadrants:
.repeat 48,I
.byte (I+6)/12
.endrepeat
bits: .byte 1,2,4,8,16,32,64
dirs: .incbin "dirs.bin"
gems: .incbin "gems.bin"
.include "actors.inc"
.include "music.inc"
; Each camera angle occupies five consecutive 2 KiB blocks.
loadview:
 lda angle
 asl
 asl
 clc
 adc angle
 adc #16
 sta block
 lda #$80
 ldx #90
: sta stream+2,x
 .repeat 6
 dex
 .endrepeat
 bpl :-
readblock:
 ldx #$1a
 ldy #$18
 lda block
 sec
 bra @shift
@bit:
 bcc :+
 stx IODAT
 clc
: inx
 stx SYSCTL1
 dex
@shift:
 stx SYSCTL1
 rol
 sty IODAT
 bne @bit
 lda #$1b
 sta IODAT
 inc block
 ldx #0
streamloop:
 .repeat 16,I
 lda RCART0
 .if I=0
stream:
 .endif
 sta $8000+I,x
 .endrepeat
 txa
 clc
 adc #16
 tax
 bne streamloop
 ldx #90
: inc stream+2,x
 .repeat 6
 dex
 .endrepeat
 bpl :-
 lda stream+2
 cmp #$a8
 beq :+
 and #7
 beq @next
 ldx #0
 jmp streamloop
@next: jmp readblock
: rts
palette: .incbin "palette.bin"
; Build a clipped 160x102 window. Each column writes two pixels on
; eight scanlines. Dispatch directly to the first visible column.
background:
 lda camy
 and #7
 tax
 lda topl,x
 sta rows
 lda toph,x
 clc
 adc page
 sta rows+1
 cpx #3
 lda #13
 adc #0
 sta lines
 lda camy
 lsr
 lsr
 lsr
 tax
 lda camx
 lsr
 and #$fe
 clc
 adc mapl,x
 sta map
 lda maph,x
 adc #0
 sta map+1
nextrow:
 .repeat 7,I
 lda rows+I*2
 clc
 adc #80
 sta rows+I*2+2
 lda rows+I*2+1
 adc #0
 sta rows+I*2+3
 .endrepeat
 lda camx
 and #3
 asl
 sta skip
 ldy #0
 sty mapidx+1
nexttile:
 sty savedy+1
mapidx: ldy #0
 lda (map),y
 sta savedx+1
 iny
 lda (map),y
 iny
 sty mapidx+1
 asl
 asl
 asl
 ora skip
 tax
 stz skip
savedy: ldy #0
 jmp (jumps,x)
.macro column base,stride,col
 .repeat 8,J
 lda base+(4*J+col)*stride,x
 sta (rows+J*2),y
 .endrepeat
 iny
 cpy #80
 bne :+
 jmp endrow
:
.endmacro
.macro library name,base,stride
 .scope name
 .repeat 4,K
 .ident(.sprintf("start%d",K)):
 ldx savedx+1
 column base,stride,K
 .endrepeat
 jmp nexttile
 .endscope
.endmacro
savedx: .byte 0,0
library lib0,$4000,256
library lib1,$6000,256
library lib2,$8000,128
jumps:
 .word lib0::start0,lib0::start1,lib0::start2,lib0::start3
 .word lib1::start0,lib1::start1,lib1::start2,lib1::start3
 .word lib2::start0,lib2::start1,lib2::start2,lib2::start3
endrow:
 lda rows
 clc
 adc #128
 sta rows
 lda rows+1
 adc #2
 sta rows+1
 lda map
 clc
 adc #80
 sta map
 bcc :+
 inc map+1
: dec lines
 beq :+
 jmp nextrow
: rts
topl:
.repeat 8,I
.byte <($10000-I*80)
.endrepeat
toph:
.repeat 8,I
.byte >($10000-I*80)
.endrepeat
mapl:
.repeat 27,I
.byte <($9000+I*80)
.endrepeat
maph:
.repeat 27,I
.byte >($9000+I*80)
.endrepeat

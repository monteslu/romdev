.segment "AUX"
address:
 ldy ty
 clc
 lda lineLow,y
 adc tx
 sta ptr
 lda lineHigh,y
 adc #0
 sta ptr+1
 rts
lineLow:
 .repeat 64,i
 .byte <($8000+96*i)
 .endrepeat
lineHigh:
 .repeat 64,i
 .byte >($8000+96*i)
 .endrepeat
; Prepare eight rows during display, then copy 256 low tile IDs in vblank.
; Extended attributes accumulate in $400-$7bf for the final swap.
redraw:
 lda nt
 eor #$55
 sta nt
 and #4
 ora #$20
 sta target
 lda #4
 sta dest+1
 lda #0
 sta dest
quarter:
 ldx #0
stage:
 ldy #0
: lda (ptr),y
 sta $300,x
 inx
 iny
 cpy #32
 bne :-
 clc
 lda ptr+1
 adc #24
 sta ptr+1
 ldy #31
: lda (ptr),y
 sta (dest),y
 dey
 bpl :-
 sec
 lda ptr+1
 sbc #24
 sta ptr+1
 jsr nextrow
 clc
 lda dest
 adc #32
 sta dest
 beq upload
 lda dest+1
 cmp #7
 bne stage
 cpx #192
 bne stage
 jsr draw
 jsr wait
 jsr beginTransfer
 jsr copy192
 rts
upload:
 jsr wait
 jsr beginTransfer
 jsr copy192
 .repeat 64,i
 lda $3c0+i
 sta $2007
 .endrepeat
 lda nt
 eor #$55
 sta $5105
 lda savedX
 sta $2005
 lda savedY
 sta $2005
 inc target
 inc dest+1
 jmp quarter
beginTransfer:
 lda #$44
 sta $5105
 lda target
 sta $2006
 lda #0
 sta $2006
 rts
copy192:
 .repeat 192,i
 lda $300+i
 sta $2007
 .endrepeat
 rts
nextrow:
 clc
 lda ptr
 adc #96
 sta ptr
 bcc :+
 inc ptr+1
: rts
attrs:
 lda #2
 sta $5104
 .repeat 12,i
 lda $400+i
 sta $5c00+i
 .endrepeat
 lda #1
 sta $5104
 .repeat 4,p
 ldx #0
: .repeat 16,j
 lda $400+p*256+j,x
 sta $5c00+p*256+j,x
 .endrepeat
 txa
 clc
 adc #16
 tax
 .if p=3
 cpx #192
 .endif
 beq :+
 jmp :-
:
 .endrepeat
 rts
aim:
 lda px
 sec
 sbc #128
 sta tx
 lda px+1
 sbc #0
 bcs :+
 lda #0
 sta tx
: cmp #2
 bcc :+
 lda #255
 sta tx
 lda #1
: sta goalHigh
 lda py
 sec
 sbc #132
 sta ty
 lda py+1
 sbc #0
 beq :+
 lda #0
 bcc sety
 lda #255
sety:
 sta ty
: rts
track:
 jsr aim
 lda #0
 sta strip
 ; Keep a margin while the character is away from the map edges.
 lda tx
 sec
 sbc xcam
 sta tmp
 lda goalHigh
 sbc camHigh
 beq ahead
 cmp #255
 bne keep
 lda tmp
 cmp #229
 bcs steady
 clc
 lda tx
 adc #27
 sta tx
 bcc keep
 inc goalHigh
 jmp keep
ahead:
 lda tmp
 cmp #27
 bcc steady
 sec
 lda tx
 sbc #27
 sta tx
 bcs keep
 dec goalHigh
 jmp keep
steady:
 lda xcam
 sta tx
 lda camHigh
 sta goalHigh
keep:
 ldx #1
deadzone:
 lda tx,x
 beq limited
 cmp edge,x
 bcs limited
 lda tx,x
 cmp xcam,x
 bcc less
 sec
 sbc xcam,x
 cmp margin,x
 bcc stay
 lda tx,x
 sec
 sbc margin,x
 jmp limited
less:
 lda xcam,x
 sec
 sbc tx,x
 cmp margin,x
 bcc stay
 lda tx,x
 clc
 adc margin,x
 jmp limited
stay:
 lda xcam,x
limited:
 sta tx,x

 lda timer
 and #1
 beq prioritizeX
 jsr yfirst
 lda strip
 bne stationary
 jmp xfirst
prioritizeX:
 jsr xfirst
 lda strip
 bne stationary
 jmp yfirst
stationary:
 rts
margin: .byte 27,18
edge: .byte 255,255
xfirst:
 ldx #4
xstep:
 lda xcam
 cmp tx
 lda camHigh
 sbc goalHigh
 bcc east
 lda xcam
 eor tx
 bne west
 lda camHigh
 cmp goalHigh
 beq done
 jmp west
east:
 inc xcam
 bne :+
 inc camHigh
: inc sx
 lda sx
 and #7
 cmp #1
 beq eaststrip
 dex
 bne xstep
 rts
west:
 lda xcam
 bne :+
 dec camHigh
: dec xcam
 dec sx
 lda sx
 and #7
 beq weststrip
 dex
 bne xstep
 rts
done:
 rts
eaststrip:
 lda #32
 bne col
weststrip:
 lda #0
col:
 sta tmp
 lda sx
 lsr
 lsr
 lsr
 clc
 adc tmp
 and #31
 sta idx
 lda xcam
 lsr
 lsr
 lsr
 clc
 adc tmp
 ldx camHigh
 beq :+
 adc #32
:
 sta tx
 lda ycam
 lsr
 lsr
 lsr
 sta ty
 jsr address
 lda sy
 lsr
 lsr
 lsr
 tax
 lda #1
 sta strip
 ldy #0
 lda #30
 sta row
: jsr fetch
 jsr nextrow
 inx
 cpx #30
 bne :+
 ldx #0
: dec row
 bne :--
 rts
yfirst:
 ldx #3
: lda ty
 cmp ycam
 beq done
 bcc north
 inc ycam
 inc sy
 lda sy
 cmp #240
 bcc :+
 lda #0
 sta sy
: and #7
 beq southstrip
 dex
 bne :--
 rts
north:
 dec ycam
 dec sy
 lda sy
 cmp #255
 bne :+
 lda #239
 sta sy
: and #7
 cmp #7
 beq northstrip
 dex
 bne :---
 rts
southstrip:
 lda #29
 bne horizon
northstrip:
 lda #0
horizon:
 sta tmp
 lda sy
 lsr
 lsr
 lsr
 clc
 adc tmp
 cmp #30
 bcc :+
 sbc #30
: sta idx
 lda ycam
 lsr
 lsr
 lsr
 clc
 adc tmp
 sta ty
 lda xcam
 jsr ceil8
 ldx camHigh
 beq :+
 clc
 adc #32
: sta tx
 jsr address
 lda sx
 jsr ceil8
 and #31
 tax
 lda #2
 sta strip
 ldy #0
: jsr fetch
 inx
 txa
 and #31
 tax
 iny
 cpy #32
 bne :-
 rts
fetch:
 lda (ptr),y
 sta $700,x
 clc
 lda ptr+1
 adc #24
 sta ptr+1
 lda (ptr),y
 sta $720,x
 sec
 lda ptr+1
 sbc #24
 sta ptr+1
 rts
patch:
 lda strip
 bne :+
 rts
: lda #2
 sta $5104
 cmp strip
 bne :+
 jmp doRow
:
 lda #4
 sta $2000
 lda #$20
 sta $2006
 ldx idx
 stx $2006
 .repeat 30,i
 lda $700+i
 sta $2007
 lda $720+i
 sta $5c00+32*i,x
 .endrepeat
 jmp patched
doRow:
 lda idx
 lsr
 lsr
 lsr
 sta dest+1
 ora #$20
 sta $2006
 lda idx
 asl
 asl
 asl
 asl
 asl
 sta dest
 sta $2006
 lda dest+1
 ora #$5c
 sta dest+1
 ldy #0
 .repeat 32,i
 lda $700+i
 sta $2007
 lda $720+i
 sta (dest),y
 iny
 .endrepeat
patched:
 lda #1
 sta $5104
 rts

ceil8:
 clc
 adc #7
 ror
 lsr
 lsr
 rts

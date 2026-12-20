.segment "FIXED"
pos=$00
view=$02
pad=$03
found=$04
walk=$05
jump=$06
facing=$07
xcam=$08
ycam=$09
sx=$0a
sy=$0b
px=$0c
py=$0e
prev=$10
ptr=$12
dest=$14
nt=$16
strip=$17
idx=$18
tx=$19
ty=$1a
tmp=$1b
row=$1c
target=$1d
old=$1e
timer=$1f
scale=$20
clip=$21
slot=$22
flip=$23
obj=$24
pose=$25
phase=$26
effect=$27
last=$28
step=$29
hidden=$2a
wading=$3b
groundView=$2d
gait=$2e
camHigh=$32
goalHigh=$33
savedX=$34
savedY=$35
palette:
.byte $09,$09,$1a,$2a, $0f,$1a,$2a,$39, $0f,$11,$21,$31, $0f,$2a,$2c,$21
.byte $09,$0f,$16,$30, $0f,$07,$28,$30, $0f,$0f,$12,$30, $0f,$11,$31,$30
reset:
 sei
 cld
 ldx #$ff
 txs
 inx
 stx $2000
 stx $2001
 stx $4010
 stx $37
 stx $38
 lda #$40
 sta $4017
 jsr wait
 jsr wait
 lda #3
 sta $5100
 sta $5101
 lda #$fe
 sta $5116
 lda #$ff
 sta $5117
 stx $5130
 stx $5120
 lda #$3f
 sta $2006
 stx $2006
: lda palette,x
 sta $2007
 inx
 cpx #32
 bne :-
 lda #1
 sta $4015
 ; Stop rendering before the vertical wrap becomes visible in overscan.
 lda #7
 sta $5203
 lda #$80
 sta $5204
 cli
start:
 ldx #$36
 lda #0
: sta $00,x
 dex
 bpl :-
 lda #<spawn
 sta pos
 lda #>spawn
 sta pos+1
refresh:
 lda sx
 sta savedX
 lda sy
 sta savedY
 lda view
 asl
 ora #128
 sta $5114
 clc
 adc #1
 sta $5115
 lda #0
 sta walk
 sta sx
 sta sy
 sta strip
 jsr player
 jsr aim
 lda goalHigh
 sta camHigh
 ; Set sub-tile scroll so a fixed world point stays centered throughout a turn.
 lda tx
 sta xcam
 and #7
 beq :+
 ora #248
: sta sx
 lda xcam
 jsr ceil8
 ldx camHigh
 beq :+
 clc
 adc #32
: sta tx
 lda ty
 sta ycam
 and #7
 sta sy
 lda ycam
 lsr
 lsr
 lsr
 sta ty
 jsr address
 jsr redraw
 jsr dma
 lda nt
 sta $5105
 jsr scroll
 lda #$10
 sta $2001
 jsr attrs
 jmp read
frame:
 jsr player
 jsr track
 jsr draw
 jsr wait
 jsr dma
 jsr patch
 jsr scroll
read:
 jsr fanfare
 lda pad
 sta old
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
 inc timer
 lda pad
 eor old
 and pad
 sta tmp
 and #16
 beq :+
 jmp start
: lda tmp
 and #$20
 beq :+
 ldx view
 cpx #60
 bcc fly
 lda groundView
 jmp orient
fly:
 stx groundView
 lda #60
 cpx #10
 bcc orient
 cpx #50
 bcs orient
 lda #61
 cpx #30
 bcc orient
 lda #62
 jmp orient
: lda pad
 and #$40
 beq motion
 ldx view
 cpx #60
 bcc groundTurn
 lda tmp
 and #$40
 bne aerialStep
 jmp motion
aerialStep:
 lda pad
 and #2
 beq aerialRight
 dex
 cpx #59
 bne turned
 ldx #62
 bne turned
aerialRight:
 inx
 cpx #63
 bcc turned
 ldx #60
 bne turned
groundTurn:
 lda pad
 and #2
 beq clockwise
 dex
 bpl turned
 ldx #59
 bne turned
clockwise:
 inx
 cpx #60
 bcc turned
 ldx #0
turned:
 txa
orient:
 ldx view
 sta view
 lda facing
 clc
 adc directions,x
 sta facing
 lda view
 tax
 sec
 lda facing
 sbc directions,x
 and #31
 sta facing
 jmp refresh
motion:
 lda jump
 beq :+
 dec jump
 jmp running
: bit tmp
 bpl running
 lda #32
 sta jump
 lda #$86
 sta $4000
 lda #$a2
 sta $4001
 lda #$d8
 sta $4002
 lda #8
 sta $4003
running:
 lda walk
 beq :+
 dec walk
 jmp frame
: lda pad
 and #15
 bne :+
 jmp frame
: tax
 lda angles,x
 sta facing
 ldx view
 clc
 adc directions,x
 clc
 adc #2
 and #31
 lsr
 lsr
 tax
 lda delta,x
 sta step
 asl
 lda #0
 bcc :+
 lda #255
: tax
 clc
 lda pos
 adc step
 tay
 txa
 adc pos+1
 cmp #4
 bcs blocked
 ora #>heights
 sta ptr+1
 lda #0
 sta ptr
 lda (ptr),y
 cmp #255
 beq blocked
 sta tmp
 lda pos+1
 ora #>heights
 sta ptr+1
 ldy pos
 lda tmp
 sec
 sbc (ptr),y
 clc
 adc #40
 ldx jump
 beq :+
 cmp #80
 bcs blocked
 bcc take
: cmp #55
 bcs blocked
take:
 lda pos
 sta prev
 clc
 adc step
 sta pos
 lda pos+1
 sta prev+1
 ldx step
 bpl :+
 sbc #0
 jmp :++
: adc #0
: sta pos+1
 inc phase
 inc gait
 lda #7
 sta walk
 jsr collect
blocked:
 jmp frame
; Clockwise from down. Screen right corresponds to world angle 8 at view zero.
angles: .byte 0,8,24,0,0,4,28,0,16,12,20,16,0,0,0,0
delta: .byte 32,33,1,225,224,223,255,31
collect:
 ldx #6
: lda spotlo,x
 cmp pos
 bne skip
 lda spothi,x
 cmp pos+1
 bne skip
 lda bits,x
 and found
 bne skip
 lda found
 ora bits,x
 sta found
 lda #$89
 sta $4000
 lda #0
 sta $4001
 lda notes,x
 sta $4002
 lda #$18
 sta $4003
skip:
 dex
 bpl :-
 rts
notes: .byte 169,142,126,106,95,84,71
bits: .byte 1,2,4,8,16,32,64
dma:
 lda #0
 sta $2003
 lda #2
 sta $4014
 ; Sprite poses live in the upper 256 KiB. Restore the low quadrant
 ; immediately for the MMC5 extended background attributes.
 lda #1
 sta $5130
 lda pose
 sta $5121
 sta $3a
 lda #0
 sta $5130
 rts
scroll:
 lda view
 sta $39
 ; Record the last origin submitted to the PPU for frame verification.
 lda camHigh
 sta $36
 lda xcam
 sta $30
 lda ycam
 sta $31
 lda #0
 sta $2000
 lda sx
 sta $2005
 lda sy
 sta $2005
 rts
wait:
 bit $2002
 bpl wait
 rts
; Keep sprite fetches enabled so the MMC5 line counter resets each frame.
; Switch background visibility during hblank on either side of the playfield.
irq:
 pha
 lda $5204
 bpl irqDone
 lda $37
 bne lower
 lda #231
 sta $5203
 inc $37
 lda #$18
 bne sync
lower:
 lda #7
 sta $5203
 dec $37
 inc $38
 lda #$10
sync:
 .repeat 26
 nop
 .endrepeat
 sta $2001
irqDone:
 pla
 rti
.segment "VECTORS"
.word irq,reset,irq
.segment "FIXED"
fanfare:
 lda found
 cmp #127
 bne silent
 lda effect
 cmp #64
 bcs silent
 inc effect
 and #7
 bne silent
 lda effect
 lsr
 lsr
 lsr
 tax
 lda #$8a
 sta $4000
 lda #0
 sta $4001
 lda tune,x
 sta $4002
 lda #$18
 sta $4003
silent:
 rts
tune: .byte 169,134,112,84,112,84,67,56

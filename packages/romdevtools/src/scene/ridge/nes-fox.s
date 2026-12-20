; Fox Hollow. Persistent RAM survives a world transition. Slot zero is home.
.segment "AUX"
season=$40
hearts=$41
ending=$42
score=$43
tens=$44
bat=$45
health=$47
cooldown=$48
pace=$49
deltaCell=$4a
beat=$4b
candidate=$4c
remaining=$50
turn=$51
newGame:
 ldx #$11
 lda #0
: sta season,x
 dex
 bpl :-
 lda #3
 sta hearts
 lda #7
 sta $4015
 lda #0
 sta $4005
 rts

; Spring in the east, autumn in the west, moonlit marsh in the south.
worldInit:
 ldx season
 lda masks,x
 sta found
 lda #1
 sta health
 lda #165
 sta cooldown
 lda #0
 sta pace
 lda #<spawn+4
 sta bat
 lda #>spawn
 sta bat+1
 jsr wait
 lda #$3f
 sta $2006
 lda #0
 sta $2006
 lda season
 asl
 asl
 asl
 asl
 tay
 ldx #16
: lda shades,y
 sta $2007
 iny
 dex
 bne :-
 lda #0
 sta $2006
 sta $2006
 rts
masks: .byte $7c,$73,$0f
shades:
.byte $09,$09,$1a,$2a, $0f,$1a,$2a,$39, $0f,$11,$21,$31, $0f,$2a,$2c,$21
.byte $07,$07,$17,$28, $0f,$17,$28,$38, $0f,$02,$12,$22, $0f,$28,$32,$12
.byte $01,$01,$13,$23, $0f,$13,$23,$34, $0f,$0c,$1c,$2c, $0f,$23,$31,$1c
pickup:
 lda found
 sta remaining
 jsr collect
 lda found
 cmp remaining
 beq :+
 jsr point
 lda found
 cmp #127
 bne :+
 lda season
 cmp #2
 bne :+
 lda #3
 sta health
 lda #<spawn
 sta bat
 lda #>spawn
 sta bat+1
 lda #20
 sta cooldown
: rts
point:
 inc score
 lda score
 cmp #10
 bcc :+
 inc tens
 lda #0
 sta score
: rts

hollowTick:
 lda tmp
 pha
 jsr bats
 pla
 sta tmp
 lda found
 cmp #127
 bne notHome
 lda season
 cmp #2
 bne :+
 lda health
 bne notHome
: lda pos
 cmp #<spawn
 bne notHome
 lda pos+1
 cmp #>spawn
 bne notHome
 lda walk
 bne notHome
 lda season
 cmp #2
 bne advance
 sta ending
 lda #0
 sta jump
 sta beat
 rts
advance:
 inc season
 pla
 pla
 jmp newWorld
notHome:
 rts

; A bat pursues one axis at a time. Alternate priority around obstacles.
bats:
 lda cooldown
 beq :+
 dec cooldown
: lda health
 bne :+
 rts
: inc pace
 ldx season
 lda pace
 cmp delay,x
 bcc contact
 lda #0
 sta pace
 inc turn
 lda turn
 and #1
 tax
 stx remaining
 jsr pursue
 bcc contact
 lda remaining
 eor #1
 tax
 jsr pursue
contact:
 lda cooldown
 bne safe
 jsr nearby
 bcs safe
 lda jump
 beq hurt
 cmp #29
 bcs safe
 dec health
 jsr point
 lda #40
 sta cooldown
 lda #$89
 sta $4000
 lda #$52
 sta $4002
 lda #$10
 sta $4003
safe:
 rts
hurt:
 lda #$8a
 sta $4000
 lda #$ee
 sta $4002
 lda #$12
 sta $4003
 lda #120
 sta cooldown
 dec hearts
 bne safe
 lda #0
 sta jump
 inc ending
 rts
delay: .byte 28,23,18
nearby:
 ; Fold the nine relative offsets (-33..-31, -1..1, 31..33) into three columns.
 lda pos
 sec
 sbc bat
 sta deltaCell
 lda pos+1
 sbc bat+1
 tay
 lda deltaCell
 clc
 adc #33
 bcc :+
 iny
: cpy #0
 bne farBat
 cmp #67
 bcs farBat
 and #31
 cmp #3
 rts
farBat:
 sec
 rts
pursue:
 lda pos
 and axis,x
 sta tmp
 lda bat
 and axis,x
 cpx #1
 bne :+
 ldy bat+1
 cpy pos+1
 bne toward
: cmp tmp
 bne toward
 sec
 rts
toward:
 bcc :+
 inx
 inx
: lda bat
 clc
 adc stepLo,x
 tay
 lda bat+1
 adc stepHi,x
 cmp #4
 bcs noStep
 sta candidate
 ora #>heights
 sta ptr+1
 lda #0
 sta ptr
 lda (ptr),y
 cmp #255
 beq noStep
 sty bat
 lda candidate
 sta bat+1
 clc
 rts
noStep:
 sec
 rts
axis: .byte 31,224
stepLo: .byte 1,32,255,224
stepHi: .byte 0,0,255,255

; Pulse 2 answers the triangle bass. Pulse 1 is reserved for actions.
song:
 lda ending
 cmp #2
 bne :+
 jsr fanfare
: inc beat
 lda beat
 and #15
 bne quiet
 lda beat
 lsr
 lsr
 lsr
 lsr
 tax
 lda ending
 beq :+
 lda #$30
 sta $4004
 lda #0
 sta $4008
 rts
: lda #$85
 sta $4004
 lda line,x
 clc
 adc season
 tay
 lda pitch,y
 sta $4006
 lda octave,y
 sta $4007
 txa
 and #1
 bne quiet
 lda #$90
 sta $4008
 lda bass,x
 sta $400a
 lda #$09
 sta $400b
quiet:
 rts
line: .byte 3,5,7,4,2,4,5,7,3,2,0,2,4,2,1,2
pitch: .byte 171,124,82,29,253,225,213,189,169,142
octave: .byte 25,25,25,25,24,24,24,24,24,24
bass: .byte 172,0,83,0,124,0,44,0,172,0,83,0,124,0,124,0

; OAM after 30 guards and 18 fox sprites: four keys or a five-letter
; banner, two bat halves, shadow/ripples and five HUD sprites.
; The crown uses the fifth banner slot only while playing.
hollowDraw:
 lda ending
 beq playing
 tax
 ldy #0
 cpx #2
 bne :+
 ldy #5
: ldx #0
: lda #58
 sta $2c0,x
 lda banner,y
 sta $2c1,x
 lda #1
 sta $2c2,x
 txa
 asl
 clc
 adc #108
 sta $2c3,x
 iny
 inx
 inx
 inx
 inx
 cpx #20
 bne :-
 jmp stats
banner: .byte 49,51,52,49,50,35,46,47,48,35 ; RETRY / *WON*
playing:
 lda #0
 sta obj
keyLoop:
 ldx obj
 lda bits,x
 and found
 bne nextKey
 ldy spotlo,x
 lda spothi,x
 jsr marker
 bcs nextKey
 lda #29
 sta $2c1,x
 lda #1
 sta $2c2,x
nextKey:
 inc obj
 lda obj
 cmp #7
 bne keyLoop
 lda found
 cmp #127
 bne monster
 lda season
 cmp #2
 bne gate
 lda health
 bne monster
gate:
 ldy #<spawn
 lda #>spawn
 jsr project
 jsr limit
 ldx #0
 lda #33
 ldy #3
 jsr pair
 lda py
 clc
 adc #8
 sta py
 ldx #8
 lda #34
 ldy #3
 jsr pair
monster:
 lda health
 beq stats
 ldy bat
 lda bat+1
 jsr project
 jsr screen
 bcs stats
 lda px
 cmp #10
 bcc stats
 cmp #246
 bcs stats
 lda py
 cmp #19
 bcc stats
 sec
 sbc #14
 sta py
 lda found
 cmp #127
 bne flap
 lda season
 cmp #2
 bne flap
 ldx #20
 ldy #1
 lda #32
 jsr pair
 lda py
 sec
 sbc #8
 sta $2d0
 lda #35
 sta $2d1
 lda #1
 sta $2d2
 lda px
 sec
 sbc #4
 sta $2d3
 jmp stats
flap:
 lda timer
 lsr
 lsr
 lsr
 and #1
 clc
 adc #30
 ldx #20
 ldy #0
 jsr pair
stats:
 ldx #16
: lda #12
 sta $2ec,x
 lda #1
 sta $2ee,x
 lda hudX,x
 sta $2ef,x
 dex
 dex
 dex
 dex
 bpl :-
 lda #28
 sta $2ed
 lda cooldown
 beq :+
 and #8
 beq :+
 lda #0
 sta $2ee
: lda hearts
 clc
 adc #36
 sta $2f1
 lda season
 adc #37
 sta $2f5
 lda tens
 adc #36
 sta $2f9
 lda score
 adc #36
 sta $2fd
 rts
hudX: .byte 15,0,0,0,24,0,0,0,124,0,0,0,222,0,0,0,230
pair:
 sta $2c1,x
 sta $2c5,x
 tya
 sta $2c2,x
 ora #64
 sta $2c6,x
 lda py
 sta $2c0,x
 sta $2c4,x
 lda px
 sta $2c7,x
 sec
 sbc #8
 sta $2c3,x
 rts
marker:
 jsr project
 lda clip
 bne covered
 jsr limit
 lda obj
 and #3
 tax
 lda lanes,x
 tax
 lda py
 sta $2c0,x
 lda px
 sec
 sbc #4
 sta $2c3,x
 clc
 rts
covered:
 sec
 rts
lanes: .byte 0,4,8,12
; A key at the edge of the display acts as a compass.
limit:
 lda px
 sec
 sbc xcam
 tax
 lda px+1
 sbc camHigh
 bmi westEdge
 bne eastEdge
 cpx #236
 bcs eastEdge
 cpx #18
 bcs :+
westEdge:
 ldx #18
 bne :+
eastEdge:
 ldx #236
: stx px
 lda py
 sec
 sbc ycam
 tax
 lda py+1
 sbc #0
 bmi topEdge
 bne bottomEdge
 cpx #228
 bcs bottomEdge
 cpx #42
 bcs :+
topEdge:
 ldx #42
 bne :+
bottomEdge:
 ldx #228
: txa
 sec
 sbc #15
 sta py
 rts

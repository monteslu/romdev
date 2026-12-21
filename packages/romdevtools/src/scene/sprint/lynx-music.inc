; Mikey follows the vertical timer independently of the cartridge reader.
; Configure counters once. Only reload values and volume envelopes change
; during play, so the timers never restart in the middle of a Suzy blit.
initAudio:
 stz $fd50
 ldx #24
: lda #$80
 sta $fd21,x
 lda #105
 sta $fd24,x
 lda #$18
 sta $fd25,x
 txa
 sec
 sbc #8
 tax
 bpl :-
 lda #$19
 sta $fd2d
 rts
music:
 lda beat
 bne @tail
 ldx song
 lda lead,x
 beq @rest
 sta $fd24
 lda #41
 sta $fd20
@rest:
 lda harp,x
 sta $fd34
 lda #21
 sta $fd30
 txa
 and #3
 bne :+
 txa
 lsr
 lsr
 tax
 lda bass,x
 sta $fd2c
 lda #36
 sta $fd28
: inc song
 lda song
 and #63
 sta song
 lda #14
 sta beat
@tail:
 dec beat
 lda $fd20
 cmp #3
 bcc :+
 sec
 sbc #3
 sta $fd20
: lda $fd30
 beq :+
 dec
 sta $fd30
: lda tick
 and #1
 beq :+
 lda $fd28
 beq :+
 dec
 sta $fd28
: ldx cue
 beq @quiet
 dec cue
 lda chime,x
 sta $fd3c
 txa
 asl
 sta $fd38
 rts
@quiet:
 stz $fd38
 rts
chime: .byte 0,95,92,88,84,80,76,74,72,71,70,69,68,79,79,79,79,79,95,95,95,95,95
.byte 62,62,62,62,62,62,62,62,62,62,79,79,79,79,79,79,94,94,94,94,94,105,105,105,105,105
bass: .byte 158,188,211,141,158,188,211,141,178,211,158,141,188,211,141,158
lead:
.byte 105,0,94,79,0,94,105,125,141,0,125,105,118,0,141,0
.byte 105,0,94,79,70,79,94,105,125,105,118,141,158,0,0,0
.byte 94,79,70,0,79,94,105,125,105,0,79,105,94,118,141,0
.byte 125,0,105,94,105,125,141,0,118,0,94,118,105,0,0,0
harp:
.repeat 2
.byte 158,125,105,125,188,158,125,158,211,158,125,158,141,118,94,118
.endrepeat
.byte 178,141,118,141,211,158,125,158,158,125,105,125,141,118,94,118
.byte 188,158,125,158,211,158,125,158,141,118,94,118,158,125,105,125

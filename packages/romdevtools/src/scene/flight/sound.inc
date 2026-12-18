; Slipstream. 16 bars in E minor at ~139 bpm. The NTSC APU ticks at
; display rate even when the renderer spends multiple frames on a view.
; Call soundFx with A=1..6. All calls can change A/X/Y and flags.
sfStep   = $70
sfTick   = $71
sfCue    = $72
sfLen    = $73
sfMute   = $74
sfBase   = $75
sfChord  = $76
sfTemp   = $77
soundInit:
 lda #$40
 sta $4017
 lda #$0f
 sta $4015
 lda #$08
 sta $4001
 sta $4005
 lda #$30
 sta $4000
 sta $4004
 sta $400c
 lda #$80
 sta $4008
 lda #0
 sta sfStep
 sta sfTick
 sta sfCue
 sta sfLen
 sta sfMute
 rts

soundFx:
 tax
 lda sfLen
 beq @accept
 cpx sfCue
 beq @same
 lda sfPriority,x
 ldy sfCue
 cmp sfPriority,y
 bcc @done
 bcs @accept
@same:
 cpx #3
 beq @done
@accept:
 stx sfCue
 lda sfDur,x
 sta sfLen
@done:
 rts
sfDur: .byte 0,6,11,20,36,48,12
sfPriority: .byte 0,1,2,3,5,6,2

soundFrame:
 ldx sfTick
 bne @envelopes
 ; One step per eighth note. Silence and held notes use separate tokens.
 ldy sfStep
 lda sfTheme,y
 cmp #255
 beq @harmony
 sta sfMute
 beq @harmony
 tax
 lda sfLo-32,x
 sta $4002
 lda sfHi-32,x
 ora #8
 sta $4003
@harmony:
 tya
 lsr
 lsr
 lsr
 tax
 lda sfProgress,x
 sta sfChord
 tya
 and #7
 tay
 lda sfChord
 clc
 adc sfPicking,y
 tax
 lda sfVoicing,x
 sta sfBase
 lda sfChord
 tax
 lda sfVoicing,x
 clc
 adc sfBounce,y
 tax
 lda sfLo-32,x
 sta $400a
 lda sfHi-32,x
 ora #8
 sta $400b
 lda #$ff
 sta $4008
 lda sfKit,y
 sta sfTemp
 inc sfStep
 lda sfStep
 and #127
 sta sfStep
 ldx #0
@envelopes:
 lda sfMute
 beq @rest
 lda sfLead,x
 bne @pulse
@rest:
 lda #$b0
@pulse:
 sta $4000
 cpx #10
 bne :+
 lda #$80
 sta $4008
:
 ; The noise channel alternates between the kit, cannons and explosions.
 ldy sfCue
 cpy #1
 beq @shot
 cpy #2
 beq @hit
 cpy #4
 beq @hit
 lda sfTemp
 sta $400e
 lda sfDrums,x
 jmp @noise
@shot:
 lda #13
 sec
 sbc sfLen
 sta $400e
 lda sfLen
 ora #$30
 jmp @noise
@hit:
 lda sfLen
 lsr
 lsr
 and #3
 ora #12
 sta $400e
 lda sfLen
 cpy #4
 bne :+
 lsr
 lsr
 clc
 adc #1
: ora #$30
@noise:
 sta $400c
 lda #8
 sta $400f
 ; Bright, short pickup tones take over pulse 2, leaving the lead intact.
 cpy #3
 beq @fuel
 cpy #5
 beq @clear
 cpy #6
 beq @warning
 lda sfPluck,x
 sta $4004
 cpx #0
 bne @advance
 ldx sfBase
 jmp @pitch
@fuel:
 lda sfLen
 sec
 sbc #1
 lsr
 lsr
 tay
 ldx sfRefill,y
 jmp @tone
@clear:
 lda sfLen
 sec
 sbc #1
 lsr
 lsr
 lsr
 tay
 ldx sfFlag,y
 jmp @tone
@warning:
 ldx #57
@tone:
 lda #$76
 sta $4004
@pitch:
 lda sfLo-32,x
 sta $4006
 lda sfHi-32,x
 ora #8
 sta $4007
@advance:
 lda sfLen
 beq :+
 dec sfLen
 bne :+
 lda #0
 sta sfCue
: inc sfTick
 lda sfTick
 cmp #13
 bcc :+
 lda #0
 sta sfTick
: rts
sfLead: .byte $77,$79,$78,$77,$76,$76,$75,$75,$74,$74,$73,$73,$72
sfPluck: .byte $b4,$b5,$b4,$b4,$b3,$b3,$b2,$b2,$b2,$b1,$b1,$b0,$b0
sfDrums: .byte $35,$33,$32,$31,$31,$30,$30,$30,$30,$30,$30,$30,$30
sfKit: .byte 13,4,10,5,13,12,10,4
sfRefill: .byte 76,71,67,64,59
sfFlag: .byte 76,74,71,67,64,59
sfPicking: .byte 1,2,3,2,1,3,2,3
sfBounce: .byte 0,12,7,12,0,0,7,12
sfVoicing:
 .byte 52,55,59,64 ; Em
 .byte 48,55,60,64 ; C
 .byte 43,55,59,62 ; G
 .byte 50,57,62,66 ; D
 .byte 45,57,60,64 ; Am
 .byte 47,54,59,63 ; B
sfProgress: .byte 0,4,8,12,0,4,16,20,4,12,0,8,16,4,20,0
sfTheme:
 .byte 64,0,67,71,255,69,67,64
 .byte 60,64,67,255,0,64,62,60
 .byte 59,0,62,67,71,255,69,67
 .byte 66,255,62,0,64,66,69,0
 .byte 67,71,76,255,74,71,67,0
 .byte 64,67,72,71,255,67,64,62
 .byte 60,64,69,0,72,71,69,64
 .byte 63,255,66,69,71,255,0,63
 .byte 64,67,72,255,71,67,64,0
 .byte 66,69,74,255,72,69,66,62
 .byte 64,255,71,0,76,74,71,67
 .byte 62,67,71,255,0,69,67,62
 .byte 60,64,69,72,255,71,69,0
 .byte 67,255,64,60,64,67,72,0
 .byte 71,69,66,63,59,63,66,69
 .byte 67,64,59,55,64,255,0,0
; NTSC pulse periods for MIDI 43..76. Triangle plays one octave down.
sfLo:
 .byte 106,241,127,19,173,77,243,157,76,0,184,116,52,248,191,137,86,38,249,206,166,128,92,58,26,251,223,196,171,147,124,103,82,63,45,28,12,253,239,225,213,201,189,179,169
sfHi:
 .byte 8,7,7,7,6,6,5,5,5,5,4,4,4,3,3,3,3,3,2,2,2,2,2,2,2,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0

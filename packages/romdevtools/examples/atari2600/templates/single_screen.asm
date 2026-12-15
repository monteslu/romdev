; ── single_screen.asm - Atari 2600 dodge-the-falling-pixels scaffold ──
;
; Player sprite at the bottom of the screen, falling "rocks" (use
; missile M0) from the top. Joystick port A moves left/right. Goal:
; avoid the rocks.
;
; Demonstrates per-frame missile re-positioning (the rock) + boundary
; logic + simple "score counter" stored in zero page (rendered as
; foreground colour change - bright = high score).
;
; Why missiles for rocks? 2600's P0 is already the player; M0 (missile
; 0) is a 1-bit-wide 1-8-pixel-wide alternative graphics object that
; shares P0's colour. Perfect for small enemies / projectiles.

  processor 6502
  org $F000

INTIM    = $284
TIM64T   = $296

VSYNC    = $00
VBLANK   = $01
WSYNC    = $02
COLUP0   = $06
COLUBK   = $09
RESP0    = $10
RESM0    = $12
GRP0     = $1B
ENAM0    = $1D
HMP0     = $20
HMM0     = $22
HMOVE    = $2A
SWCHA    = $280
NUSIZ0   = $04
; TIA audio
AUDC0    = $15
AUDF0    = $17
AUDV0    = $19

; Zero page
P_X      = $80
P_Y      = $81
ROCK_X   = $82
ROCK_Y   = $83
FRAME    = $84
SCORE    = $85          ; survive-frames / 60
SFX_LEFT = $86          ; frames remaining on active sfx

START:
  SEI
  CLD
  LDX #$FF
  TXS
  LDA #0
.clr:
  STA $00,X
  DEX
  BNE .clr

  LDA #80
  STA P_X
  LDA #18                ; near bottom
  STA P_Y
  LDA #40
  STA ROCK_X
  LDA #176
  STA ROCK_Y
  LDA #$80               ; blue bg
  STA COLUBK
  LDA #$0F               ; white
  STA COLUP0
  LDA #$20               ; 4-pixel-wide missile
  STA NUSIZ0

  ; Boot chime - confirms TIA audio is wired.
  LDA #$04
  STA AUDC0
  LDA #$0C
  STA AUDF0
  LDA #$0F
  STA AUDV0
  LDA #20
  STA SFX_LEFT

MAIN:
  INC FRAME

  ; VSYNC
  LDA #2
  STA VSYNC
  STA WSYNC
  STA WSYNC
  STA WSYNC
  LDA #0
  STA VSYNC
  ; Run input, audio and positioning inside the 37-line blank.
  LDA #43
  STA TIM64T

  ; VBLANK 37
  LDA #2
  STA VBLANK

  LDA SWCHA
  AND #$80
  BNE .nr
  LDA P_X
  CMP #146
  BCS .nr
  INC P_X
  INC P_X
.nr:
  LDA SWCHA
  AND #$40
  BNE .nl
  LDA P_X
  CMP #8
  BCC .nl
  DEC P_X
  DEC P_X
.nl:
  ; CXM0P bit 6 latches a hit on our own player. A hit resets the streak.
  BIT $30
  BVC .fall
  LDA #0
  STA SCORE
  LDA #8
  STA AUDC0
  LDA #22
  STA AUDF0
  LDA #10
  STA AUDV0
  STA SFX_LEFT
  JMP .resetRock
.fall:
  DEC ROCK_Y
  LDA ROCK_Y
  CMP #6
  BCS .norock_reset
  INC SCORE
  JSR chime
.resetRock:
  LDA #176
  STA ROCK_Y
  LDA FRAME
  AND #$7F
  CLC
  ADC #$10
  STA ROCK_X
.norock_reset:
  STA $2C               ; CXCLR
  LDA SCORE
  AND #7
  ASL
  ORA #$3A
  STA COLUP0

  ; sfx_update: tick countdown, silence on zero.
  LDA SFX_LEFT
  BEQ .sfx_done
  DEC SFX_LEFT
  BNE .sfx_done
  LDA #0
  STA AUDV0
.sfx_done:

  ; Each subtraction takes five CPU cycles (15 colour clocks).
  ; The signed remainder supplies the fine-motion nibble.
  LDA P_X
  STA WSYNC
  SEC
.posP0:
  SBC #15
  BCS .posP0
  EOR #7
  ASL
  ASL
  ASL
  ASL
  STA RESP0
  STA HMP0
  LDA ROCK_X
  STA WSYNC
  SEC
.posM0:
  SBC #15
  BCS .posM0
  EOR #7
  ASL
  ASL
  ASL
  ASL
  STA RESM0
  STA HMM0
  STA WSYNC
  STA HMOVE

  LDA FRAME
  AND #15
  BNE .decay
  LDA FRAME
  LSR
  LSR
  LSR
  LSR
  TAX
  LDA Scale,X
  STA $18               ; AUDF1
  LDA #4
  STA $16               ; AUDC1
  STA $1A               ; AUDV1
.decay:
  CMP #7
  BNE .noMute
  LDA #0
  STA $1A
.noMute:
  ; Synchronize even if the logic took different branches.
.waitBlank:
  LDA INTIM
  BNE .waitBlank
  STA WSYNC
  LDA #0
  STA VBLANK

  ; Visible 192
  LDY #192
.draw:
  STA WSYNC
  ; Player: 8 rows around P_Y
  TYA
  SEC
  SBC P_Y
  CMP #8
  BCS .p_blank
  TAX
  LDA SPRITE,X
  STA GRP0
  JMP .p_done
.p_blank:
  LDA #0
  STA GRP0
.p_done:
  ; Rock: enable missile for the 2 lines around ROCK_Y
  TYA
  SEC
  SBC ROCK_Y
  CMP #6
  BCS .m_blank
  LDA #2
  STA ENAM0
  JMP .m_done
.m_blank:
  LDA #0
  STA ENAM0
.m_done:
  DEY
  BNE .draw

  ; Overscan 30
  LDA #2
  STA VBLANK
  LDX #30
.os:
  STA WSYNC
  DEX
  BNE .os

  JMP MAIN

chime:
  LDA #4
  STA AUDC0
  LDA #9
  STA AUDF0
  LDA #6
  STA AUDV0
  STA SFX_LEFT
  RTS
SPRITE:
  .byte %11000011
  .byte %11111111
  .byte %11111111
  .byte %01111110
  .byte %01100110
  .byte %00111100
  .byte %00011000
  .byte %00011000

 ; Voice 1 plays a short muted pulse between effects.
Scale:
  .byte 20,15,12,15,10,15,12,15,23,19,15,19,12,19,15,19
  org $FFFA
  .word START
  .word START
  .word START

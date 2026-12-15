; ── Hello, Atari 2600 ──────────────────────────────────────────────
; A complete 4 KB cart: blue background, single player sprite at center,
; standard NTSC frame timing (3 vsync + 37 vblank + 192 visible + 30
; overscan). Read joystick to move the sprite.
;
; Build: build({ output: "rom",  platform: "atari2600", source: <this file> })

  processor 6502
  org $F000

INTIM    = $284
TIM64T   = $296

; ── TIA register equates ───────────────────────────────────────────
VSYNC    = $00
VBLANK   = $01
WSYNC    = $02
COLUP0   = $06
COLUBK   = $09
PF1      = $0E
RESP0    = $10
GRP0     = $1B
HMOVE    = $2A
HMP0     = $20
SWCHA    = $280
INPT4    = $0C
; ── TIA audio ────────────────────────────────────────────────
AUDC0    = $15      ; channel 0 waveform/distortion (0..15)
AUDF0    = $17      ; channel 0 frequency divider (0..31)
AUDV0    = $19      ; channel 0 volume (0..15)

; ── Zero-page state ────────────────────────────────────────────────
P_X      = $80      ; player X (column 0-159)
P_Y      = $81      ; player top scanline (0-191)
FRAME    = $82      ; frame counter
SFX_LEFT = $83      ; frames remaining on the active sfx (0 = silent)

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
  LDA #90
  STA P_Y
  LDA #$80       ; blue background
  STA COLUBK
  LDA #$0F       ; white player
  STA COLUP0

  ; ── Boot chime (~250 ms) so it's obvious audio is wired ─────────
  ; AUDC0 = $04 = pure tone. AUDF0 = $0C = mid pitch. AUDV0 = $0F = max.
  ; SFX_LEFT counts frames; sfx_update (in VBLANK) silences when 0.
  LDA #$04
  STA AUDC0
  LDA #$0C
  STA AUDF0
  LDA #$0F
  STA AUDV0
  LDA #15
  STA SFX_LEFT

MAIN:
  INC FRAME

  ; ── VSYNC (3 lines) ────────────────────────────────────────────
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

  ; ── VBLANK (37 lines) - game logic here ───────────────────────
  LDA #2
  STA VBLANK

  ; Y counts down as the beam travels down the screen.
  LDA SWCHA
  AND #$80
  BNE .nr
  LDA P_X
  CMP #148
  BCS .nr
  INC P_X
.nr:
  LDA SWCHA
  AND #$40
  BNE .nl
  LDA P_X
  CMP #8
  BCC .nl
  DEC P_X
.nl:
  LDA SWCHA
  AND #$20
  BNE .nd
  LDA P_Y
  CMP #10
  BCC .nd
  DEC P_Y
.nd:
  LDA SWCHA
  AND #$10
  BNE .nu
  LDA P_Y
  CMP #176
  BCS .nu
  INC P_Y
.nu:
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
  STA WSYNC
  STA HMOVE

  ; ── Fire button click (INPT4 bit 7 = joy 1 button, active LOW) ──
  LDA INPT4
  BMI .no_fire        ; bit 7 set = released
  LDA FRAME
  AND #15
  BNE .no_fire
  LDA #$04
  STA AUDC0
  LDA #$06          ; higher pitch than boot
  STA AUDF0
  LDA #$0F
  STA AUDV0
  LDA #4
  STA SFX_LEFT
.no_fire:

  ; ── sfx_update: decrement SFX_LEFT, silence on zero ─────────────
  LDA SFX_LEFT
  BEQ .sfx_done
  DEC SFX_LEFT
  BNE .sfx_done
  LDA #0
  STA AUDV0
.sfx_done:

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

  ; ── Visible (192 lines) ─────────────────────────────────────────
  LDX #192
.draw:
  STA WSYNC
  ; Four softly shaded bands, with the horizon at mid-screen.
  TXA
  LSR
  LSR
  LSR
  LSR
  TAY
  LDA Sky,Y
  STA COLUBK
  TXA
  SEC
  SBC P_Y
  CMP #8
  BCS .blank
  TAY
  LDA SPRITE,Y
  STA GRP0
  JMP .next
.blank:
  LDA #0
  STA GRP0
.next:
  DEX
  BNE .draw

  ; ── Overscan (30 lines) ─────────────────────────────────────────
  LDA #2
  STA VBLANK
  LDX #30
.os:
  STA WSYNC
  DEX
  BNE .os

  JMP MAIN

  ; ── Sprite shape (8 rows × 1 byte each) ─────────────────────────
Sky:
  .byte $80,$82,$84,$86,$88,$68,$66,$64,$62,$60,$70,$80,$80
SPRITE:
  .byte %01100110
  .byte %00100100
  .byte %01111110
  .byte %10111101
  .byte %01111110
  .byte %01011010
  .byte %01111110
  .byte %00111100

  ; ── Vector table ────────────────────────────────────────────────
 ; Voice 1 plays a short muted pulse between effects.
Scale:
  .byte 23,19,15,12,15,19,23,19,20,17,13,10,13,17,20,17
  org $FFFA
  .word START
  .word START
  .word START

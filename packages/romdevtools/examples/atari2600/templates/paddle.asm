; ── paddle.asm - Atari 2600 paddle-and-ball scaffold ────────────────
;
; Two paddles (player 0 = left, player 1 = right), one ball (BL),
; symmetric playfield with top + bottom walls. Joystick port A up/down
; moves the left paddle; the right paddle does simple AI (chases ball Y).
;
; 2600 architecture refresher:
;   - No frame buffer. Every scanline you write TIA registers describing
;     what THAT line looks like, then STA WSYNC to advance.
;   - 5 graphics objects: P0, P1, M0, M1, BL (+ PF tiles via PF0/1/2).
;   - "Race the beam": the CPU has ~76 cycles between WSYNCs.
;
; This scaffold uses:
;   P0  → left paddle  (18-pixel-tall vertical bar)
;   P1  → right paddle (18-pixel-tall vertical bar)
;   BL  → 2-pixel-wide ball
;   PF0 → top + bottom playfield walls (drawn for the top + bottom rows)

  processor 6502
  org $F000

INTIM    = $284
TIM64T   = $296

VSYNC    = $00
VBLANK   = $01
WSYNC    = $02
COLUP0   = $06
COLUP1   = $07
COLUPF   = $08
COLUBK   = $09
PF0      = $0D
PF1      = $0E
PF2      = $0F
RESP0    = $10
RESP1    = $11
RESBL    = $14
GRP0     = $1B
GRP1     = $1C
ENABL    = $1F
HMP0     = $20
HMP1     = $21
HMBL     = $24
HMOVE    = $2A
CTRLPF   = $0A
SWCHA    = $280
; ── TIA audio ────────────────────────────────────────────────
AUDC0    = $15
AUDF0    = $17
AUDV0    = $19

; ── Zero-page state ──────────────────────────────────────────────────
P0_Y     = $80        ; left paddle top scanline (16..168)
P1_Y     = $81        ; right paddle top scanline
BALL_X   = $82        ; ball horizontal (TIA pixel 0..159)
BALL_Y   = $83        ; ball vertical (scanline)
BALL_DX  = $84        ; +1 or -1
BALL_DY  = $85        ; +1 or -1
FRAME    = $86
SFX_LEFT = $87        ; frames remaining on active sfx (0 = silent)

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

  LDA #88
  STA P0_Y
  STA P1_Y
  LDA #80
  STA BALL_X
  LDA #90
  STA BALL_Y
  LDA #1
  STA BALL_DX
  STA BALL_DY

  ; Boot chime - confirms TIA audio is wired.
  LDA #$04
  STA AUDC0
  LDA #$0C
  STA AUDF0
  LDA #$0F
  STA AUDV0
  LDA #20
  STA SFX_LEFT

  LDA #$80           ; blue background
  STA COLUBK
  LDA #$9E
  STA COLUP0
  LDA #$4E
  STA COLUP1
  LDA #$1E           ; gold
  STA COLUPF
  LDA #$15           ; 2px ball, reflect and priority
  STA CTRLPF

MAIN:
  INC FRAME

  ; ── VSYNC ─────────────────────────────────────────────────────────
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

  ; ── VBLANK (37 lines) - game logic ────────────────────────────────
  LDA #2
  STA VBLANK
  ; Move left paddle from joystick (every 2 frames to throttle).
  ; Beam Y increases upwards. Centre the CPU paddle on the ball,
  ; skipping every fourth frame to make steep returns beatable.
  LDA SWCHA
  AND #$10
  BNE .notUp
  LDA P0_Y
  CMP #162
  BCS .notUp
  INC P0_Y
  INC P0_Y
.notUp:
  LDA SWCHA
  AND #$20
  BNE .notDown
  LDA P0_Y
  CMP #10
  BCC .notDown
  DEC P0_Y
  DEC P0_Y
.notDown:
  LDA FRAME
  AND #3
  BEQ .cpuDone
  LDA BALL_Y
  SEC
  SBC #8
  CMP P1_Y
  BEQ .cpuDone
  BCC .cpuDown
  INC P1_Y
  JMP .cpuDone
.cpuDown:
  DEC P1_Y
.cpuDone:

  ; Move ball
  LDA BALL_DX
  CLC
  ADC BALL_X
  STA BALL_X
  LDA BALL_DY
  CLC
  ADC BALL_Y
  STA BALL_Y

  ; Bounce off top/bottom - short blip on each bounce.
  LDA BALL_Y
  CMP #20
  BCS .nb_top
  LDA #1
  STA BALL_DY
  JSR sfx_wall
.nb_top:
  LDA BALL_Y
  CMP #180
  BCC .nb_bot
  LDA #$FF              ; -1
  STA BALL_DY
  JSR sfx_wall
.nb_bot:
  ; Hit windows match the 18-line paddles. Direction gate prevents
  ; rebounding twice while the ball still overlaps the paddle.
  LDA BALL_DX
  BPL .rightHit
  LDA BALL_X
  CMP #21
  BNE .miss
  LDA BALL_Y
  SEC
  SBC P0_Y
  CMP #18
  BCS .miss
  LDA #1
  STA BALL_DX
  JSR sfx_wall
  JMP .miss
.rightHit:
  LDA BALL_X
  CMP #136
  BNE .miss
  LDA BALL_Y
  SEC
  SBC P1_Y
  CMP #18
  BCS .miss
  LDA #$FF
  STA BALL_DX
  JSR sfx_wall
.miss:
  ; Bounce off left/right (and respawn near centre on miss) - pew on miss.
  LDA BALL_X
  CMP #4
  BCS .nb_l
  LDA #1
  STA BALL_DX
  LDA #80
  STA BALL_X
  JSR sfx_score
.nb_l:
  LDA BALL_X
  CMP #156
  BCC .nb_r
  LDA #$FF
  STA BALL_DX
  LDA #80
  STA BALL_X
  JSR sfx_score
.nb_r:

  ; sfx_update: tick the countdown, silence on zero.
  LDA SFX_LEFT
  BEQ .sfx_done
  DEC SFX_LEFT
  BNE .sfx_done
  LDA #0
  STA AUDV0
.sfx_done:

  ; Each subtraction takes five CPU cycles (15 colour clocks).
  ; The signed remainder supplies the fine-motion nibble.
  LDA #14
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
  LDA #138
  STA WSYNC
  SEC
.posP1:
  SBC #15
  BCS .posP1
  EOR #7
  ASL
  ASL
  ASL
  ASL
  STA RESP1
  STA HMP1
  LDA BALL_X
  STA WSYNC
  SEC
.posBL:
  SBC #15
  BCS .posBL
  EOR #7
  ASL
  ASL
  ASL
  ASL
  STA RESBL
  STA HMBL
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

  ; ── Visible (192 lines) - TWO-LINE KERNEL ─────────────────────────
  ; CRITICAL: a single scanline is only 76 CPU cycles. The full per-line
  ; render here (playfield walls + P0 + P1 + ball, each a SEC/SBC/CMP +
  ; conditional store) is ~88 cycles - it does NOT fit in one line. In a
  ; 1-line kernel each WSYNC iteration then spills past the line boundary,
  ; so 192 iterations stretch to ~232 emitted lines → ~250-line frame →
  ; vsync never locks (rolling magenta band - THE bug).
  ;
  ; The fix is the standard 2600 "2-line kernel": each loop pass renders
  ; TWO scanlines and splits the work across two WSYNCs, doubling the
  ; budget to ~152 cycles. 96 passes × 2 lines = 192 visible lines.
  ; Y counts 192→2 in steps of 2; paddles/ball move in 2px steps (fine
  ; for a paddle game). The branchless "LDA #off / CMP / BCS skip / LDA #on" form
  ; also drops the JMPs the old code paid every line.
  LDY #192
.draw:
  ; ---- first line of the pair: playfield walls + left paddle ----
  STA WSYNC
  ; Top + bottom walls: full-width PF on the outer rows (Y>=189 / Y<5)
  LDA #0
  CPY #189
  BCS .wall
  CPY #5
  BCS .nowall
.wall:
  LDA #$FF
.nowall:
  STA PF0
  STA PF1
  STA PF2
  ; Left paddle: 18 lines starting at P0_Y
  TYA
  SEC
  SBC P0_Y
  CMP #18
  LDA #0
  BCS .p0off
  LDA #$FF
.p0off:
  STA GRP0
  ; ---- second line of the pair: right paddle + ball ----
  STA WSYNC
  ; Right paddle: 18 lines starting at P1_Y
  TYA
  SEC
  SBC P1_Y
  CMP #18
  LDA #0
  BCS .p1off
  LDA #$FF
.p1off:
  STA GRP1
  ; Ball: 2 lines starting at BALL_Y
  TYA
  SEC
  SBC BALL_Y
  CMP #4
  LDA #0
  BCS .bloff
  LDA #2
.bloff:
  STA ENABL
  DEY
  DEY
  BNE .draw

  ; ── Overscan (30 lines) ───────────────────────────────────────────
  LDA #2
  STA VBLANK
  LDX #30
.os:
  STA WSYNC
  DEX
  BNE .os

  JMP MAIN

  ; ── TIA sfx helpers ─────────────────────────────────────────
  ; sfx_wall - short blip on wall bounce (4-frame ringing tone)
sfx_wall:
  LDA #$04
  STA AUDC0
  LDA #$10
  STA AUDF0
  LDA #$0F
  STA AUDV0
  LDA #4
  STA SFX_LEFT
  RTS

  ; sfx_score - longer chime when a player scores (16 frames)
sfx_score:
  LDA #$04
  STA AUDC0
  LDA #$06            ; higher pitch
  STA AUDF0
  LDA #$0F
  STA AUDV0
  LDA #16
  STA SFX_LEFT
  RTS

  ; ── Vector table ──────────────────────────────────────────────────
 ; Voice 1 plays a short muted pulse between effects.
Scale:
  .byte 19,15,11,15,19,23,15,23,20,17,13,17,20,26,17,26
  org $FFFA
  .word START
  .word START
  .word START

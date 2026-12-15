; ── music_demo.asm - Atari 2600 2-voice music scaffold ──────────────
;
; The 2600 has two TIA audio channels (AUDC0/AUDC1 + AUDF0/AUDF1 +
; AUDV0/AUDV1). This scaffold plays a CONTINUOUS 2-voice chiptune -
; voice 0 = melody, voice 1 = bass - by stepping through hand-authored
; note tables in ROM. The tables ARE the song: source-visible chiptune,
; no tracker, no toolchain magic.
;
; How it works (per frame, in VBLANK so we don't disturb the display):
;   - For each voice, decrement its frames-left counter.
;   - When the counter hits 0, advance the table index and load the
;     next (AUDF, length_frames) pair. Wraps to start at end-of-table.
;   - AUDC0 = AUDC1 = $04 (pure tone) is set once at boot.
;
; Display: a mirrored meter changes color on each bass note.
;
; TIA AUDF freq (NTSC, AUDC=$04 pure tone): ~30kHz / 114 / (AUDF+1).
;   F=$1F → ~ 65 Hz (low C-ish, bass)
;   F=$17 → ~ 80 Hz
;   F=$13 → ~100 Hz
;   F=$0F → ~125 Hz
;   F=$0B → ~165 Hz
;   F=$09 → ~200 Hz
;   F=$07 → ~250 Hz
;   F=$05 → ~330 Hz
; (Exact values don't matter - what matters is relative pitch.)

  processor 6502
  org $F000

INTIM    = $284
TIM64T   = $296

; ── TIA register equates ───────────────────────────────────────────
VSYNC    = $00
VBLANK   = $01
WSYNC    = $02
COLUP0   = $06
COLUPF   = $08
COLUBK   = $09
PF0      = $0D
PF1      = $0E
PF2      = $0F
CTRLPF   = $0A
; TIA audio - both voices.
AUDC0    = $15
AUDC1    = $16
AUDF0    = $17
AUDF1    = $18
AUDV0    = $19
AUDV1    = $1A

; ── Zero-page state ($80-$86 used by sibling scaffolds; we use $87+) ─
MEL_IDX   = $87        ; current melody-table index (in bytes, *2)
MEL_LEFT  = $88        ; frames remaining on current melody note
BASS_IDX  = $89        ; current bass-table index (in bytes, *2)
BASS_LEFT = $8A        ; frames remaining on current bass note
FRAME     = $8B

; Note-table layout: pairs of (AUDF, length_frames). End sentinel = $FF
; in the AUDF slot. When we hit it, we wrap MEL_IDX/BASS_IDX back to 0.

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

  ; ── Visual setup ──────────────────────────────────────────────────
  LDA #$80           ; blue background
  STA COLUBK
  LDA #$0F           ; white foreground (playfield + player)
  STA COLUPF
  LDA #$0F
  STA COLUP0
  LDA #$01           ; CTRLPF: reflected playfield (symmetrical "MUSIC" band)
  STA CTRLPF

  ; ── Audio setup ───────────────────────────────────────────────────
  LDA #$04           ; pure tone, both voices
  STA AUDC0
  STA AUDC1
  LDA #$08           ; medium volume on both voices
  STA AUDV0
  STA AUDV1
  ; Prime both voices so they play immediately (no silent first frame).
  LDA #1
  STA MEL_LEFT       ; will hit 0 on first tick and load melody[0]
  STA BASS_LEFT

MAIN:
  INC FRAME

  ; ── VSYNC (3 lines) ──────────────────────────────────────────────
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

  ; ── VBLANK (37 lines) - all music updates happen here ────────────
  LDA #2
  STA VBLANK

  ; --- Voice 0 (melody) ---
  DEC MEL_LEFT
  BNE .mel_done
  ; Time for the next melody note. Read AUDF byte at melody_notes,MEL_IDX.
  LDX MEL_IDX
  LDA melody_notes,X
  CMP #$FF
  BNE .mel_play
  ; Sentinel → wrap to start of table.
  LDX #0
  STX MEL_IDX
  LDA melody_notes,X
.mel_play:
  STA AUDF0
  INX
  LDA melody_notes,X      ; length_frames
  STA MEL_LEFT
  INX
  STX MEL_IDX
.mel_done:

  ; --- Voice 1 (bass) ---
  DEC BASS_LEFT
  BNE .bass_done
  LDX BASS_IDX
  LDA bass_notes,X
  CMP #$FF
  BNE .bass_play
  LDX #0
  STX BASS_IDX
  LDA bass_notes,X
.bass_play:
  STA AUDF1
  INX
  LDA bass_notes,X
  STA BASS_LEFT
  INX
  STX BASS_IDX
.bass_done:

  ; Articulate shorter notes with a breathing space at the tail.
  LDA MEL_LEFT
  CMP #3
  BCS .loud
  LDA #0
  BEQ .volume
.loud:
  LDA #6
.volume:
  STA AUDV0
  LDA #4
  STA AUDV1

  ; Synchronize even if the logic took different branches.
.waitBlank:
  LDA INTIM
  BNE .waitBlank
  STA WSYNC
  LDA #0
  STA VBLANK

  ; ── Visible (192 lines) ──────────────────────────────────────────
  ; Draw one meter graphic in the middle 32 lines.
  ; The outer bands use a dark stepped gradient.
  LDY #192
.draw:
  STA WSYNC
  ; The bass cursor changes the colour of the mirrored meter.
  TYA
  LSR
  LSR
  AND #$06
  ORA #$60
  STA COLUBK
  LDA BASS_IDX
  ASL
  ASL
  ASL
  ORA #$0E
  STA COLUPF
  CPY #112
  BCS .top_blank      ; Y >= 112 → top blank rows
  CPY #80
  BCC .bot_blank      ; Y < 80 → bottom blank rows
  ; Y in [80,111] → render meter. Map to 0..15 (each meter row used twice).
  TYA
  SEC
  SBC #80
  LSR
  TAX
  LDA METER_PF1,X
  STA PF1
  LDA METER_PF2,X
  STA PF2
  JMP .row_done
.top_blank:
.bot_blank:
  LDA #0
  STA PF1
  STA PF2
.row_done:
  DEY
  BNE .draw

  ; ── Overscan (30 lines) ─────────────────────────────────────────
  LDA #2
  STA VBLANK
  ; Clear playfield so it doesn't bleed into overscan.
  LDA #0
  STA PF0
  STA PF1
  STA PF2
  LDX #30
.os:
  STA WSYNC
  DEX
  BNE .os

  JMP MAIN

; ── Note tables (the song) ─────────────────────────────────────────
; Format: pairs of (AUDF, length_frames). $FF AUDF = wrap sentinel.
; 60 frames = 1 second on NTSC. ~15-frame notes ≈ 4 notes/sec.
;
; The two loops meet every 384 frames: 32 melody notes against 16 bass
; notes. A three-frame gate at the end separates repeated pitches.
melody_notes:
  .byte 15,12, 11,12, 9,12, 7,12,  9,12, 11,12, 15,12, 11,12
  .byte 13,12, 10,12, 8,12, 6,12,  8,12, 10,12, 13,12, 10,12
  .byte 11,12,  9,12, 7,12, 5,12,  7,12,  9,12, 11,12, 15,12
  .byte 13,12, 10,12, 8,12, 6,12,  7,12,  9,12, 11,12, 15,12
  .byte $FF

bass_notes:
  .byte 31,24, 23,24, 31,24, 23,24
  .byte 27,24, 20,24, 27,24, 20,24
  .byte 23,24, 17,24, 23,24, 17,24
  .byte 27,24, 20,24, 31,24, 23,24
  .byte $FF

; Mirrored stereo meter. PF2 is serialized least-significant bit first.
METER_PF1:
  .byte $EE,$EE,$00,$EE,$EE,$00,$EE,$EE,$00,$0E,$0E,$00,$0E,$0E,$00,$00
METER_PF2:
  .byte $77,$77,$00,$77,$77,$00,$77,$77,$00,$77,$77,$00,$07,$07,$00,$00

  org $FFFA
  .word START
  .word START
  .word START

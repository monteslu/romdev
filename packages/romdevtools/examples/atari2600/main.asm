; Delta Dash - 4K NTSC, DASM. Dodge the riverbanks. Fire speeds the
; current, touching land returns you to the middle with a splash.
  processor 6502
  org $F000
VSYNC  = $00
VBLANK = $01
WSYNC  = $02
COLUP0 = $06
COLUPF = $08
COLUBK = $09
CTRLPF = $0A
PF0    = $0D
PF1    = $0E
PF2    = $0F
RESP0  = $10
AUDC0  = $15
AUDC1  = $16
AUDF0  = $17
AUDF1  = $18
AUDV0  = $19
AUDV1  = $1A
GRP0   = $1B
HMP0   = $20
HMOVE  = $2A
CXCLR  = $2C
CXP0FB = $32
INPT4  = $3C
SWCHA  = $280

P_X    = $80
P_Y    = $81
FRAME  = $82
RIVER  = $83
STRIP  = $84
SPLASH = $86

START:
  sei
  cld
  ldx #$ff
  txs
  lda #0
.clear:
  sta $00,x
  dex
  bne .clear
  lda #76
  sta P_X
  lda #122
  sta P_Y
  lda #1
  sta CTRLPF             ; mirror the banks
  lda #$f0
  sta PF0
  lda #$ff
  sta PF1
  lda #$c6
  sta COLUPF
  lda #4
  sta AUDC0
  lda #8
  sta AUDC1
  lda #14
  sta AUDF1
  lda #2
  sta VBLANK

MAIN:
  ; 3 sync lines
  lda #2
  sta VSYNC
  sta WSYNC
  sta WSYNC
  sta WSYNC
  lda #0
  sta VSYNC

  ; 37 blank lines. Keep variable work inside individual WSYNC slots.
  inc FRAME
  dec RIVER
  lda #$2e
  bit INPT4
  bmi .cruise
  dec RIVER
  dec RIVER
  lda #$0e
.cruise:
  sta COLUP0
  lda SWCHA
  asl
  bcs .noRight
  inc P_X
.noRight:
  asl
  bcs .noLeft
  dec P_X
.noLeft:
  sta WSYNC               ; 1
  asl
  bcs .noDown
  ldy P_Y
  cpy #173
  bcs .noDown
  inc P_Y
.noDown:
  asl
  bcs .noUp
  ldy P_Y
  cpy #6
  bcc .noUp
  dec P_Y
.noUp:
  bit CXP0FB
  bpl .safe
  lda #76
  sta P_X
  lda #9
  sta SPLASH
.safe:
  sta CXCLR
  sta WSYNC               ; 2

  lda FRAME
  lsr
  lsr
  lsr
  lsr
  tay
  lda NOTES,y
  sta AUDF0
  lda FRAME
  and #15
  tay
  lda VOLUME,y
  sta AUDV0
  lda SPLASH
  sta AUDV1
  beq .quiet
  dec SPLASH
.quiet:
  sta WSYNC               ; 3

  ; Coarse position via a five-cycle loop, fine offset via HMOVE.
  sec
  lda P_X
.divide:
  sbc #15
  bcs .divide
  eor #7
  asl
  asl
  asl
  asl
  sta HMP0
  sta RESP0
  sta WSYNC               ; 4
  sta HMOVE
  ldx #32
.wait:
  sta WSYNC               ; 5..36
  dex
  bne .wait

  ; Prepare scanline zero in the last blank line. Each later row is
  ; prepared in the previous row's visible time. Keep the tables aligned.
.prepare:
  txa
  clc
  adc RIVER
  lsr
  lsr
  lsr
  sta STRIP
  txa
  sec
  sbc P_Y
  cmp #16
  bcc .ship
  lda #0
  beq .draw
.ship:
  tay
  lda BOAT,y
.draw:
  sta WSYNC
  sta GRP0
  lda #0
  sta VBLANK
  ldy STRIP
  lda BANKS,y
  sta PF2
  lda COLORS,y
  sta COLUBK
  inx
  cpx #192
  bne .prepare
  sta WSYNC              ; last visible line complete

  ; 30 lines of overscan
  lda #2
  sta VBLANK
  ldx #30
.over:
  sta WSYNC
  dex
  bne .over
  jmp MAIN

  align 256
BOAT:
  .byte $18,$18,$3c,$3c,$7e,$66,$42,$66
  .byte $ff,$bd,$bd,$ff,$66,$42,$81,$81
BANKS:
  .byte 1,3,7,15,31,63,63,31,15,7,3,1,0,1,3,7
  .byte 3,1,0,0,1,3,7,15,31,31,15,7,3,1,0,0
COLORS:
  .byte $82,$82,$84,$84,$86,$86,$88,$86,$84,$84,$82,$82,$82,$82,$84,$86
  .byte $86,$84,$84,$82,$82,$82,$84,$84,$86,$88,$86,$84,$84,$82,$82,$82
NOTES:
  .byte 29,19,14,19,23,19,14,11,26,17,13,17,23,19,17,19
VOLUME:
  .byte 4,4,3,3,2,2,2,1,1,1,1,0,0,0,0,0
  org $FFFA
  .word START,START,START

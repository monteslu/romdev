; Hello, Genesis - a real hello-world scaffold in Motorola-syntax 68000 assembly.
;
; What this does:
;   1. Vector table (SP + reset, rest stubs).
;   2. ROM header at $100 (256 bytes - gpgx auto-skips this if minimal).
;   3. Init: program VDP registers for 320x224 H40 mode, sane defaults.
;   4. Upload a 4-color palette to CRAM.
;   5. Write one 4bpp tile (a gold brick) into VRAM at tile $0001.
;   6. Stamp a HELLO banner on plane A.
;   7. Animate the lights and clock a PSG riff on vblank.
;
; BUILD:
;   build({ output: "rom",  platform: "genesis", source: /* this file */ });
;
; Motorola syntax gotchas (in case you go beyond this scaffold):
;   - Whitespace ends the operand field; the rest of the line is a comment.
;     A space after a comma is fine, but write expressions without spaces:
;     `dc.w 1+2`, not `dc.w 1 + 2` (which assembles as `dc.w 1`).
;   - WRAM at $FF0000-$FFFFFF: use `equ` for variable addresses, not
;     `org $00FF0000` (that produces a 16MB ROM).
;   - VDP control reg ($C00004) takes 16-bit writes; VDP data ($C00000)
;     also 16-bit. Always pair high+low.
;
; See getStarterSnippet({platform:"genesis", name:"..."}) for richer
; building blocks (vdp_init, vblank_wait, pad_read, sprite_table, etc.)
; and romdev-toolchain-m68k-gcc/share/genesis/lib/README.md for the full quickstart.

; -----------------------------------------------------------------------
; Memory map - VDP ports.
VDP_DATA    equ $C00000     ; word-write data port
VDP_CTRL    equ $C00004     ; word-write control port (also reads status)

; CRAM (color) word offsets: each entry is BGR-555 in low 12 bits.
; Format constants below build VRAM/CRAM/VSRAM write commands.

; -----------------------------------------------------------------------
; Vector table at $000000.
        org     $000000
        dc.l    $00FFE000          ; initial stack pointer
        dc.l    Start              ; reset vector
        dcb.l   62,Exception       ; rest of vectors → exception stub

; -----------------------------------------------------------------------
; ROM header at $000100 (256 bytes). Many of these fields don't matter
; for emulators; gpgx accepts mostly-empty headers fine.
        org     $000100
        dc.b    'SEGA GENESIS    '              ; console name (16 bytes)
        dc.b    '(C)ROMDEV 2026.MAY'            ; copyright (16 bytes)
        dc.b    'HELLO WORLD                                     '  ; domestic name (48)
        dc.b    'HELLO WORLD                                     '  ; intl name (48)
        dc.b    'GM 00000000-00'                ; serial (14)
        dc.w    $0000                           ; checksum
        dc.b    'J               '              ; I/O support (16)
        dc.l    $00000000                       ; ROM start
        dc.l    $000FFFFF                       ; ROM end (1MB cap)
        dc.l    $00FF0000                       ; RAM start
        dc.l    $00FFFFFF                       ; RAM end
        dc.b    '            '                  ; SRAM info (12)
        dc.b    '                                        '  ; notes (40)
        dc.b    'JUE             '              ; region (16)

; -----------------------------------------------------------------------
; Exception handler - minimal, just spin.
        org     $000200
Exception:
        bra     Exception

; -----------------------------------------------------------------------
; Reset entry point.
Start:
        move.w  #$2700,sr               ; disable interrupts

        ; Wait a few cycles for the Z80 to settle.
        ; (Real code grants Z80 bus and resets it - omitted here for brevity.)

        ; -----------------------------------------------------------
        ; Program VDP registers for 320x224 H40 mode. Register-write
        ; format: $8000 | (reg << 8) | value, written to VDP_CTRL.
        lea     VDP_CTRL,a0
        lea     VDPRegs(pc),a1
        moveq   #19-1,d0             ; 19 register writes
.vdp_loop:
        move.w  (a1)+,(a0)
        dbra    d0,.vdp_loop

        ; -----------------------------------------------------------
        ; Upload palette 0 to CRAM (4 colors).
        ; CRAM write command: $C0000003 (addr 0, code 3 = CRAM write).
        move.l  #$C0000000,VDP_CTRL
        move.w  #$0000,VDP_DATA      ; color 0: transparent / backdrop
        move.w  #$0EEE,VDP_DATA      ; color 1: white-ish ($0E in each nybble)
        move.w  #$00EE,VDP_DATA      ; color 2: yellow
        move.w  #$0402,VDP_DATA      ; color 3: indigo sky
        move.w  #$0886,VDP_DATA      ; color 4: dim stars
        move.w  #$006C,VDP_DATA      ; color 5: amber shadow

        ; -----------------------------------------------------------
        ; Upload one 4bpp tile (8x8 brick, color 2 = yellow) to VRAM at
        ; tile #1 (byte offset $20). Tile data is 32 bytes (8 rows × 4
        ; bytes/row at 4bpp). Each byte = 2 pixels (high nybble = left).
        ;
        ; VRAM write command for byte $0020 = $40200000.
        move.l  #$40200000,VDP_CTRL
        lea     TileH(pc),a1
        moveq   #8-1,d0              ; 8 rows
.tile_loop:
        move.l  (a1)+,VDP_DATA       ; each row = one longword (4 bytes)
        dbra    d0,.tile_loop

        ; -----------------------------------------------------------
        ; Upload two PATTERNED backdrop tiles (#2 and #3) to VRAM at
        ; byte offsets $40 and $60. A few star pixels on dark sky.
        ; 16 longwords total (8 rows × 2 tiles) written back-to-back.
        move.l  #$40400000,VDP_CTRL
        lea     TileBgA(pc),a1
        moveq   #16-1,d0             ; 8 rows × 2 tiles
.bg_tile_loop:
        move.l  (a1)+,VDP_DATA
        dbra    d0,.bg_tile_loop

        ; -----------------------------------------------------------
        ; Fill the 64x32 plane A map with alternating sky tiles.
        move.l  #$40000003,VDP_CTRL
        move.w  #2048-1,d0           ; 2048 cells to write
        moveq   #2,d1               ; start with tile #2
.bg_fill_loop:
        move.w  d1,VDP_DATA          ; tile d1 (pal 0, no flip, low pri)
        eor.w   #$0001,d1            ; toggle 2↔3 (tile index xor 1)
        dbra    d0,.bg_fill_loop

        ; -----------------------------------------------------------
        ; Plane A is 64 tiles wide. Row 10, column 6 = $C50C.
        ; Each ASCII digit in Banner selects gold (1) or sky (2).
        lea     Banner(pc),a1
        move.l  #$450C0003,d2
        moveq   #6,d0
.row:
        move.l  d2,VDP_CTRL
        moveq   #28,d1
.cell:
        moveq   #0,d3
        move.b  (a1)+,d3
        sub.w   #48,d3
        move.w  d3,VDP_DATA
        dbra    d1,.cell
        add.l   #$00800000,d2
        dbra    d0,.row
        move.w  #$8174,VDP_CTRL      ; display on
        move.b  #$BF,$C00011        ; mute unused PSG channels
        move.b  #$DF,$C00011
        move.b  #$FF,$C00011
        moveq   #0,d4
        moveq   #0,d5
        lea     Notes(pc),a1
Forever:
.wait_active:
        move.w  VDP_CTRL,d0
        btst    #3,d0
        bne     .wait_active
.wait_blank:
        move.w  VDP_CTRL,d0
        btst    #3,d0
        beq     .wait_blank

        ; Two prepacked SN76489 tone bytes per note, 12 frames per beat.
        tst.w   d4
        bne     .decay
        move.b  (a1)+,$C00011
        move.b  (a1)+,$C00011
        move.b  #$97,$C00011
        move.l  #$C0040000,VDP_CTRL
        move.w  #$08EE,VDP_DATA
        addq.w  #1,d5
        and.w   #15,d5
        bne     .decay
        lea     Notes(pc),a1
.decay:
        addq.w  #1,d4
        cmp.w   #5,d4
        bne     .next
        move.b  #$9C,$C00011
        move.l  #$C0040000,VDP_CTRL
        move.w  #$02AE,VDP_DATA
.next:
        cmp.w   #12,d4
        bne     Forever
        moveq   #0,d4
        bra     Forever

Banner:
        dc.b    "12221211111212222212222221112"
        dc.b    "12221212222212222212222212221"
        dc.b    "12221212222212222212222212221"
        dc.b    "11111211112212222212222212221"
        dc.b    "12221212222212222212222212221"
        dc.b    "12221212222212222212222212221"
        dc.b    "12221211111211111211111221112"
        even
Notes:
        dc.b    $8C,$17,$8E,$0F,$8F,$0B,$80,$0A,$8F,$0B,$8E,$0F,$81,$14,$8E,$0F,$8B,$1A,$8D,$11,$86,$0D,$8A,$0A,$86,$0D,$8D,$11,$83,$15,$8D,$11

; -----------------------------------------------------------------------
; VDP register init values. 19 registers programmed at boot.
VDPRegs:
        dc.w    $8004    ; reg 0:  no HInt, palette, disable display
        dc.w    $8134    ; reg 1:  display OFF for now (we re-enable later)
        dc.w    $8230    ; reg 2:  plane A name table at $C000
        dc.w    $8300    ; reg 3:  window name table at $0000 (unused)
        dc.w    $8407    ; reg 4:  plane B name table at $E000
        dc.w    $855C    ; reg 5:  sprite table at $B800
        dc.w    $8600    ; reg 6:  unused
        dc.w    $8700    ; reg 7:  backdrop color = palette 0, color 0
        dc.w    $8800    ; reg 8/9: unused
        dc.w    $8900
        dc.w    $8AFF    ; reg 10: HInterrupt counter (max)
        dc.w    $8B00    ; reg 11: no full-screen scroll
        dc.w    $8C81    ; reg 12: H40 mode (320 wide)
        dc.w    $8D2F    ; reg 13: HScroll table at $B400
        dc.w    $8E00    ; reg 14: unused
        dc.w    $8F02    ; reg 15: auto-increment +2
        dc.w    $9001    ; reg 16: plane size = 64x32 (H64 V32)
        dc.w    $9100    ; reg 17: window x off
        dc.w    $9200    ; (extra) window y off - included for safety

; -----------------------------------------------------------------------
TileH:
        dc.l    $31111113,$12222225,$12222225,$12222225
        dc.l    $12222225,$12222225,$15555555,$35555553
TileBgA:
        dc.l    $33333333,$33333333,$33333333,$33333333
        dc.l    $33333333,$33333333,$33333333,$33333333
TileBgB:
        dc.l    $33333333,$33333333,$33333333,$33333333
        dc.l    $33343333,$33333333,$33333333,$33333333

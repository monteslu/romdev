; Hello, SNES - a real hello-world scaffold for asar.
;
; What this does:
;   1. Standard SNES reset (sei, clc xce → native mode, stack at $1FFF).
;   2. Uploads a 4-colour palette + four 2bpp tiles to VRAM via DMA.
;   3. Fills a 32x32 BG1 tilemap with a starry horizon
;      so the whole screen shows a real tiled pattern - NOT a flat one-
;      colour backdrop (which reads as "blank" to a human / the verifier).
;   4. Points BG1 at the tile + map bases, enables BG1, turns the screen
;      on at full brightness, uploads a tune and scrolls at vblank.
;
; SUFFICIENT FOR: confirming your toolchain works AND showing your user a
; real rendered screen in playtest. To go further (sprites,
; layers, a vblank handler) see src/platforms/snes/lib/* snippets:
;
;   listStarterSnippets({platform:"snes"})
;
; The key snippets are:
;   - lorom_header.asm: full SNES header (this scaffold's is minimal)
;   - cgram_upload.asm: palette upload boilerplate
;   - vram_dma_upload.asm: fast tile/map uploads (used below)
;   - oam_upload.asm: sprite table writes
;   - nmi_safe.asm: vblank handler skeleton
;
; BUILD: complete LoROM image, no extra options needed.
;   build({ output: "run",  platform: "snes", source: /* this file */ });

lorom

; ── PPU / DMA registers ────────────────────────────────────────────────
INIDISP  = $2100   ; screen brightness / forced blank
BGMODE   = $2105   ; BG mode + tile-size
BG1SC    = $2107   ; BG1 tilemap base + size
BG12NBA  = $210B   ; BG1/BG2 character (tile) base
TM       = $212C   ; main-screen layer enable
NMITIMEN = $4200
CGADD    = $2121
CGDATA   = $2122
VMAIN    = $2115   ; VRAM address increment mode
VMADDL   = $2116   ; VRAM word address (16-bit)
VMDATAL  = $2118   ; VRAM data port (low)
DMAP0    = $4300   ; DMA0 control
BBAD0    = $4301   ; DMA0 B-bus address
A1T0L    = $4302   ; DMA0 source address (16-bit)
A1B0     = $4304   ; DMA0 source bank
DAS0L    = $4305   ; DMA0 byte count (16-bit)
MDMAEN   = $420B   ; DMA enable

; -----------------------------------------------------------------------
org $008000
START:
        sei
        clc
        xce             ; → native 65816 mode
        rep #$30        ; A/X/Y = 16-bit
        ldx #$1FFF
        txs             ; stack at $1FFF
        sep #$20        ; A = 8-bit

        ; Blank screen during init; disable NMI/HDMA.
        lda #$80
        sta INIDISP
        stz NMITIMEN

        ; ── Palette → CGRAM ───────────────────────────────────────────
        ; Night sky, ocean, foam, lantern light. CGRAM takes low byte first.
        stz CGADD
        ldx #$0000
.palette:
        lda PALETTE,x
        sta CGDATA
        inx
        cpx #$0008
        bne .palette

        ; ── Tile CHR → VRAM word $0000 (DMA channel 0) ────────────────
        ; VMAIN $80 increments after each high-byte write.
        ldx #$0000
        stx VMADDL
        lda #$80
        sta VMAIN
        lda #$01
        sta DMAP0           ; DMA mode 1 (2 regs, word transfers)
        lda #$18
        sta BBAD0           ; → $2118 / $2119
        ldx #TILES
        stx A1T0L
        lda #TILES>>16
        sta A1B0
        ldx #(TILES_END-TILES)
        stx DAS0L           ; byte count
        lda #$01
        sta MDMAEN          ; fire channel 0

        ; ── Fill BG1 tilemap → VRAM word $0400 (byte $0800) ───────────
        ; A 32x32 map = 1024 entries. Each entry is a word: low byte =
        ; tile index, high byte = attributes.
        ldx #$0400
        stx VMADDL
        rep #$20            ; A = 16-bit for word writes
        ldy #$0000          ; entry counter (0..1023)
.maploop:
        tya
        cmp #576            ; water begins at row 18
        bcs .water
        ; Star density from the low bits of a small xor hash.
        sty $00
        lsr
        lsr
        lsr
        eor $00
        and #$001F
        cmp #$0002
        bcc .write
        lda #$0000
        bra .write
.water:
        and #$0001
        ora #$0002
.write:
        sta VMDATAL
        iny
        cpy #1024
        bne .maploop
        sep #$20            ; back to 8-bit A

        ; ── BG1 base registers ────────────────────────────────────────
        stz BGMODE          ; mode 0, 8x8 tiles
        ; BG1SC: bits 2-7 = tilemap base in $0400-word units, bits 0-1 =
        ; size (00 = 32x32). Map is at word $0400 → base = 1 → ($01<<2)=$04.
        lda #$04
        sta BG1SC
        stz BG12NBA         ; BG1 char base = word $0000 (our tiles)
        lda #$01
        sta TM              ; enable BG1 on the main screen

        ; ── Screen ON at full brightness ──────────────────────────────
        lda #$0F
        sta INIDISP

        jsr UploadTune
        ; Read the auto-joypad result once a frame. Holding A accelerates.
        lda #$01
        sta NMITIMEN
        stz $00
LOOP:
        lda $4212
        bmi LOOP
.wait:
        lda $4212
        bpl .wait
        inc $00
        lda $4218
        bpl .scroll
        inc $00
        inc $00
.scroll:
        lda $00
        sta $210D
        stz $210D
        bra LOOP

; Send a small SPC program after display init. All polls have timeouts,
; so a missing sound CPU cannot take the animation down with it.
UploadTune:
        ldy #$0000
.ready:
        dey
        beq .done
        lda $2140
        cmp #$AA
        bne .ready
        lda $2141
        cmp #$BB
        bne .ready
        ldx #$0200
        stx $2142
        lda #$01
        sta $2141
        lda #$CC
        sta $2140
        ldy #$0000
.kick:
        dey
        beq .done
        cmp $2140
        bne .kick
        ldx #$0000
.send:
        lda TUNE,x
        sta $2141
        txa
        sta $2140
        ldy #$0000
.echo:
        dey
        beq .done
        cmp $2140
        bne .echo
        inx
        cpx.w #(TUNE_END-TUNE)
        bne .send
        txa
        inc
        inc
        ldx #$0204
        stx $2142
        stz $2141
        sta $2140
.done:
        rts

; SPC700 ARAM $0200: one sample directory entry, then its player.
; One looping BRR block is a soft 16-sample triangle. Each 16-bit
; pitch is clocked from timer 0, which ticks 62.5 times per second.
TUNE:
arch spc700
base $0200
        dw Wave, Wave
        mov $f2, #$6c
        mov $f3, #$20
        mov $f2, #$5d
        mov $f3, #$02
        mov $f2, #$0c
        mov $f3, #$7f
        mov $f2, #$1c
        mov $f3, #$7f
        mov $f2, #$00
        mov $f3, #$50
        mov $f2, #$01
        mov $f3, #$50
        mov $f2, #$04
        mov $f3, #$00
        mov $f2, #$05
        mov $f3, #$00
        mov $f2, #$07
        mov $f3, #$55
        mov $fa, #$80
        mov $f1, #$01
        mov x, #$00
NextNote:
        mov a, TuneNotes+x
        mov $f2, #$02
        mov $f3, a
        inc x
        mov a, TuneNotes+x
        mov $f2, #$03
        mov $f3, a
        inc x
        mov $f2, #$4c
        mov $f3, #$01
        mov y, #$0C
Tick:
        mov a, $fd
        beq Tick
        dec y
        bne Tick
        cmp x, #$20
        bne NextNote
        mov x, #$00
        bra NextNote
Wave:
        db $B3,$02,$46,$76,$42,$0E,$CA,$9A,$CE
TuneNotes:
        dw 451,676,803,902,1072,902,803,676
        dw 401,602,803,954,1203,954,803,602
base off
arch 65816
TUNE_END:

PALETTE:
        dw $1841, $3CC4, $6ED3, $53FF
TILES:
; Dark sky, four-point star, then two wave crests (2bpp interleaved rows).
db $00,$00,$00,$00,$00,$00,$00,$00,$00,$00,$00,$00,$00,$00,$00,$00
db $00,$00,$00,$00,$00,$10,$10,$38,$00,$10,$00,$00,$00,$00,$00,$00
db $FF,$00,$E3,$1C,$DC,$23,$FF,$00,$FF,$00,$FF,$00,$F8,$07,$FF,$00
db $FF,$00,$FF,$00,$DF,$20,$FF,$00,$FF,$00,$FF,$00,$7F,$80,$FF,$00
TILES_END:

; -----------------------------------------------------------------------
; Emulation-mode reset vector (used at boot, before `xce` flips to native).
; asar's `lorom` directive handles header + rest of vector table padding.
org $00FFFC
        dw START

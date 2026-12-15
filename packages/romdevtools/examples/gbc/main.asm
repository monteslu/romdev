; Orbital post. Hold A to scroll and play a repeating pulse motif.
; Standalone RGBDS example for romdev build, language "asm".
;
SECTION "Entry", ROM0[$0100]
  nop
  jp Start

  ; Nintendo logo bytes ($0104-$0133) - rgbfix fills these in.
  ds $30, 0

  ; Title ($0134-$0142, 15 bytes) - padded.
  ds $0F, 0

  ; $0143: CGB flag. $80 = CGB-supported, $C0 = CGB-only.
  db $C0

  ; Remainder of header - rgbfix patches checksums after assembly.
  ds $014F - @ + 1, 0

SECTION "Main", ROM0[$0150]

Start:
  di
  ld sp, $DFF0
  ldh a, [$FF40]
  bit 7, a
  jr z, .off
.vblank
  ldh a, [$FF44]
  cp 144
  jr c, .vblank
.off
  xor a
  ldh [$FF40], a
  ldh [$FF42], a
  ldh [$FF43], a
  ld a, $1B
  ldh [$FF47], a
  ; Auto-increment BG palette 0, low byte first.
  ld a, $80
  ldh [$FF68], a
  ld hl, Palette
  ld b, 8
.color
  ld a, [hl+]
  ldh [$FF69], a
  dec b
  jr nz, .color

  ld hl, $8000
  ld de, Tiles
  ld b, TilesEnd - Tiles
.tile
  ld a, [de]
  inc de
  ld [hl+], a
  dec b
  jr nz, .tile

  ; Paint 18 rows of 32 columns. The whole map width scrolls into view.
  ld hl, $9800
  ld b, 18
.row
  ld c, 32
.cell
  ld a, b
  cp 4
  jr c, .sea
  jr z, .rail
  add a, a
  add a, b
  add a, c
  and 7
  jr z, .star
  xor a
  jr .store
.star
  ld a, 1
  jr .store
.rail
  ld a, 2
  jr .store
.sea
  ld a, 3
.store
  ld [hl+], a
  dec c
  jr nz, .cell
  dec b
  jr nz, .row
  ld a, 4
  ld [$9909], a             ; tile H, row 8 column 9
  ld a, $91
  ldh [$FF40], a
  ld a, $80
  ldh [$FF26], a
  ld a, $77
  ldh [$FF24], a
  ld a, $22                 ; pulse 2 to both speakers
  ldh [$FF25], a
  ld c, 0
.loop
  ; Wait for visible lines first, so we count each vblank exactly once.
.visible
  ldh a, [$FF44]
  cp 144
  jr nc, .visible
.wait
  ldh a, [$FF44]
  cp 144
  jr c, .wait
  ld a, $10                 ; button group, active low
  ldh [$FF00], a
  ldh a, [$FF00]
  ldh a, [$FF00]
  and 1
  jr nz, .loop
  inc c
  ld a, c
  ldh [$FF43], a
  and 15
  jr nz, .loop
  ld a, $80
  ldh [$FF16], a
  ld a, $83
  ldh [$FF17], a
  ld a, c
  swap a
  and 3
  ld e, a
  ld d, 0
  ld hl, Notes
  add hl, de
  ld a, [hl]
  ldh [$FF18], a
  ld a, $87
  ldh [$FF19], a
  jr .loop

Notes:
  db $06,$39,$59,$39        ; C5 E5 G5 E5
Palette:
  dw $1C01,$4489,$6F28,$7FFF
Tiles:
  ds 16, 0                  ; empty sky
  db 0,0,0,0,$10,0,$28,$38,$10,0,0,0,0,0,0,0
  db 0,0,$FF,0,0,$FF,$FF,$FF,$AA,$FF,0,$FF,$FF,0,0,0
  db $FF,0,$FF,0,$F0,$0F,$FF,0,$FF,0,$E7,0,$FF,0,$FF,0
  db $66,$66,$66,$66,$66,$66,$7E,$7E,0,$7E,0,$66,0,$66,0,0
TilesEnd:

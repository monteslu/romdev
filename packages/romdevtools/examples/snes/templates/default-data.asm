; ── default-data.asm - symbols required by default.c ───────────────
;
; Provides:
;   tilsprite - one 8×8 scout ship and four background patterns
;   palsprite - sprite palette, 16 colours × 2 bytes BGR555
;
; SNES 4bpp tile layout is bitplane-interleaved:
;   bytes 0-15  = rows 0..7 of planes 0+1 (low/hi pair per row)
;   bytes 16-31 = rows 0..7 of planes 2+3
; "All pixels in colour 1" needs plane 0 = bits set, planes 1/2/3 = 0.

.include "hdr.asm"

.section ".rodata1" superfree

tilsprite:
; Tile 0
.db $18, $00, $24, $18, $24, $18, $7E, $00, $E7, $18, $BD, $42, $24, $24, $00, $24
.db $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00
; Tile 1
.db $FF, $00, $FF, $00, $FF, $00, $FF, $00, $FF, $00, $FF, $00, $FF, $00, $FF, $00
.db $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00
; Tile 2
.db $FF, $00, $FF, $00, $FF, $00, $FF, $10, $FF, $00, $FF, $00, $FF, $00, $FF, $00
.db $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00
; Tile 3
.db $FF, $00, $FF, $10, $FF, $28, $FF, $10, $FF, $00, $FF, $00, $FF, $00, $FF, $00
.db $00, $00, $00, $00, $10, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00
; Tile 4
.db $FF, $00, $FF, $00, $FF, $00, $FF, $00, $FF, $00, $FB, $04, $FF, $00, $FF, $00
.db $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $04, $00, $00, $00, $00, $00

palsprite:
.db $00, $00, $FF, $7F, $20, $7F, $1F, $16, $46, $3D, $88, $4E, $00, $00, $00, $00
.db $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00

.ends

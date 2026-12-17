SECTION "Entry",ROM0[$100]
 nop
 jp Boot
 ds $134-@,0
 db "UTAH"
 ds $143-@,0
 db $c0,0,0,0,$19
 ds $150-@,0
SECTION "Studio",ROM0[$150]
Boot:
 di
 ld sp,$dfff
 xor a
 ldh [$ffff],a
 ld hl,$c000
 ld b,16
.init
 ld [hli],a
 dec b
 jr nz,.init
 ld a,$30
 ldh [$ff00],a
 ld a,1
 ldh [$ff4d],a
 stop
 ld a,2
 ld [$c001],a
 call Wait
 xor a
 ldh [$ff40],a
 ldh [$ff42],a
 ldh [$ff43],a
 call Glaze
 ld a,$91
 ldh [$ff40],a
 ld a,$80
 ldh [$ff26],a
 ld a,$77
 ldh [$ff24],a
 ld a,$11
 ldh [$ff25],a
 call LoadBody
Frame:
 ld a,[$c001]
 swap a
 ld b,a
 ld a,[$c000]
 srl a
 srl a
 srl a
 add b
 inc a
 ld [$2000],a
 ld a,[$c000]
 and 7
 add a
 add a
 add a
 add $40
 ld h,a
 ld l,0
 call Wait
 xor a
 ldh [$ff4f],a
 ld de,$9800
 ld a,35
 call Dma
 ld bc,576
 add hl,bc
 ld a,1
 ldh [$ff4f],a
 ld a,35
 call Dma
 add hl,bc
 ld a,[$c001]
 and 1
 ldh [$ff4f],a
 ld de,$8d00
 ld a,47
 call Dma
 call Music
 ld a,$10
 call Pad
 ld c,a
 ld a,[$c002]
 cpl
 and c
 ld b,a
 ld a,c
 ld [$c002],a
 bit 0,b
 jr z,.palette
 ld a,[$c003]
 xor 1
 ld [$c003],a
.palette
 bit 1,b
 jr z,.pause
 ld hl,$c004
 inc [hl]
 call Wait
 push bc
 call Glaze
 pop bc
.pause
 bit 3,b
 jr z,.arrows
 ld a,[$c005]
 xor 1
 ld [$c005],a
.arrows
 ld a,$20
 call Pad
 ld c,a
 ld a,[$c006]
 cpl
 and c
 ld b,a
 ld a,c
 ld [$c006],a
 ld hl,$c001
 bit 2,b
 jr z,.down
 ld a,[hl]
 cp 4
 jr z,.rotate
 inc [hl]
 call LoadBody
 jp Frame
.down
 bit 3,b
 jr z,.rotate
 ld a,[hl]
 or a
 jr z,.rotate
 dec [hl]
 call LoadBody
 jp Frame
.rotate
 ld hl,$c000
 bit 0,c
 jr nz,.right
 bit 1,c
 jr nz,.left
 ld a,[$c005]
 or a
 jp nz,Frame
 ld a,[$c003]
 or a
 jr nz,.left
.right
 inc [hl]
 jr .wrap
.left
 dec [hl]
.wrap
 res 7,[hl]
 jp Frame
Pad:
 ldh [$ff00],a
 REPT 8
 ldh a,[$ff00]
 ENDR
 cpl
 and 15
 ret
Wait:
 ldh a,[$ff44]
 cp 144
 jr nc,Wait
.check
 ldh a,[$ff44]
 cp 144
 jr c,.check
 ret
LoadBody:
 ld a,[$c001]
 add 81
 ld [$2000],a
 ld a,[$c001]
 and 1
 ldh [$ff4f],a
 ld hl,$4000
 ld de,$8000
 ld b,4
.loop
 call Wait
 ld a,63
 call Dma
 ld a,h
 add 4
 ld h,a
 ld a,d
 add 4
 ld d,a
 dec b
 jr nz,.loop
 ret
Dma:
 push af
 ld a,h
 ldh [$ff51],a
 ld a,l
 ldh [$ff52],a
 ld a,d
 and 31
 ldh [$ff53],a
 ld a,e
 ldh [$ff54],a
 pop af
 ldh [$ff55],a
 ret
Glaze:
 ld a,$80
 ldh [$ff68],a
 ld a,[$c004]
 and 3
 rrca
 rrca
 ld e,a
 ld d,0
 ld hl,Colors
 add hl,de
 ld b,64
.loop
 ld a,[hli]
 ldh [$ff69],a
 dec b
 jr nz,.loop
 ret
Music:
 ld hl,$c007
 inc [hl]
 ld a,[hl]
 and 15
 ret nz
 ld a,[hl]
 swap a
 and 15
 add a
 ld e,a
 ld d,0
 ld hl,Scale
 add hl,de
 ld a,$80
 ldh [$ff11],a
 ld a,$51
 ldh [$ff12],a
 ld a,[hli]
 ldh [$ff13],a
 ld a,[hl]
 or $80
 ldh [$ff14],a
 ret
Scale:
 dw 1547,1644,1714,1798,1848,1881,1798,1714
 dw 1452,1598,1673,1749,1825,1860,1749,1673
Colors:
 INCBIN "colors.bin"

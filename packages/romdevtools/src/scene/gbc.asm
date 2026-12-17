SECTION "Entry", ROM0[$100]
 nop
 jp Boot
 ds $134-@,0
 db "TIDEGLASS"
 ds $143-@,0
 db $c0,0,0,0,$19
 ds $150-@,0
SECTION "Scene", ROM0[$150]
Boot:
 di
 ld sp,$dfff
 call WaitVBlank
 xor a
 ldh [$ff40],a
 ldh [$ff42],a
 ldh [$ff43],a
 ld a,$80
 ldh [$ff68],a
 ld hl,Colors
 ld b,32
.bg
 ld a,[hli]
 ldh [$ff69],a
 dec b
 jr nz,.bg
 ld a,$80
 ldh [$ff6a],a
 ld b,16
.obj
 ld a,[hli]
 ldh [$ff6b],a
 dec b
 jr nz,.obj
 xor a
 ldh [$ff4f],a
 ld [$c017],a
 ld hl,Actors+1024
 ld de,$8040
 ld bc,16
 call Copy
 ld hl,$fe00
 ld b,160
.clear
 xor a
 ld [hli],a
 dec b
 jr nz,.clear
 ld a,$91
 ldh [$ff40],a
 ld a,$80
 ldh [$ff26],a
 ld a,$77
 ldh [$ff24],a
 ld a,$11
 ldh [$ff25],a
Reset:
 xor a
 ld [$c012],a
 ld [$c013],a
 ld [$c016],a
 ld a,[spotLo]
 ld [$c010],a
 ld a,[spotHi]
 ld [$c011],a
Refresh:
 ld a,[$c012]
 inc a
 ld [$2000],a
 ; Transfer the next view in five vblanks, keeping the previous map visible.
 ld a,[$c017]
 xor 1
 ld [$c017],a
 ld de,$8100
 ld a,[$c017]
 or a
 jr nz,.dest
 ld de,$8c40
.dest
 ld hl,$4000
 xor a
 call Tiles
 ld a,1
 call Tiles
 call WaitVBlank
 ld hl,$5800
 ld de,$9800
 ld a,[$c017]
 or a
 jr nz,.map
 ld hl,$5a40
 ld de,$9c00
.map
 xor a
 ldh [$ff4f],a
 ld a,35
 call Dma
 ld hl,$5d00
 ld a,1
 ldh [$ff4f],a
 ld a,35
 call Dma
 xor a
 ldh [$ff4f],a
Loop:
 call Draw
 call WaitVBlank
 ld a,[$c017]
 or a
 ld a,$93
 jr nz,.flip
 ld a,$8b
.flip
 ldh [$ff40],a
 ld a,[$c01d]
 ld l,a
 ld h,0
 add hl,hl
 add hl,hl
 add hl,hl
 add hl,hl
 add hl,hl
 add hl,hl
 ld de,Actors
 add hl,de
 ld de,$8000
 ld a,3
 call Dma
 ld hl,$c100
 ld de,$fe00
 ld bc,28
 call Copy
 ld a,$10
 call Pad
 bit 3,a
 jr z,.noReset
 jp Reset
.noReset
 and 3
 jr z,.walk
 ld b,a
 xor a
 ld [$c016],a
 ld hl,$c012
 bit 0,b
 jr z,.back
 inc [hl]
 jr .mask
.back
 dec [hl]
.mask
 ld a,[hl]
 and @MASK@
 ld [hl],a
 jp Refresh
.walk
 xor a
 ld hl,$c016
 or [hl]
 jr z,.read
 dec [hl]
 jp Loop
.read
 ld a,$20
 call Pad
 or a
 jp z,Loop
 ld b,a
 ld a,[$c012]
 add a
 add a
 ld e,a
 ld d,0
 ld hl,directions
 add hl,de
 bit 0,b
 jr nz,.go
 inc hl
 bit 1,b
 jr nz,.go
 inc hl
 bit 3,b
 jr nz,.go
 inc hl
.go
 ld e,[hl]
 ld d,0
 bit 7,e
 jr z,.positive
 dec d
.positive
 ld a,[$c010]
 ld l,a
 ld [$c020],a
 ld a,[$c011]
 ld [$c021],a
 add $70
 ld h,a
 ld b,[hl]
 add hl,de
 ld a,h
 and $fc
 cp $70
 jp nz,Loop
 ld a,[hl]
 sub b
 add 12
 cp 25
 jp nc,Loop
 ld a,l
 ld [$c010],a
 ld a,h
 and 3
 ld [$c011],a
 ld a,5
 ld [$c016],a
 ld c,3
.check
 call Spot
 ld a,[$c010]
 cp l
 jr nz,.next
 ld a,[$c011]
 cp h
 jr nz,.next
 ld hl,$c013
 ld a,[hl]
 and b
 jr nz,.next
 ld a,[hl]
 or b
 ld [hl],a
 ld a,$80
 ldh [$ff11],a
 ld a,$c2
 ldh [$ff12],a
 ld a,$38
 ldh [$ff13],a
 ld a,$87
 ldh [$ff14],a
.next
 dec c
 jr nz,.check
 jp Loop

Tiles:
 ldh [$ff4f],a
 push de
 ld b,2
.half
 call WaitVBlank
 ld a,89
 call Dma
 ld a,b
 ld bc,1440
 add hl,bc
 push hl
 ld h,d
 ld l,e
 add hl,bc
 ld d,h
 ld e,l
 pop hl
 ld b,a
 dec b
 jr nz,.half
 pop de
 ret
Dma:
 push af
 ld a,h
 ldh [$ff51],a
 ld a,l
 ldh [$ff52],a
 ld a,d
 and $1f
 ldh [$ff53],a
 ld a,e
 ldh [$ff54],a
 pop af
 ldh [$ff55],a
 ret
WaitVBlank:
 ldh a,[$ff44]
 cp 144
 jr nc,WaitVBlank
.wait
 ldh a,[$ff44]
 cp 144
 jr c,.wait
 ret
Copy:
 ld a,[hli]
 ld [de],a
 inc de
 dec bc
 ld a,b
 or c
 jr nz,Copy
 ret
Pad:
 ldh [$ff00],a
 ldh a,[$ff00]
 ldh a,[$ff00]
 ldh a,[$ff00]
 ldh a,[$ff00]
 cpl
 and 15
 ret
Spot:
 ld d,0
 ld e,c
 ld hl,bits
 add hl,de
 ld b,[hl]
 ld hl,spotLo
 add hl,de
 ld a,[hl]
 ld hl,spotHi
 add hl,de
 ld h,[hl]
 ld l,a
 ret
Lookup:
 ld a,h
 add $60
 ld h,a
 ld de,$c01b
 ld b,4
.loop
 ld a,[hl]
 ld [de],a
 inc de
 inc h
 inc h
 inc h
 inc h
 dec b
 jr nz,.loop
 ret
Blend:
 ; A = previous coordinate, HL points to target coordinate
 sub [hl]
 ld b,a
 bit 7,a
 jr z,.pos
 cpl
 inc a
.pos
 ld d,a
 ld a,[$c016]
 ld e,a
 ld a,3
.mul
 add d
 dec e
 jr nz,.mul
.div
 cp 6
 jr c,.end
 sub 6
 inc e
 jr .div
.end
 ld a,e
 bit 7,b
 jr z,.add
 cpl
 inc a
.add
 add [hl]
 ld [hl],a
 ret
Draw:
 ld a,[$c010]
 ld l,a
 ld a,[$c011]
 ld h,a
 call Lookup
 ld a,[$c016]
 or a
 jr z,.still
 ld a,[$c020]
 ld l,a
 ld a,[$c021]
 add $60
 ld h,a
 push hl
 ld a,[hl]
 ld hl,$c01b
 call Blend
 pop hl
 inc h
 inc h
 inc h
 inc h
 ld a,[hl]
 ld hl,$c01c
 call Blend
.still
 ld b,0
 ld a,[$c01b]
 ld d,a
 ld a,[$c01c]
 ld e,a
 ld hl,$c100
 ld c,4
.actor
 ld a,[$c01e]
 cp 5
 ld a,0
 jr nc,.hidden
 ld a,e
 bit 1,b
 jr z,.hidden
 add 8
.hidden
 ld [hli],a
 ld a,d
 bit 0,b
 jr z,.left
 add 8
.left
 ld [hli],a
 ld a,b
 ld [hli],a
 inc b
 xor a
 ld [hli],a
 dec c
 jr nz,.actor
 ld c,3
.light
 call Spot
 ld a,[$c013]
 and b
 jr z,.world
 ld a,c
 add a
 add a
 add a
 add 8
 ld d,a
 ld e,20
 jr .place
.world
 call Lookup
 ld a,[$c01b]
 add 4
 ld d,a
 ld a,[$c01c]
 add 8
 ld e,a
 ld a,[$c01e]
 cp 3
 jr c,.place
 ld e,0
.place
 ld a,c
 add a
 add a
 add 12
 ld l,a
 ld h,$c1
 ld a,e
 ld [hli],a
 ld a,d
 ld [hli],a
 ld a,4
 ld [hli],a
 ld a,1
 ld [hli],a
 dec c
 jr nz,.light
 ret
 ds (-@) & 15,0
Actors:
 INCBIN "actors.bin"
Colors:
 INCBIN "colors.bin"

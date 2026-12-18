SECTION "Entry", ROM0[$100]
 nop
 jp Boot
 ds $134-@,0
IF DEF(FOX_HOLLOW)
 db "FOX HOLLOW"
ELSE
 db "RIDGE"
ENDC
 ds $143-@,0
IF DEF(DMG)
 db 0,0,0,0,$19
ELSE
 db $c0,0,0,0,$19
ENDC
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
IF DEF(DMG)
 ld a,$e4
 ldh [$ff47],a
 ld a,$2c
 ldh [$ff48],a
 ld hl,Patterns
 ld de,$8800
 ld bc,2048
 call Copy
 xor a
ELSE
 ld a,$80
 ldh [$ff68],a
 ld hl,Colors
 ld b,64
.bg
 ld a,[hli]
 ldh [$ff69],a
 dec b
 jr nz,.bg
 ld a,$80
 ldh [$ff6a],a
 ld b,32
.obj
 ld a,[hli]
 ldh [$ff6b],a
 dec b
 jr nz,.obj
 xor a
 ldh [$ff4f],a
ENDC
 ld [$c017],a
 ld hl,Actors+4096
 ld de,$8080
 ld bc,16
 call Copy
IF DEF(FOX_HOLLOW)
 ld hl,Beasts
 ld de,$8090
 ld bc,32
 call Copy
ENDC
 ld hl,PushOam
 ld de,$ff80
 ld bc,PushOamEnd-PushOam
 call Copy
 ld hl,$c100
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
 ld a,$33
 ldh [$ff25],a
Reset:
 xor a
 ld [$c012],a
IF DEF(FOX_HOLLOW)
 ld [$c040],a ; zone
 ld [$c042],a ; grace after hit
 ld a,$ff
 ld [$c043],a
 ld a,3
 ld [$c041],a ; lives
 xor a
ENDC
 ld [$c028],a
 ld [$c013],a
 ld [$c016],a
 ld a,[spotLo]
 ld [$c010],a
 ld a,[spotHi]
 ld [$c011],a
 xor a
 ld [$c014],a
 ld a,2
 ld [$c014],a
 xor a
 ld [$c015],a
 ld [$c018],a
 ld [$c022],a
 ld [$c023],a
Refresh:
 ; MBC5 page = 1 + yaw. Alternate tile banks and map bases.
 ld a,[$c012]
 inc a
 ld [$2000],a
IF DEF(DMG)
 ; Four 192-byte map bursts during blanking. Then use 112 HBlanks
 ; per frame to stage 28 patterns in the other LCDC addressing window.
 ld a,[$c017]
 xor 1
 ld [$c017],a
 add a
 add a
 add $98
 ld d,a
 ld e,0
 ld hl,$4000
 ld a,4
 ld [$c030],a
 ld a,[$c017]
 swap a
 add $81
 ld [$c031],a
 xor a
 ld [$c032],a
.part
 call WaitVBlank
 REPT 3
  REPT 64
   ld a,[hli]
   ld [de],a
   inc e
  ENDR
  jr nz,:+
  inc d
:
 ENDR
 push hl
 push de
 ld a,[$c031]
 ld d,a
 ld a,[$c032]
 ld e,a
 ld hl,$4300
 ld a,[$c030]
 ld c,a
 ld a,4
 sub c
 ld bc,448
 jr z,.ready
.offset
 add hl,bc
 dec a
 jr nz,.offset
.ready
 ld b,112
 ; Synchronize to transfer, then wait for mode 0. Four writes
 ; (96 clocks) complete before the next line's pixel transfer.
.transfer
 ldh a,[$ff41]
 and 3
 cp 3
 jr nz,.transfer
.hblank
 ldh a,[$ff41]
 and 2
 jr nz,.hblank
 REPT 4
  ld a,[hli]
  ld [de],a
  inc de
 ENDR
 dec b
 jr nz,.transfer
 ld a,d
 ld [$c031],a
 ld a,e
 ld [$c032],a
 call Music
 pop de
 pop hl
 ld a,[$c030]
 dec a
 ld [$c030],a
 jp nz,.part
ELSE
 dec a
 and 1
 ld [$c017],a
 ldh [$ff4f],a
 call WaitVBlank
 ld de,$8200
 ld hl,$4000
 ld a,111
 call Dma
 call WaitVBlank
 ld de,$8900
 ld hl,$4700
 ld a,111
 call Dma
 call WaitVBlank
 xor a
 ldh [$ff4f],a
 ld a,[$c017]
 or a
 ld de,$9800
 jr z,.map
 ld de,$9c00
.map
 ld hl,$4e00
 ld a,47
 call Dma
 ld a,1
 ldh [$ff4f],a
 ld hl,$5100
 ld a,47
 call Dma
 xor a
 ldh [$ff4f],a
ENDC
Loop:
IF DEF(FOX_HOLLOW)
 call Hunt
IF !DEF(DMG)
 ld a,[$c043]
 ld b,a
 ld a,[$c040]
 cp b
 jr z,.sameSeason
 ld [$c043],a
 ld hl,Colors
 or a
 jr z,.season
 ld hl,Colors+96
 dec a
 jr z,.season
 ld hl,Colors+160
.season
 call WaitVBlank
 ld a,$80
 ldh [$ff68],a
 ld b,64
.ink
 ld a,[hli]
 ldh [$ff69],a
 dec b
 jr nz,.ink
.sameSeason
ENDC
 ld a,[$c013]
 cp 127
 jr nz,.continue
 xor a
 ld [$c015],a
 ld [$c016],a
.continue
ENDC
 call Draw
 call WaitVBlank
 ld a,[$c017]
 or a
 ld a,$93
 jr z,.flip
IF DEF(DMG)
 ld a,$8b
ELSE
 ld a,$9b
ENDC
.flip
 ldh [$ff40],a
 ld a,[$c019]
 ldh [$ff43],a
 ld a,[$c01a]
 ldh [$ff42],a
 ld a,[$c024]
 ld l,a
 ld h,0
 add hl,hl
 add hl,hl
 add hl,hl
 add hl,hl
 add hl,hl
 add hl,hl
 add hl,hl
 ld de,Actors
 add hl,de
 ld de,$8000
IF DEF(DMG)
 REPT 128
  ld a,[hli]
  ld [de],a
  inc e
 ENDR
ELSE
 ld a,7
 call Dma
ENDC
 call $ff80
 call Music
 ld a,$10
 call Pad
 bit 3,a
 jp nz,Reset
IF DEF(FOX_HOLLOW)
 ld b,a
 ld a,[$c041]
 or a
 jp z,Loop
 ld a,[$c013]
 cp 127
 jp z,Loop
 ld a,b
ENDC
 ld b,a
 ld a,[$c022]
 cpl
 and b
 ld c,a
 ld a,b
 ld [$c022],a
 ld hl,$c015
 ld a,[hl]
 or a
 jr z,.ready
 dec [hl]
 jr .orbit
.ready
 bit 0,c
 jr z,.orbit
 ld [hl],24
 ld a,$80
 ldh [$ff11],a
 ld a,$93
 ldh [$ff12],a
 ld a,$00
 ldh [$ff13],a
 ld a,$86
 ldh [$ff14],a
.orbit
 ld a,b
 and 6
 jr z,.walk
 ld hl,$c012
 bit 1,b
 jr z,.back
 inc [hl]
 jr .mask
.back
 dec [hl]
.mask
 ld a,[hl]
 and 63
 ld [hl],a
 jp Refresh
.walk
 ld hl,$c016
 ld a,[hl]
 or a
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
 ld a,l
 sub LOW(directions)
 and 3
 ld [$c014],a
 ld a,[$c012]
 ld [$c028],a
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
 cp 255
 jp z,Loop
 sub b
 add 40
 ld b,a
 ld a,[$c015]
 or a
 ld a,b
 jr z,.floor
 cp 80
 jr .test
.floor
 cp 55
.test
 jp nc,Loop
 ld a,[$c023]
 xor 1
 ld [$c023],a
 ld a,l
 ld [$c010],a
 ld a,h
 and 3
 ld [$c011],a
 ld a,7
 ld [$c016],a
IF !DEF(FOX_HOLLOW)
 ld c,7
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
ENDC
 jp Loop
; Run DMA from HRAM, keeping sprite updates atomic during VBlank.
PushOam:
 ld a,$c1
 ldh [$ff46],a
 ld a,40
.delay
 dec a
 jr nz,.delay
 ret
PushOamEnd:
Music:
 ld hl,$c018
 inc [hl]
 ld a,[hl]
 and 15
 ret nz
 ld a,[hl]
 swap a
 ld e,a
 ld d,0
 ld hl,Melody
 add hl,de
 ld a,$80
 ldh [$ff16],a
 ld a,$62
 ldh [$ff17],a
 ld a,[hl]
 ldh [$ff18],a
 ld a,$87
 ldh [$ff19],a
 ret
Melody: db 5,56,89,56,33,89,114,89,56,106,130,106,5,33,56,89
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
IF DEF(FOX_HOLLOW)
 ; Three keys, three moving bats and a portal.
 ld a,c
 cp 7
 jr nz,.key
 ld hl,498
 ret
.key
 cp 4
 jr c,.index
 sub 3
.index
 ld e,a
 ld a,[$c040]
 ld l,a
 add a
 add l
 add e
 dec a
 add a
 ld e,a
 ld hl,Dens
 add hl,de
 ld a,[hli]
 ld h,[hl]
 ld l,a
 ld a,c
 cp 4
 ret c
 ld a,[$c018]
 swap a
 add c
 and 3
 ret z
 cp 2
 ret z
 inc hl
 cp 1
 ret z
 dec hl
 dec hl
 ret
ELSE
 ld hl,spotLo
 add hl,de
 ld a,[hl]
 ld hl,spotHi
 add hl,de
 ld h,[hl]
 ld l,a
 ret
ENDC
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
 cp 8
 jr c,.end
 sub 8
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
 ; Keep a 160 x 144 viewport inside the full 256 x 192 terrain.
 ld a,[$c01b]
 sub 80
 jr nc,.x0
 xor a
.x0
 cp 97
 jr c,.x1
 ld a,96
.x1
 ld [$c019],a
 ld b,a
 ld a,[$c01b]
 sub b
 ld d,a
 ld a,[$c01c]
 sub 83
 jr nc,.y0
 xor a
.y0
 cp 49
 jr c,.y1
 ld a,48
.y1
 ld [$c01a],a
 ld b,a
 ld a,[$c01c]
 sub b
 ld e,a
 ld a,e
 ld [$c027],a
 ld a,[$c014]
 ld c,a
 ld b,0
 ; Preserve the fox's heading in world space during camera rotation.
 ld hl,Facing
 add hl,bc
 ld a,[$c012]
 ld c,a
 ld a,[$c028]
 sub c
 add 8
 swap a
 and 3
 add [hl]
 and 3
 ld c,a
 ld hl,Poses
 add hl,bc
 ld b,[hl]
 ld a,[$c015]
 or a
 jr z,.ground
 ld c,a
 ld hl,Arc
 ld a,b
 add 2
 ld b,0
 add hl,bc
 ld b,a
 ld a,e
 sub [hl]
 ld e,a
 ld a,[hl]
 srl a
 srl a
 srl a
 ld c,a
 ld a,[$c01e]
 jr z,.clip
.shift
 srl a
 dec c
 jr nz,.shift
 jr .clip
.ground
 ld a,[$c016]
 or a
 jr z,.wade
 cp 6
 jr nc,.wade
 cp 2
 jr c,.wade
 dec e
 ld a,[$c023]
 add a
 inc a
 add b
 ld b,a
.wade
 ld a,[$c01d]
 or a
 jr z,.dry
 ld a,b
 add 16
 ld b,a
 inc e
 inc e
 inc e
 inc e
.dry
 ld a,[$c01e]
.clip
 ld [$c026],a
 ld a,b
 ld [$c024],a
 ld b,0
 ld hl,$c100
 ld c,6
.actor
 ld a,[$c026]
 bit 2,b
 jr nz,.feet
 bit 1,b
 jr nz,.torso
 and 64
 jr nz,.hide
 ld a,e
 sub 8
 jr .place
.torso
 and 8
 jr nz,.hide
 ld a,e
 jr .place
.feet
 and 2
 jr nz,.hide
 ld a,e
 add 8
 jr .place
.hide
 xor a
.place
 ld [hli],a
 ld a,d
 bit 0,b
 jr z,.left
 add 8
.left
 ld [hli],a
 ld a,b
 ld [hli],a
 and 4
 srl a
 ld [hli],a
 inc b
 dec c
 jr nz,.actor
 ; Draw the contact shadow at ground level, even during jumps.
 ld c,2
.shadow
 ld a,[$c01e]
 and 1
 jr nz,.covered
 ld a,[$c027]
 add 12
.covered
 ld [hli],a
 ld a,d
 ld [hli],a
 add 8
 ld d,a
 ld a,b
 inc b
 ld [hli],a
 ld a,3
 ld [hli],a
 dec c
 jr nz,.shadow
 ld c,7
.light
 call Spot
 ld a,[$c013]
 and b
 jr z,.world
 ld a,c
 add a
 add a
 add a
 add 5
 ld d,a
 ld e,20
 ld a,[$c013]
 cp 127
 jr nz,.gem
 ld a,[$c018]
 srl a
 srl a
 add c
 and 7
 add e
 ld e,a
 jr .gem
.world
IF DEF(FOX_HOLLOW)
 ld a,c
 cp 7
 jr nz,.visible
 ld a,[$c013]
 and 7
 cp 7
 ld d,0
 ld e,0
 jr nz,.gem
.visible
ENDC
 call Lookup
 ld a,[$c019]
 ld b,a
 ld a,[$c01b]
 sub b
 add 4
 ld d,a
 ld a,[$c01e]
 and 2
 ld e,0
 jr nz,.gem
 ld a,[$c01a]
 ld b,a
 ld a,[$c018]
 srl a
 srl a
 srl a
 and 1
 sub b
 ld b,a
 ld a,[$c01c]
 add b
 add 6
 ld e,a
.gem
 ld a,c
 add a
 add a
 add 28
 ld l,a
 ld h,$c1
 ld a,e
 ld [hli],a
 ld a,d
 ld [hli],a
IF DEF(FOX_HOLLOW)
 ld a,c
 cp 4
 ld a,8
 jr c,.tile
 ld a,c
 cp 7
 ld a,9
 jr nz,.tile
 ld a,[$c040]
 cp 2
 ld a,10
 jr nz,.tile
 ld a,[$c018]
 rrca
 rrca
 rrca
 and 1
 add 9
.tile
 ld [hli],a
 ld a,1
 ld [hli],a
 dec c
 jp nz,.light
 ld hl,$c13c
 ld c,3
.life
 ld a,[$c041]
 cp c
 ld a,20
 jr nc,.heart
 xor a
.heart
 ld [hli],a
 ld a,c
 add a
 add a
 add a
 add 109
 ld [hli],a
 ld a,8
 ld [hli],a
 ld a,1
 ld [hli],a
 dec c
 jr nz,.life
 ld a,[$c040]
 inc a
 ld c,a
 ld b,3
.zone
 ld a,c
 or a
 jr z,.off
 dec c
 ld a,30
.off
 ld [hli],a
 ld a,b
 add a
 add a
 add a
 add 109
 ld [hli],a
 ld a,10
 ld [hli],a
 ld a,1
 ld [hli],a
 dec b
 jr nz,.zone
ELSE
 ld a,8
 ld [hli],a
 ld a,1
 ld [hli],a
 dec c
 jr nz,.light
ENDC
 ret
IF DEF(FOX_HOLLOW)
Dens: dw 569,372,267,486,683,788,730,267,683
Beasts:
 db $81,$81,$c3,$81,$ff,$c3,$ff,$99,$7e,$5a,$3c,$24,$18,$18,0,0
 db $3c,$3c,$7e,$42,$c3,$81,$db,$81,$db,$81,$c3,$81,$7e,$42,$3c,$3c
Hunt:
 ld a,[$c041]
 or a
 ret z
 ld a,[$c013]
 cp 127
 ret z
 ld hl,$c042
 ld a,[hl]
 or a
 jr z,.hunt
 dec [hl]
.hunt
 ld c,7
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
 ld a,c
 cp 7
 jr nz,.item
 ld a,[hl]
 and 7
 cp 7
 ret nz
 ld a,[$c040]
 cp 2
 jr z,.guard
 inc a
 ld [$c040],a
 xor a
 ld [hl],a
 jp .sound
.item
 cp 4
 jr c,.get
.guard
 ld a,[$c015]
 or a
 jr nz,.stomp
 ld a,[$c042]
 or a
 jr nz,.next
 ld a,96
 ld [$c042],a
 ld hl,$c041
 dec [hl]
 jr .sound
.stomp
 ld a,c
 cp 7
 jr nz,.get
 ld b,127
.get
 ld a,[hl]
 or b
 ld [hl],a
.sound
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
 ret
ENDC
Facing: db 1,3,0,2
Poses: db 8,0,12,4
Arc: db 0,2,4,5,7,8,10,11,12,13,14,14,15,15,16,16,16,16,16,15,15,14,14,13,12,11,10,8,7,5,4,2,0
 ds (-@) & 15,0
Actors:
 INCBIN "actors.bin"
IF DEF(DMG)
Patterns:
 INCBIN "patterns.bin"
ELSE
Colors:
 INCBIN "colors.bin"
ENDC

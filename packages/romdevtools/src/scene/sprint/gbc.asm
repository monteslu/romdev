SECTION "Entry", ROM0[$100]
 nop
 jp Boot
 ds $134-@,0
 db "REEF RUSH"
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
IF !DEF(DMG)
 ; Double speed fits the sky and its attributes in one VBlank.
 ld a,$30
 ldh [$ff00],a
 ld a,1
 ldh [$ff4d],a
 stop
ENDC
DEF Xpos EQU $c000
DEF Thrust EQU $c019
DEF Travel EQU $c01a
DEF Lean EQU $c01b
DEF Ypos EQU $c001
DEF Face EQU $c002
DEF Dive EQU $c003
DEF Tick EQU $c004
DEF Page EQU $c005
DEF Rx EQU $c006
DEF Ry EQU $c007
DEF SplashSize EQU $c008
DEF Age EQU $c009
IF DEF(DMG)
 ld a,$1b
 ldh [$ff47],a
 ld a,$2c
 ldh [$ff48],a
 ld a,$1c
 ldh [$ff49],a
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
 ld b,16
.obj
 ld a,[hli]
 ldh [$ff6b],a
 dec b
 jr nz,.obj
 ld a,1
 ldh [$ff4f],a
 ld hl,Attributes
 ld de,$9800
 ld bc,576
 call Copy
 ld hl,Attributes
 ld de,$9c00
 ld bc,576
 call Copy
 xor a
 ldh [$ff4f],a
ENDC
 ld hl,Patterns
 ld de,$8800
 ld bc,4096
 call Copy
 ld hl,Actors
 ld de,$8000
 ld bc,1152
 call Copy
 ld a,1
 ld [$2000],a
 ld hl,$4000
 ld de,$9800
 ld bc,576
 call Copy
 ld hl,$4000
 ld de,$9c00
 ld bc,576
 call Copy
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
 ld a,$81
 ldh [$ff40],a
 ld a,$80
 ldh [$ff26],a
 ld a,$77
 ldh [$ff24],a
 ld a,$33
 ldh [$ff25],a
Reset:
 xor a
 ld [Tick],a
 ld [$c00a],a
 ld [$c00b],a
 ld [$c00c],a
 ld [$c012],a
 ld [$c013],a
 ld [$c014],a
 ld [$c00d],a
 ld [$c00e],a
 ld [$c00f],a
 ld [Face],a
 ld [Page],a
 ld [Dive],a
 ld [SplashSize],a
 ld [$c018],a
 ld [Thrust],a
 ld [Travel],a
 ld a,2
 ld [Lean],a
 ld a,32
 ld [$c010],a
 ld a,106
 ld [$c011],a
 ld a,80
 ld [Xpos],a
 ld a,112
 ld [Ypos],a
 call Splash
Loop:
 ld a,$20
 call Pad

 ld b,a
 ld [$c015],a
 xor a
 ld [Face],a
 ld hl,Lean
 bit 0,b
 jr z,.left
 ld a,[hl]
 cp 4
 jr nc,.slide
 inc [hl]
 jr .slide
.left
 bit 1,b
 jr z,.ease
 ld a,[hl]
 or a
 jr z,.slide
 dec [hl]
 jr .slide
.ease
 ld a,[hl]
 cp 2
 jr z,.up
 jr c,.recover
 dec [hl]
 jr .slide
.recover
 inc [hl]
.slide
 ld a,[hl]
 cp 2
 jr z,.up
 ld a,1
 jr nc,.leaning
 ld a,3
.leaning
 ld [Face],a
 ld a,[Xpos]
 add [hl]
 sub 2
 cp 11
 jr nc,.bound
 ld a,11
.bound
 cp 150
 jr c,.saveX
 ld a,149
.saveX
 ld [Xpos],a
.up
 ld a,$10
 call Pad
 bit 3,a
 jp nz,Reset
 and 3
 jr nz,.gas
 bit 2,b
 jr nz,.gas
 ld a,[SplashSize]
 or a
 jr nz,.idle
 ld hl,Thrust
 ld a,[hl]
 or a
 jp z,.gate
 bit 3,b
 jr z,.glide
 dec [hl]
 jr z,.motion
 dec [hl]
 jr .motion
.glide
 ld a,[Ypos]
 cp 112
 jr c,.drag
 ld a,[Tick]
 and 1
 jr nz,.motion
.drag
 dec [hl]
 jr .motion
.idle
 ld a,1
 ld [$c00c],a
 jp .compose
.gas
 ld a,[$c00c]
 or a
 jp nz,Reset
 ld a,[SplashSize]
 or a
 jp nz,.compose
 ld hl,Thrust
 ld a,[hl]
 cp 8
 jr nc,.motion
 inc [hl]
.motion
 ; Original Game Boy needs three blanks per step, Color only two.
 ld b,8
 ld a,[$c00a]
 ld c,a
 ld a,[$c00e]
 or c
 jr z,.distance
IF DEF(DMG)
 ld b,16
ELSE
 ld b,24
ENDC
.distance
 ld a,[Travel]
 add [hl]
 cp b
 jr nc,.moving
 ld [Travel],a
 jp .gate
.moving
 sub b
 ld [Travel],a
 call Turn
 ld hl,Age
 ; Drive through the landing spray with Down and the throttle.
 ld a,[$c014]
 or a
 jr z,.chain
 ld a,[$c015]
 and 11
 cp 8
 jr z,.surge
.chain
 ld a,[$c00f]
 cp 4
 jr c,.normal
 ld a,[Tick]
 and 3
 jr nz,.normal
.surge
 inc [hl]
 ld a,[hl]
 cp 24
 jr nc,.normal
 call Turn
 ld hl,Age
.normal
 inc [hl]
 ld a,[hl]
 cp 24
 jp c,.gate
 call GateLane
 add a
 add a
 add a
 add 80
 ld b,a
 ld a,[Xpos]
 sub b
 add 18
 cp 41
 ld a,1
 jr nc,.miss
 ld a,[Xpos]
 sub b
 add 15
 cp 33
 jr nc,.edge
 ld a,14
 ld [$c00d],a
.edge
 ld hl,$c00b
 inc [hl]
 ld hl,$c00f
 inc [hl]
 xor a
.miss
 ld [Dive],a
 or a
 jr z,.clearage
 xor a
 ld [$c00f],a
.clearage
 xor a
 ld [Age],a
 ld hl,$c00a
 inc [hl]
 ld a,[hl]
 cp 12
 jp c,.gate
 ld a,[$c00b]
 cp 9
 jr c,.end
 ld hl,$c00e
 inc [hl]
 ld a,[hl]
 cp 3
 jr nc,.end
 xor a
 ld [$c00a],a
 ld [$c00b],a
 jr .gate
.end
 ld a,24
 ld [SplashSize],a
 ld a,[$c00b]
 cp 9
 jr nc,.won
 ld a,1
 ld [Age],a
.won
 ld a,10
 ld [Rx],a
 ld a,9
 ld [Ry],a
 jp .compose
.gate
 call GateLane
 ld b,a
 ld a,[$c013]
 add b
 add 10
 ld [Rx],a
 ld a,[Age]
 srl a
 srl a
 add 7
 ld [Ry],a
 ld a,[Xpos]
 swap a
 and 15
 ld c,a
 ld a,[Tick]
 add c
 and 15
 ld e,a
 ld d,0
 ld hl,Heave
 add hl,de
 ld a,[hl]
 ld b,a
 ld a,[$c00d]
 or a
 jr nz,.aloft
 ld a,[Age]
 cp 21
 jr c,.level
 ld a,[Rx]
 add a
 add a
 add a
 ld c,a
 ld a,[Xpos]
 sub c
 add 14
 cp 29
 jr nc,.level
 ld a,[Age]
 sub 20
 add a
 ld c,a
 ld a,b
 sub c
 ld b,a
 jr .level
.aloft
 dec a
 ld [$c00d],a
 or a
 jr nz,.arc
 ld a,7
 ld [$c014],a
 xor a
.arc
 ld e,a
 ld d,0
 ld hl,Arc
 add hl,de
 ld a,b
 sub [hl]
 ld b,a
.level
 ld a,b
 ld [Ypos],a
.compose
 ld a,[Tick]
 inc a
 ld [$2000],a
 ld hl,$40c0
 ld de,$c2c0
 ld bc,384
 call Copy
 ld a,[SplashSize]
 ld b,a
 ld a,[Age]
 add b
 inc a
 ld [$2000],a
 ld hl,$4400
 ld a,[hli]
 or a
 jr z,.finish
 ld b,a
.patch
 ld a,[Rx]
 add [hl]
 inc hl
 sub 16
 ld c,a
 ld a,[Ry]
 add [hl]
 inc hl
 sub 8
 cp 6
 jr c,.skip
 cp 18
 jr nc,.skip
 ld e,a
 ld a,c
 cp 20
 jr nc,.skip
 ld a,e
 rrca
 rrca
 rrca
 ld d,a
 and $e0
 or c
 ld e,a
 ld a,d
 and 3
 add $c2
 ld d,a
 ld a,[hl]
 ld [de],a
.skip
 inc hl
 dec b
 jr nz,.patch
.finish
 call Draw
 ld a,[Page]
 xor 1
 ld [Page],a
 add a
 add a
 add $98
 ld d,a
 ld a,[$c012]
 inc a
 ld [$2000],a
IF !DEF(DMG)
 ld a,1
 ldh [$ff4f],a
 ld hl,$4240
 ld e,0
 call WaitVBlank
 REPT 6
   REPT 20
    ld a,[hli]
    ld [de],a
    inc de
   ENDR
   ld a,e
   add 12
   ld e,a
   ld a,l
   add 12
   ld l,a
   jr nc,:+
   inc h
:
 ENDR
 xor a
 ldh [$ff4f],a
ENDC
 ld hl,$4000
 ld e,0
IF DEF(DMG)
 call WaitVBlank
ENDC
 REPT 6
   REPT 20
    ld a,[hli]
    ld [de],a
    inc de
   ENDR
   ld a,l
   add 12
   ld l,a
   ld e,a
 ENDR
 ld hl,$c2c0
 ; Name tables have a 32-byte stride. Transfer the 20 visible
 ; columns only, six rows per vertical blank on both handhelds.
IF DEF(DMG)
 DEF batches EQU 2
 DEF rows EQU 6
ELSE
 DEF batches EQU 1
 DEF rows EQU 12
ENDC
 REPT batches
  call WaitVBlank
  REPT rows
   REPT 20
    ld a,[hli]
    ld [de],a
    inc de
   ENDR
   ld a,l
   add 12
   ld l,a
   ld e,a
   jr nc,:+
   inc h
   inc d
:
  ENDR
 ENDR
 call $ff80
 ld a,[Page]
 add a
 add a
 add a
 or $83
 ldh [$ff40],a
 call Music
 ld a,[Tick]
 inc a
 cp 48
 jr nz,.store
 xor a
.store
 ld [Tick],a
 jp Loop
Splash:
 ld a,[Xpos]
 rrca
 rrca
 rrca
 and 31
 ld [Rx],a
 ld a,[Ypos]
 rrca
 rrca
 rrca
 and 31
 ld [Ry],a
 xor a
 ld [Age],a
 ret
GateLane:
 ld a,[$c00a]
 ld e,a
 ld d,0
 ld hl,Lanes
 add hl,de
 ld a,[$c00e]
 cp 1
 ld a,[hl]
 ret nz
 cpl
 inc a
 ret
Lanes:
 db 0,-2,1,2,0,-1,1,2,-1,-2,0,1
Heave: db 112,113,114,115,115,114,113,111,110,110,111,112,113,113,112,111
Turn:
 ld a,[$c00a]
 ld e,a
 ld d,0
 ld h,d
 ld l,e
 add hl,hl
 add hl,de
 add hl,hl
 add hl,hl
 add hl,hl
 ld a,[Age]
 ld e,a
 add hl,de
 ld d,h
 ld e,l
 ld hl,TurnTable
 add hl,de
 ld a,[hl]
 dec a
 ld c,a
 ld hl,PushTable
 add hl,de
 ld b,[hl]
 ld hl,LookTable
 add hl,de
 ld a,[$c00e]
 cp 1
 jr nz,.normal
 xor a
 sub b
 ld b,a
 ld a,c
 or a
 jr z,.normal
 ld a,48
 sub c
 ld c,a
.normal
 ld a,c
 ld [$c012],a
 ld a,[hl]
 add 8
 sra a
 sra a
 sra a
 sra a
 ld c,a
 ld a,[$c00e]
 cp 1
 ld a,c
 jr nz,.save
 xor a
 sub c
.save
 ld [$c013],a
 ld a,[Xpos]
 sub b
 cp 12
 jr nc,.high
 ld a,12
.high
 cp 148
 jr c,.store
 ld a,148
.store
 ld [Xpos],a
 ret
Draw:
 ld a,[$c014]
 or a
 jr z,.dry
 dec a
 ld [$c014],a
 srl a
 srl a
 add 6
 jr .sprite
.dry
 ld a,[Face]
 ld b,a
 add a
 add b
 ld b,a
 ld a,[Dive]
 or a
 jr z,.above
 ld a,2
 jr .pose
.above
 ld a,[Tick]
 rrca
 rrca
 and 1
.pose
 add b
.sprite
 ld b,a
 add a
 add b
 add a
 ld b,a
 ld hl,$c100
 ld c,0
.next
 ld a,[Ypos]
 sub 5
 ld d,a
 ld a,c
 and 6
 add a
 add a
 add d
 ld [hli],a
 ld a,c
 and 1
 add a
 add a
 add a
 ld d,a
 ld a,[Xpos]
 add d
 ld [hli],a
 ld a,b
 ld [hli],a
 inc b
 ld a,[Dive]
IF DEF(DMG)
 swap a
ENDC
 ld [hli],a
 inc c
 ld a,c
 cp 6
 jr nz,.next
 ret
; Run DMA from HRAM, keeping sprite updates atomic during VBlank.
PushOam:
 ld a,$c1
 ldh [$ff46],a
IF DEF(DMG)
 ld a,40
ELSE
 ld a,80
ENDC
.delay
 dec a
 jr nz,.delay
 ret
PushOamEnd:
Music:
 ld hl,$c018
 inc [hl]
 ld a,[hl]
 and 3
 ret nz
 ld a,[hl]
 rrca
 rrca
 and 31
 ld e,a
 ld d,0
 ; Rounded quarter-duty lead over a softer, octave-down pulse.
 ld hl,Melody
 add hl,de
 ld a,$40
 ldh [$ff16],a
 ld a,$51
 ldh [$ff17],a
 ld a,[hl]
 ldh [$ff18],a
 ld a,$86
 ldh [$ff19],a
 xor a
 ldh [$ff10],a
 ld a,$80
 ldh [$ff11],a
 ld a,$43
 ldh [$ff12],a
 ld hl,Bassline
 add hl,de
 ld a,[hl]
 ldh [$ff13],a
 ld a,$84
 ldh [$ff14],a
 ret
Melody:
 db 11,114,178,114,67,114,178,214, 178,114,67,11,67,114,67,11
 db 114,178,214,178,150,114,67,114, 178,114,67,11,67,150,114,67
Bassline:
 db 22,22,22,22,22,22,22,22, 134,134,134,134,134,134,134,134
 db 229,229,229,229,229,229,229,229, 134,134,134,134,134,134,134,134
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
Patterns:
 INCBIN "patterns.bin"
Actors:
 INCBIN "actors.bin"
Colors:
 INCBIN "colors.bin"
Attributes:
 INCBIN "attributes.bin"

Arc: db 0,8,14,19,23,26,28,28,27,25,22,18,13,6
Course: db 10,6,13,10,15,9,5,10,14,8,12,6

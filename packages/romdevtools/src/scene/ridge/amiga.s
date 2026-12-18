.text
.globl expand
| Write interleaved bitplanes with one word of padding at the left.
expand:
 movem.l %d2-%d4/%a2-%a3,-(%sp)
 movea.l 24(%sp),%a0
 lea atlas,%a1
 lea 0x1002,%a2
 moveq #31,%d2
1:
 moveq #11,%d3
2:
 move.b (%a0)+,%d4
 .rept 4
 rol.b #2,%d4
 move.w %d4,%d0
 and.w #3,%d0
 lsl.w #8,%d0
 move.b (%a0)+,%d0
 lsl.w #5,%d0
 lea (%a1,%d0.w),%a3
 .set off,0
 .rept 32
 move.b (%a3)+,off(%a2)
 .set off,off+50
 .endr
 addq.l #1,%a2
 .endr
 dbra %d3,2b
 lea 1552(%a2),%a2
 dbra %d2,1b
 movem.l (%sp)+,%d2-%d4/%a2-%a3
 rts

.text
.globl expand
expand:
 movem.l %d2-%d4/%a2-%a3,-(%sp)
 movea.l 24(%sp),%a0
 movea.l 28(%sp),%a2
 lea atlas,%a1
 moveq #27,%d2
 tst.w 32(%sp)
 beq 1f
 lea 560(%a0),%a0
 lea 8960(%a2),%a2
 moveq #71,%d2
1:
 | Render all ten tiles in one pass. Fixed displacements remove
 | the per-tile destination increments and inner loop.
 .set col,0
 .rept 10
 move.w (%a0)+,%d0
 lea (%a1,%d0.w),%a3
 .set off,col
 .rept 8
 move.l (%a3)+,off(%a2)
 .set off,off+40
 .endr
 .set col,col+4
 .endr
 lea 320(%a2),%a2
 dbra %d2,1b
 movem.l (%sp)+,%d2-%d4/%a2-%a3
 rts
.section .rodata
.balign 4
.globl maps
maps: .incbin "maps.bin"
atlas: .incbin "atlas.bin"
.globl stamp
stamp: .incbin "stamp.bin"
.globl hero
hero: .incbin "hero.bin"
.text
.globl drawHero
drawHero:
 movea.l 4(%sp),%a0
 movea.l 8(%sp),%a1
 movem.l %d2-%d4,-(%sp)
 moveq #36,%d4
1:
 movem.l (%a0)+,%d0-%d2
 .set offset,0
 .rept 4
 .irp mask,%d0,%d1,%d2
 move.l offset(%a1),%d3
 and.l \mask,%d3
 or.l (%a0)+,%d3
 move.l %d3,offset(%a1)
 .set offset,offset+4
 .endr
 .set offset,offset+28
 .endr
 lea 160(%a1),%a1
 dbra %d4,1b
 movem.l (%sp)+,%d2-%d4
 rts

.section .rodata
.globl banks
banks: .incbin "inlet.bin"

.globl strips
strips: .incbin "strips.bin"
.text
.globl stretch
stretch:
 movem.l %d2-%d7/%a2,-(%sp)
 movea.l 32(%sp),%a0
 movea.l 36(%sp),%a1
 move.w 40(%sp),%d2
 move.w 42(%sp),%d3
 move.w 44(%sp),%d4
 move.w 46(%sp),%d5
 move.w 48(%sp),%d6
 move.w 50(%sp),%d7
1:
 move.w %d6,%d0
 lsr.w #8,%d0
 mulu.w %d5,%d0
 lea (%a0,%d0.w),%a2
 move.w %d2,%d1
2:
 move.b (%a2)+,%d0
 beq 3f
 cmpi.b #-1,%d0
 beq 4f
 and.b %d0,(%a1)
 and.b %d0,40(%a1)
 and.b %d0,80(%a1)
 and.b %d0,120(%a1)
 move.b (%a2)+,%d0
 or.b %d0,(%a1)
 move.b (%a2)+,%d0
 or.b %d0,40(%a1)
 move.b (%a2)+,%d0
 or.b %d0,80(%a1)
 move.b (%a2)+,%d0
 or.b %d0,120(%a1)
 bra 5f
3:
 move.b (%a2)+,(%a1)
 move.b (%a2)+,40(%a1)
 move.b (%a2)+,80(%a1)
 move.b (%a2)+,120(%a1)
 bra 5f
4:
 addq.l #4,%a2
5:
 addq.l #1,%a1
 dbra %d1,2b
 adda.w %d4,%a1
 add.w %d7,%d6
 dbra %d3,1b
 movem.l (%sp)+,%d2-%d7/%a2
 rts

.globl cliff
cliff:
 movea.l 4(%sp),%a0
 movea.l 8(%sp),%a1
 move.w 12(%sp),%d0
 move.w 14(%sp),%d1
 movem.l %d2-%d3/%a2,-(%sp)
 moveq #0,%d2
1:
 move.w %d2,%d3
 lsr.w #6,%d3
 and.w #252,%d3
 lea (%a0,%d3.w),%a2
 move.b (%a2)+,(%a1)
 move.b (%a2)+,40(%a1)
 move.b (%a2)+,80(%a1)
 move.b (%a2),120(%a1)
 suba.w #160,%a1
 add.w %d1,%d2
 dbra %d0,1b
 movem.l (%sp)+,%d2-%d3/%a2
 rts

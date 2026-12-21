@ Ridge's IWRAM strip approach turned vertically for a perspective wall.
@ r0 = bottom destination, r1 = 64 packed pairs, r2 = height, r3 = UV step.
.pushsection .iwram,"ax",%progbits
.arm
.align 2
.global bankStrip
.type bankStrip,%function
bankStrip:
  stmfd sp!,{r4,r5}
  mov r4,#0
  subs r2,r2,#4
  bmi 2f
1:
  .rept 4
  mov r5,r4,lsr #10
  add r5,r1,r5,lsl #1
  ldrh ip,[r5]
  add r4,r4,r3
  strh ip,[r0],#-240
  .endr
  subs r2,r2,#4
  bpl 1b
2:
  adds r2,r2,#4
  beq 4f
3:
  mov r5,r4,lsr #10
  add r5,r1,r5,lsl #1
  ldrh ip,[r5]
  add r4,r4,r3
  strh ip,[r0],#-240
  subs r2,r2,#1
  bne 3b
4:
  ldmfd sp!,{r4,r5}
  bx lr
.size bankStrip,.-bankStrip
.popsection

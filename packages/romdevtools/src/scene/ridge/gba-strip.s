@ Expand 60 four-pixel columns in IWRAM. Read each tile once, then
@ splice its left edge into the previous one for pixel-precise scroll.
.pushsection .iwram,"ax",%progbits
.arm
.align 2
.global strip
.type strip,%function
strip:
 stmfd sp!,{r4-r11,lr}
 rsb ip,r3,#32
 ldrh lr,[r1],#2
 add lr,r2,lr,lsl #4
 ldmia lr,{r4-r7}
 .rept 60
 ldrh lr,[r1],#2
 add lr,r2,lr,lsl #4
 ldmia lr,{r8-r11}
 mov r4,r4,lsr r3
 orr r4,r4,r8,lsl ip
 str r4,[r0]
 mov r4,r8
 mov r5,r5,lsr r3
 orr r5,r5,r9,lsl ip
 str r5,[r0,#240]
 mov r5,r9
 mov r6,r6,lsr r3
 orr r6,r6,r10,lsl ip
 str r6,[r0,#480]
 mov r6,r10
 mov r7,r7,lsr r3
 orr r7,r7,r11,lsl ip
 str r7,[r0,#720]
 mov r7,r11
 add r0,r0,#4
 .endr
 ldmfd sp!,{r4-r11,lr}
 bx lr
.size strip,.-strip
.popsection

# Fixed-address homebrew ELF. Paint a teal framebuffer and a moving coral band.
# Each row occupies 512 pixels in VRAM, of which the first 480 are visible.
.set noreorder
.text
.globl _start
_start:
  move $a0, $zero
  li $a1, 480
  jal set_mode
  li $a2, 272
  li $s0, 0x44000000
  li $t1, 0xff886610
  li $t2, 512*272
  move $t0, $s0
fill:
  sw $t1, 0($t0)
  addiu $t2, $t2, -1
  bnez $t2, fill
  addiu $t0, $t0, 4
  move $a0, $s0
  li $a1, 512
  li $a2, 3
  jal set_buffer
  move $a3, $zero
  # Reserve a channel and play one short mono cue.
  li $a0, -1
  li $a1, 2048
  jal reserve
  li $a2, 16
  move $a0, $v0
  li $a1, 0x6000
  li $a2, 0x6000
  la $a3, cue
  jal output
  nop
  addiu $sp, $sp, -32
  li $s1, 0
frame:
  jal wait_vblank
  nop
  move $a0, $sp
  jal peek
  li $a1, 1
  lw $t4, 4($sp)
  andi $t4, $t4, 0x4000
  sll $t0, $s1, 2
  addu $t0, $t0, $s0
  li $t1, 0xff886610
  li $t2, 0xff4466ff
  beqz $t4, released
  nop
  li $t2, 0xff60f030
released:
  li $t3, 272
draw:
  sw $t1, 0($t0)
  sw $t2, 128($t0)
  addiu $t3, $t3, -1
  bnez $t3, draw
  addiu $t0, $t0, 2048
  addiu $s1, $s1, 1
  slti $t0, $s1, 448
  bnez $t0, frame
  nop
  b frame
  move $s1, $zero

.align 2
set_mode:
  jr $ra
  nop
set_buffer:
  jr $ra
  nop
wait_vblank:
  jr $ra
  nop

peek:
  jr $ra
  nop
reserve:
  jr $ra
  nop
output:
  jr $ra
  nop

.section .rodata.sceModuleInfo,"a"
  .short 0, 0x0100
  .ascii "FrameProbe"
  .space 18
  .word 0, 0, 0, imports, imports_end
.section .rodata,"a"
.align 2
imports:
  .word display
  .short 0, 0x4001
  .byte 5, 0
  .short 3
  .word nids, set_mode
  .word ctrl
  .short 0, 0x4001
  .byte 5, 0
  .short 1
  .word pad_nids, peek
  .word audio
  .short 0, 0x4001
  .byte 5, 0
  .short 2
  .word sound_nids, reserve
imports_end:
pad_nids:
  .word 0x3a622550
sound_nids:
  .word 0x5ec81c55, 0xe2d56b2d
nids:
  .word 0x0e20f177, 0x289d82fe, 0x984c27e7
display:
  .asciz "sceDisplay"
ctrl:
  .asciz "sceCtrl"
audio:
  .asciz "sceAudio"
.align 6
cue:
  .rept 16
    .rept 64
      .short 4096
    .endr
    .rept 64
      .short -4096
    .endr
  .endr

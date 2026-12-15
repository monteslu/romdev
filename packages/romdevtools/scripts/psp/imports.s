.set noreorder
.text
.globl set_mode,set_buffer,wait_vblank,peek,reserve,output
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
  .ascii "SunsetRush"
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

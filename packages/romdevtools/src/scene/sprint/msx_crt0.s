.module msx_crt0
.globl _main
.area _HEADER (ABS)
.org 0x4000
.db 0x41,0x42
.dw _main
.dw 0,0,0,0,0,0
.area _CODE

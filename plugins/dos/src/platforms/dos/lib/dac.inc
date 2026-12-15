; Wait for a rising edge of the VGA vertical blank bit.
retrace:
    mov dx,3dah
.high:
    in al,dx
    test al,8
    jnz .high
.low:
    in al,dx
    test al,8
    jz .low
    ret

; The 256-byte cosine table stores DAC component values in the range 0..63.
; Rotate by changing the first palette index, wrapping at 255.
palette:
    mov dx,3c8h
    mov al,[phase]
    out dx,al
    inc dx
    xor bx,bx
.next:
    mov al,[wave+bx]
    out dx,al
    add bl,48
    mov al,[wave+bx]
    out dx,al
    add bl,69
    mov al,[wave+bx]
    out dx,al
    sub bl,117
    inc bl
    jnz .next
    ret

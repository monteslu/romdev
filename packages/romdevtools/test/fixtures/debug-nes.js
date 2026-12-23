// NROM-128 with CHR RAM. Keep a real JSR on the stack and write zero page
// repeatedly so the debugger tests can run on a fresh checkout.
export const subroutine = 0x8100;
export function debugNes() {
  const image = new Uint8Array(16 + 16384);
  image.set([0x4e, 0x45, 0x53, 0x1a, 1]);
  const prg = image.subarray(16);
  prg.set([0x78, 0xd8, 0xa2, 0xff, 0x9a, // SEI, CLD, LDX #$ff, TXS
    0x20, subroutine & 255, subroutine >> 8, 0x4c, 0x05, 0x80]); // JSR, loop
  prg.set([0xa9, 1, 0x85, 0x12, 0x85, 0x13, 0x60], subroutine - 0x8000);
  prg.set([0, 0x80, 0, 0x80, 0, 0x80], 0x3ffa);
  return image;
}

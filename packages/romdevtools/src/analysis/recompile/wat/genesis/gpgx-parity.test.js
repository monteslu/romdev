// Genesis behaviours checked against genesis_plus_gx itself: each synthetic
// cart is built through the real build path and compared with the reference
// core frame by frame (work RAM, VRAM, CRAM, VSRAM, Z80 RAM and the 68000
// state block), see ../sms/gpgx-parity.js. Tiny synthetic ROMs only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gpgxParity, divergenceText } from "../sms/gpgx-parity.js";
import { W, L, mdImage, T, moveBImm, readB, readW, writeB, writeW, vreg, vcmd, vramAt, vdata } from "../../../../../test/helpers/genesis-parity.js";

test("a pad the header declares 6-button ('6' in \$190) answers the TH-count protocol; the second pad is read too", T, async () => {
  // TH output on both ports; once a frame, 4 x (TH=1 read, TH=0 read) on
  // each port: the 3rd low shows the 6-button signature, the 4th high
  // X/Y/Z/MODE (gpgx gamepad.c). Then wait a frame (the counter times out).
  const burst = (data) => {
    const b = [];
    for (let k = 0; k < 4; k++) b.push(...moveBImm(0x40, data), ...readB(data), ...moveBImm(0x00, data), ...readB(data));
    return b;
  };
  const head = [...moveBImm(0x40, 0xa10009), ...moveBImm(0x40, 0xa1000b)];
  const loop = [...W(0x41f9), ...L(0xff0000), ...burst(0xa10003), ...burst(0xa10005),
    ...W(0x3039), ...L(0xc00004), ...W(0x0800, 3, 0x66f4),   // w1: wait until out of vblank
    ...W(0x3039), ...L(0xc00004), ...W(0x0800, 3, 0x67f4)];  // w2: wait until vblank
  const prog = [...head, ...loop, ...W(0x6000, (-(loop.length + 2)) & 0xffff)];
  const input = "3:l:10,20:x:10,30:r+select:10,40:y+b:10,6:down:30,8:p2right+p2a+p2l:30,45:p2start+p2x:10";
  for (const io of ["J6", "J"]) {
    const r = await gpgxParity({ platform: "genesis", rom: mdImage(prog, { io }), input, maxFrames: 60 });
    assert.equal(r.diverged, false, `${io}: ${divergenceText(r)}`);
  }
});

test("ROM loading as gpgx's load_rom: .smd copier header and interleave, byte-swapped dumps, 64KB minimum mirror", T, async () => {
  // reads $8000 (above a 32KB ROM: $FF padding up to 64KB on gpgx) and a word of ROM
  const code = [...W(0x41f9), ...L(0xff0000), ...readB(0x8000), ...readB(0x00c000), ...readW(0x200), ...W(0x60fe)];
  const small = mdImage(code, { size: 0x8000 });
  const r0 = await gpgxParity({ platform: "genesis", rom: small, maxFrames: 3 });
  assert.equal(r0.diverged, false, `32KB: ${divergenceText(r0)}`);
  const plain = mdImage(code);
  // .smd: 512-byte header, then each 16KB block as odd bytes followed by even bytes
  const smd = new Uint8Array(512 + plain.length);
  for (let b = 0; b < plain.length; b += 0x4000) {
    for (let i = 0; i < 0x2000; i++) { smd[512 + b + i] = plain[b + i * 2 + 1]; smd[512 + b + 0x2000 + i] = plain[b + i * 2]; }
  }
  const r1 = await gpgxParity({ platform: "genesis", rom: smd, maxFrames: 3 });
  assert.equal(r1.diverged, false, `smd: ${divergenceText(r1)}`);
  const swapped = Uint8Array.from(plain, (_, i) => plain[i ^ 1]);
  const r2 = await gpgxParity({ platform: "genesis", rom: swapped, maxFrames: 3 });
  assert.equal(r2.diverged, false, `byte-swapped: ${divergenceText(r2)}`);
});

test("backup RAM as sram_init maps it: 64KB at \$200000 by default, switched and write-protected by \$A130F1", T, async () => {
  const readB = (a) => [...W(0x10f9), ...L(a), ...W(0x5248)]; // move.b abs.l,(a0)+; addq.w #1,a0 (keep a0 even)
  const code = [...W(0x41f9), ...L(0xff0000),
    ...writeB(0x200001, 0x5a), ...writeW(0x200010, 0x1234), ...readB(0x200001), ...readW(0x200010),
    ...writeB(0xa130f1, 0), ...readW(0x200000),                      // ROM mirror back
    ...writeB(0xa130f1, 3), ...writeB(0x200001, 0x77), ...readB(0x200001),   // write-protected
    ...writeB(0xa130f1, 1), ...writeB(0x200001, 0x66), ...readB(0x200001), ...readB(0x200003),
    ...W(0x60fe)];
  const r = await gpgxParity({ platform: "genesis", rom: mdImage(code), maxFrames: 3 });
  assert.equal(r.diverged, false, `default: ${divergenceText(r)}`);
  // header "RA": odd-byte backup RAM $200001-$203FFF
  const ra = mdImage(code, { header: { 0x1b0: [0x52, 0x41, 0xf8, 0x20, ...L(0x200001), ...L(0x203fff)] } });
  const r2 = await gpgxParity({ platform: "genesis", rom: ra, maxFrames: 3 });
  assert.equal(r2.diverged, false, `header: ${divergenceText(r2)}`);
});

test("the \$A130F3-\$A130FF bank registers re-map 512KB windows (mapper_512k_w)", T, async () => {
  const size = 0x100000;
  const at = [[0x80000, [0xca, 0xfe, 0xba, 0xbe]], [0x100000 - 0x100, [0x11, 0x22]]];
  const code = [...W(0x41f9), ...L(0xff0000), ...readW(0x100000), ...writeB(0xa130f5, 1), ...readW(0x100000), ...readW(0x100002),
    ...writeB(0xa130f5, 2), ...readW(0x100000), ...W(0x60fe)];
  const r = await gpgxParity({ platform: "genesis", rom: mdImage(code, { size, at }), maxFrames: 3 });
  assert.equal(r.diverged, false, divergenceText(r));
});

test("the Z80 reads the VDP through \$7Fxx and the 68000 bus (VDP, I/O, backup RAM) through its bank", T, async () => {
  // bank = $A10000: address bits 15..23, least significant first
  const bankBits = [0, 1, 0, 0, 0, 0, 1, 0, 1];
  const z80 = [0x3a, 0x08, 0x7f, 0x32, 0x00, 0x10,      // ld a,($7F08) (V counter); ld ($1000),a
    0x3a, 0x04, 0x7f, 0x32, 0x01, 0x10,                   // ld a,($7F04) (status high); ld ($1001),a
    0x3a, 0x05, 0x7f, 0x32, 0x02, 0x10,                   // ld a,($7F05) (status low)
    ...bankBits.flatMap((b) => [0x3e, b, 0x32, 0x00, 0x60]),
    0x3a, 0x01, 0x80, 0x32, 0x03, 0x10,                   // ld a,($8001): version register
    0x3a, 0x03, 0x80, 0x32, 0x04, 0x10,                   // ld a,($8003): port A data
    0x18, 0xfe];
  const code = [...writeW(0xa11100, 0x100), ...writeW(0xa11200, 0x100),   // $200: bus request, reset released
    ...W(0x41f9), ...L(0xa00000),                                          // $210: lea $A00000,a0
    ...W(0x43fa, 0x0028),                                                  // $216: lea $240(pc),a1
    ...W(0x303c, z80.length - 1),                                          // $21A: move.w #n-1,d0
    ...W(0x10d9, 0x51c8, 0xfffc),                                          // $21E: copy loop
    ...writeW(0xa11200, 0), ...writeW(0xa11100, 0), ...writeW(0xa11200, 0x100),   // $224: reset pulse, bus back
    ...W(0x60fe)];                                                         // $23C
  const rom = mdImage(code, { at: [[0x240, z80]] });
  const r = await gpgxParity({ platform: "genesis", rom, maxFrames: 5 });
  assert.equal(r.diverged, false, divergenceText(r));
});

test("a European cart runs PAL: 313 lines, the PAL V counter, the status PAL bit and V30 mode", T, async () => {
  // record the V counter peak, the status register and frame count; switch to V30 (R1 = $7C) midway
  const code = [...W(0x41f9), ...L(0xff0000), ...W(0x4280, 0x4281),          // clr.l d0; clr.l d1
    ...W(0x33fc, 0x8174), ...L(0xc00004),                                       // R1 = $74: display, V28, Mode 5
    "loop", ...W(0x3039), ...L(0xc00008), ...W(0xe048),                        // move.w $C00008,d0; lsr.w #8,d0
    ...W(0xb240, 0x6c02, 0x3200),                                               // cmp.w d0,d1; bge.s +2; move.w d0,d1
    ...W(0x33c1), ...L(0xff0000), ...W(0x33f9), ...L(0xc00004), ...L(0xff0002),
    ...W(0x5279), ...L(0xff0004),                                               // addq.w #1,$FF0004
    ...W(0x0c79, 0x2000), ...L(0xff0004), ...W(0x6608), ...W(0x33fc, 0x817c), ...L(0xc00004), "back"];
  const li = code.indexOf("loop"), bi = code.indexOf("back");
  const body = code.slice(li + 1, bi);
  const prog = [...code.slice(0, li), ...body, ...W(0x6000, (-(body.length + 2)) & 0xffff)];
  for (const region of ["E", "JUE"]) {
    const r = await gpgxParity({ platform: "genesis", rom: mdImage(prog, { region }), maxFrames: 30, picture: true });
    assert.equal(r.diverged, false, `${region}: ${divergenceText(r)}`);
  }
});

test("code the game builds in work RAM at run time is found by running the reference (guarded per encoding)", T, async () => {
  // each frame: write `moveq #(n & 3),d1; move.w d1,$FF0020; rts` to $FFE000 and call it
  const loop = [
    ...W(0x5279), ...L(0xff0010),                       // addq.w #1,$FF0010
    ...W(0x3039), ...L(0xff0010), ...W(0x0240, 3),      // move.w $FF0010,d0; andi.w #3,d0
    ...W(0x0040, 0x7200),                               // ori.w #$7200,d0  (moveq #n,d1)
    ...W(0x33c0), ...L(0xffe000),                       // move.w d0,$FFE000
    ...writeW(0xffe002, 0x33c1), ...writeW(0xffe004, 0x00ff), ...writeW(0xffe006, 0x0020), ...writeW(0xffe008, 0x4e75),
    ...W(0x4eb9), ...L(0xffe000),                       // jsr $FFE000
    ...W(0x3039), ...L(0xc00004), ...W(0x0800, 3, 0x66f4),
    ...W(0x3039), ...L(0xc00004), ...W(0x0800, 3, 0x67f4)];
  const prog = [...loop, ...W(0x6000, (-(loop.length + 2)) & 0xffff)];
  const r = await gpgxParity({ platform: "genesis", rom: mdImage(prog), maxFrames: 40 });
  assert.equal(r.diverged, false, divergenceText(r));
});

test("address errors: an odd word/long access takes vector 3 with gpgx's bus-error frame; a second one before rte halts", T, async () => {
  // faults: postincrement read, predecrement write, abs.l read (pc past the
  // extension words), movem, one inside the vblank handler (instruction bit
  // of the frame set), one in user mode, then one in the handler (halt)
  const main = [
    ...W(0x41f9), ...L(0xff0001), ...W(0x3018),            // lea $FF0001,a0; move.w (a0)+,d0
    ...W(0x43f9), ...L(0xff0011), ...W(0x2301),            // lea $FF0011,a1; move.l d1,-(a1)
    ...W(0x3439), ...L(0xff0103),                          // move.w $FF0103,d2
    ...W(0x45f9), ...L(0xff0021), ...W(0x48d2, 0x000f),    // lea $FF0021,a2; movem.l d0-d3,(a2)
    ...W(0x33fc, 0x8004), ...L(0xc00004), ...W(0x33fc, 0x8164), ...L(0xc00004),
    ...W(0x46fc, 0x2000),                                  // interrupts on
    ...W(0x0c87), ...L(5), ...W(0x66f8),                   // wait for the vblank fault
    ...W(0x267c), ...L(0xff8000), ...W(0x4e63, 0x027c, 0xdfff), // usp; user mode
    ...W(0x3839), ...L(0xff0005),                          // user-mode fault
    ...W(0x3839), ...L(0xff0007),                          // the handler faults again: halt
    ...W(0x60fe),
  ];
  const vint = [...W(0x4a39), ...L(0xff0100), ...W(0x660c, 0x50f9), ...L(0xff0100), ...W(0x3639), ...L(0xff0009), ...W(0x4e73)];
  const aeh = [...W(0x5287, 0x0c87), ...L(7), ...W(0x6d06, 0x3839), ...L(0xff000b), ...W(0x508f, 0x4e73)];
  const rom = mdImage(main, { at: [[0x0c, L(0x380)], [0x78, L(0x300)], [0x300, vint], [0x380, aeh]] });
  const r = await gpgxParity({ platform: "genesis", rom, maxFrames: 12 });
  assert.equal(r.diverged, false, divergenceText(r));
});

test("interlace mode 2: 8x16 patterns on the doubled line for planes, window and sprites, both fields", T, async () => {
  const code = [
    ...vreg(1, 0x04), ...vreg(0, 0x04), ...vreg(2, 0x30), ...vreg(3, 0x3c), ...vreg(4, 0x07), ...vreg(5, 0x6c),
    ...vreg(12, 0x06), ...vreg(13, 0x3f), ...vreg(15, 2), ...vreg(16, 0x00), ...vreg(17, 0x02), ...vreg(18, 0x81),
    ...vcmd(0xc0000000), ...vdata(...Array.from({ length: 16 }, (_, i) => ((i * 5) & 0xe) | (((i * 3) & 0xe) << 4) | ((i & 0xe) << 8))),
    // 8x16 patterns 1 and 2: row r in colour (r + k) & 15, a notch in the left pixel
    ...vramAt(0x40), ...vdata(...[1, 2].flatMap((k) => Array.from({ length: 16 }, (_, r) => { const c = (r + k) & 15; const b = (c << 4) | c; return [((r & 1 ? 0 : 0xf0) | c) << 8 | b, (b << 8) | b]; }).flat())),
    // plane A (nt $C000): flips; window (nt $F000, top row); plane B (nt $E000)
    ...vramAt(0xc000), ...vdata(0x0001, 0x1001, 0x0802, 0x1802, 0x8001, 0x0002),
    ...vramAt(0xc040), ...vdata(0x0002, 0x1002, 0x0801, 0x1801),
    ...vramAt(0xf000), ...vdata(0x0002, 0x0001),
    ...vramAt(0xe000), ...vdata(0x2001, 0x2001, 0x2002, 0x3002, 0x2001, 0x2001, 0x2001, 0x2001, 0x2001, 0x2001),
    // sprites (SAT $D800): 16x32 v-flipped and 8x16, IM2 y is 10 bits
    ...vramAt(0xd800), ...vdata(0x0110, 0x0501, 0x1001, 0x00a8, 0x0121, 0x0000, 0x0802, 0x00d1),
    ...vramAt(0xfc00), ...vdata(0x0003, 0x0005),
    ...vreg(1, 0x44), ...W(0x60fe),
  ];
  for (const maxFrames of [7, 8]) {
    const r = await gpgxParity({ platform: "genesis", rom: mdImage(code), maxFrames, picture: true });
    assert.equal(r.diverged, false, divergenceText(r));
    assert.equal(r.picture.status, "OK", JSON.stringify(r.picture));
    assert.equal(r.picture.exactPct, 100, `field ${maxFrames & 1}: ${JSON.stringify(r.picture)}`);
  }
});

test("a work RAM routine whose immediate the game patches before every call runs with the operand in RAM at the time", T, async () => {
  const code = [...W(0x41fa, 0x00fe), ...W(0x43f9), ...L(0xff1000), ...W(0x7003, 0x32d8, 0x51c8, 0xfffc),
    ...W(0x7400),                                                           // outer: moveq #0,d2
    ...W(0x33c2), ...L(0xff1002), ...W(0x4eb9), ...L(0xff1000),             // move.w d2,$FF1002; jsr $FF1000
    ...W(0x5e42, 0x60f0)];                                                  // addq #7,d2; bra (65536 values, never a cycle a run sees)
  const rom = mdImage(code, { at: [[0x300, W(0x303c, 0x0000, 0xd240, 0x4e75)]] }); // move.w #imm,d0; add.w d0,d1; rts
  const r = await gpgxParity({ platform: "genesis", rom, maxFrames: 6 });
  assert.equal(r.diverged, false, divergenceText(r));
});

test("RAM code the game writes, runs and erases inside one frame is recaptured at a breakpoint when the reference runs", T, async () => {
  const wait = [...W(0x3e39), ...L(0xc00004), ...W(0x0807, 0x0003, 0x67f4),   // w1: until VBLANK
    ...W(0x3e39), ...L(0xc00004), ...W(0x0807, 0x0003, 0x66f4)];              // w2: until active display
  const body = [...W(0x23fc), ...L(0x303c1234), ...L(0xff2000), ...W(0x23fc), ...L(0xd2404e75), ...L(0xff2004),
    ...W(0x4eb9), ...L(0xff2000), ...W(0x42b9), ...L(0xff2000), ...W(0x42b9), ...L(0xff2004)];
  const loop = [...wait, ...body];
  const code = [...W(0x33fc, 0x8144), ...L(0xc00004), ...loop, ...W(0x6000, (-(loop.length + 2)) & 0xffff)];
  const r = await gpgxParity({ platform: "genesis", rom: mdImage(code), maxFrames: 5 });
  assert.equal(r.diverged, false, divergenceText(r));
});

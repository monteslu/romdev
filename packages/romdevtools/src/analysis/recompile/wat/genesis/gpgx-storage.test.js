// Genesis behaviours checked against genesis_plus_gx itself: each synthetic
// cart is built through the real build path and compared with the reference
// core frame by frame (work RAM, VRAM, CRAM, VSRAM, Z80 RAM and the 68000
// state block), see ../sms/gpgx-parity.js. Tiny synthetic ROMs only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gpgxParity, divergenceText } from "../sms/gpgx-parity.js";
import { W, L, mdImage, T, readB } from "../../../../../test/helpers/genesis-parity.js";

/**
 * Bit-banged I2C on one EEPROM board, one line change per bus write: a page
 * write that wraps at the chip's page size, then a random read of the page
 * back into work RAM ($FF0000+, one bus read per bit and per ack).
 * @param {{set:(sda:number, scl:number, which:'sda'|'scl')=>number[], read:number[], bits:number, pre?:number[]}} b
 */
function i2cProgram(b, addr, page, data) {
  const out = [...W(0x41f9), ...L(0xff0000), ...(b.pre || [])];
  let sda = 1, scl = 1;
  const line = (which, v) => { if (which === "sda") sda = v; else scl = v; out.push(...b.set(sda, scl, which)); };
  const start = () => { if (!sda) { line("scl", 0); line("sda", 1); } if (!scl) line("scl", 1); line("sda", 0); line("scl", 0); };
  const stop = () => { line("scl", 0); line("sda", 0); line("scl", 1); line("sda", 1); };
  const byte = (v) => {
    for (let i = 7; i >= 0; i--) { line("sda", (v >> i) & 1); line("scl", 1); line("scl", 0); }
    line("sda", 1); line("scl", 1); out.push(...b.read); line("scl", 0); // slave ack
  };
  const readByte = (last) => {
    line("sda", 1);
    for (let i = 0; i < 8; i++) { line("scl", 1); out.push(...b.read); line("scl", 0); }
    line("sda", last ? 1 : 0); line("scl", 1); line("scl", 0);
  };
  const header = (rw, a) => {
    if (b.bits === 7) byte(((a & 0x7f) << 1) | rw);
    else if (b.bits === 8) byte(0xa0 | (((a >> 8) & 7) << 1) | rw);
    else byte(0xa0 | rw);
  };
  const address = (a) => { if (b.bits === 16) byte((a >> 8) & 0xff); if (b.bits !== 7) byte(a & 0xff); };
  start(); header(0, addr); address(addr);
  for (const d of data) byte(d);
  stop();
  const base = addr & ~page;
  start();
  if (b.bits !== 7) { header(0, base); address(base); start(); }
  header(1, base);
  for (let i = 0; i <= page; i++) readByte(i === page);
  stop();
  out.push(...W(0x60fe));
  return out;
}

test("serial EEPROM boards (eeprom_i2c.c): EA, SEGA, Acclaim 16M/32M and Codemasters wirings, 7-, 8- and 16-bit addressing, page wrap", T, async () => {
  const mb = (v, a) => [...W(0x13fc, v), ...L(a)];
  const mw = (v, a) => [...W(0x33fc, v), ...L(a)];
  const boards = [
    { product: "T-50176 -00", bits: 7, page: 3, set: (d, c) => mb((c << 6) | (d << 7), 0x200001), read: [...W(0x10f9), ...L(0x200001)] },
    { product: "MK-1215 -00", bits: 7, page: 3, set: (d, c) => mb((c << 1) | d, 0x200001), read: [...W(0x10f9), ...L(0x200001)] },
    { product: "T-081326 00", bits: 8, page: 3, set: (d, c) => mw((c << 1) | d, 0x200000), read: [...W(0x30f9), ...L(0x200000)] },
    { product: "T-81476 -00", bits: 16, page: 0x3f, set: (d, c, w) => (w === "sda" ? mb(d, 0x200001) : mb(c, 0x200000)),
      read: [...W(0x30f9), ...L(0x200000)], pre: mw(0, 0x200000) },
    { product: "T-120106-50", bits: 8, page: 15, set: (d, c) => mw((c << 1) | d, 0x300000), read: [...W(0x10f9), ...L(0x380001)] },
  ];
  for (const b of boards) {
    const addr = b.bits === 16 ? 0x1234 & ~b.page | (b.page - 1) : b.bits === 8 ? 0x2f5 & ~b.page | (b.page - 1) : 0x46 & ~b.page | (b.page - 1);
    const rom = mdImage(i2cProgram(b, addr, b.page, [0x5a, 0xc3, 0x81]), { header: { 0x182: b.product } });
    const r = await gpgxParity({ platform: "genesis", rom, maxFrames: 4 });
    assert.equal(r.diverged, false, `${b.product}: ${divergenceText(r)}`);
  }
});

test("code run from a re-based bank (mapper_512k_w) and from backup RAM runs what the reference ran there", T, async () => {
  const main = [
    ...W(0x41fa, 0x00fe), ...W(0x43f9), ...L(0x200000), ...W(0x7003, 0x32d8, 0x51c8, 0xfffc), // copy R to backup RAM
    ...W(0x4eb9), ...L(0x200000),                                              // jsr $200000
    ...W(0x13fc, 0x0002), ...L(0xa130f3), ...W(0x4eb9), ...L(0x080100),        // slot 1 <- page 2; jsr $080100
    ...W(0x13fc, 0x0001), ...L(0xa130f3), ...W(0x4eb9), ...L(0x080100),        // back to page 1; jsr again
    ...W(0x60fe),
  ];
  const rom = mdImage(main, { size: 0x180000, at: [
    // gpgx fetches code from backup RAM byte-swapped: these words run as
    // addq.l #1,d6 / move.w #$1234,d5 / rts there
    [0x300, W(0x8652, 0x3c3a, 0x3412, 0x754e)],
    [0x080100, W(0x363c, 0x9abc, 0x4e75)],
    [0x100100, W(0x383c, 0x5678, 0x45fa, 0x0000, 0x6100, 0x0006, 0x4e75, 0x4e71, 0x5484, 0x4e75)],
  ] });
  const r = await gpgxParity({ platform: "genesis", rom, maxFrames: 3 });
  assert.equal(r.diverged, false, divergenceText(r));
});

test("the VDP powers on with H-INT off (vdp_reset: registers cleared, R10 = $FF)", T, async () => {
  // enable H-INT and V-INT without ever writing R10: gpgx takes no line interrupt
  const main = [...W(0x33fc, 0x8014), ...L(0xc00004), ...W(0x33fc, 0x8164), ...L(0xc00004), ...W(0x46fc, 0x2000, 0x60fe)];
  const rom = mdImage(main, { at: [[0x70, L(0x300)], [0x78, L(0x310)], [0x300, W(0x5287, 0x4e73)], [0x310, W(0x5286, 0x4e73)]] });
  const r = await gpgxParity({ platform: "genesis", rom, maxFrames: 4 });
  assert.equal(r.diverged, false, divergenceText(r));
});

test("md_cart_init's special backup RAM maps: the whole upper 2MB (T-119186), $200000-$2FFFFF with ROM re-based above it (T-172026)", T, async () => {
  const ra = (s, e) => [0x52, 0x41, 0xf8, 0x20, ...L(s), ...L(e)];
  // write a byte through $2x0001, read it back through $200001 and $3x0001; read ROM at $300000
  const code = [...W(0x41f9), ...L(0xff0000), ...W(0x13fc, 0x005a), ...L(0x2f0001), ...readB(0x200001), ...readB(0x3f0001), ...readB(0x300000), ...W(0x60fe)];
  const barkley = mdImage(code, { header: { 0x182: "T-119186-00", 0x1b0: ra(0x200001, 0x200fff) } });
  const r1 = await gpgxParity({ platform: "genesis", rom: barkley, maxFrames: 3 });
  assert.equal(r1.diverged, false, `T-119186: ${divergenceText(r1)}`);
  const triple = mdImage(code, { size: 0x280000, header: { 0x182: "T-172026-04", 0x1b0: ra(0x200001, 0x20ffff) }, at: [[0x200000, [0x12, 0x34]]] });
  const r2 = await gpgxParity({ platform: "genesis", rom: triple, maxFrames: 3 });
  assert.equal(r2.diverged, false, `T-172026: ${divergenceText(r2)}`);
});

test("code run from a mirror of a small ROM pushes and computes its mirror addresses", T, async () => {
  // 64KB cart: $010300 mirrors $000300; jsr there, pc-relative lea and bsr run at the mirror
  const code = [...W(0x4eb9), ...L(0x010300), ...W(0x4eb9), ...L(0x3f0300), ...W(0x60fe)];
  const rom = mdImage(code, { at: [[0x300, W(0x45fa, 0x0000, 0x6100, 0x0004, 0x4e75, 0x2e0f, 0x4e75)]] }); // lea (pc),a2; bsr; rts; move.l sp,d7; rts
  const r = await gpgxParity({ platform: "genesis", rom, maxFrames: 3 });
  assert.equal(r.diverged, false, divergenceText(r));
});

test("Mode 4 on the Mega Drive VDP: 16KB VRAM words, 6-bit CRAM, tiles with flips/priority, 8 sprites a line, R0 scroll locks", T, async () => {
  const cmd = (c) => [...W(0x33fc, c), ...L(0xc00004)];
  const dat = (...ws) => ws.flatMap((w) => [...W(0x33fc, w), ...L(0xc00000)]);
  // pattern p: plane bytes from a per-row formula; each word = plane1 << 8 | plane0
  const pattern = (p) => Array.from({ length: 8 }, (_, y) => {
    const b = [(0x81 ^ (y * 17 + p)) & 0xff, (0x3c + y * p) & 0xff, (y & 1 ? 0xf0 : 0x0f) ^ p, (y * 29 + p * 7) & 0xff];
    return [(b[1] << 8) | b[0], (b[3] << 8) | b[2]];
  }).flat();
  const setup = (r0, r1) => [
    ...cmd(0x8000 | r0), ...cmd(0x8100), ...cmd(0x82ff), ...cmd(0x85ff), ...cmd(0x86ff), ...cmd(0x8703), ...cmd(0x8813), ...cmd(0x8f01),
    ...cmd(0xc000), ...dat(...Array.from({ length: 32 }, (_, i) => (i * 11 + 5) & 0x3f)),
    ...cmd(0x4020), ...dat(...[1, 2, 3].flatMap(pattern)),                 // patterns 1-3
    ...cmd(0x6000), ...dat(...[4, 5].flatMap(pattern)),                    // sprite patterns $100-$101 ($2000)
    ...cmd(0x7800), ...dat(...Array.from({ length: 96 }, (_, k) => [0x0001, 0x0202, 0x0403, 0x0601, 0x1802, 0x0003][k % 6])),
    ...cmd(0x7f00), ...dat(0x1008, 0x1810, 0x2018, 0x2820, 0xd030),        // 9 sprites on line 16-23 (8 + overflow), end marker
    ...cmd(0x7f80), ...dat(0x0010, 0x0118, 0x0020, 0x0128, 0x0030, 0x0038, 0x0140, 0x0048, 0x0050, 0x0058),
    ...cmd(0x8100 | r1)];
  for (const [r0, r1] of [[0x04, 0x40], [0xe4, 0x42], [0x0c, 0x40], [0x00, 0x40]]) {
    const r = await gpgxParity({ platform: "genesis", rom: mdImage([...setup(r0, r1), ...W(0x60fe)]), maxFrames: 4, picture: true });
    assert.equal(r.diverged, false, `R0=${r0.toString(16)} R1=${r1.toString(16)}: ${divergenceText(r)}`);
    // without R0's M4 bit the Mega Drive VDP shows black (color_update_m4)
    assert.equal(r.picture.status, r0 & 4 ? "OK" : "INCONCLUSIVE", JSON.stringify(r.picture));
    assert.equal(r.picture.exactPct, 100, `R0=${r0.toString(16)} R1=${r1.toString(16)}: ${JSON.stringify(r.picture)}`);
  }
});

test("VRAM DMA fill and copy write the byte gpgx's WRITE_BYTE(vram, addr ^ 1) lands on (odd starts, R15 = 1 and 2, odd lengths)", T, async () => {
  const cmd = (c) => [...W(0x33fc, c), ...L(0xc00004)];
  const cmd2 = (a, cd) => { const c = (((cd & 3) << 30) | ((a & 0x3fff) << 16) | ((cd & 0x3c) << 2) | (a >> 14)) >>> 0; return [...W(0x23fc), ...L(c), ...L(0xc00004)]; };
  const dat = (...ws) => ws.flatMap((w) => [...W(0x33fc, w), ...L(0xc00000)]);
  const wait = [...W(0x3e39), ...L(0xc00004), ...W(0x0807, 0x0001, 0x66f4)];  // until DMA is done
  const fill = (a, len, inc, v) => [...cmd(0x8f00 | inc), ...cmd(0x9300 | len), ...cmd(0x9400), ...cmd(0x9780), ...cmd2(a, 0x21), ...dat(v), ...wait];
  const copy = (src, a, len, inc) => [...cmd(0x8f00 | inc), ...cmd(0x9300 | len), ...cmd(0x9400), ...cmd(0x9500 | (src & 0xff)), ...cmd(0x9600 | (src >> 8)), ...cmd(0x97c0), ...cmd2(a, 0x30), ...wait];
  const code = [...cmd(0x8114), ...cmd2(0x0000, 1), ...dat(...Array.from({ length: 64 }, (_, i) => (i * 0x1357 + 0x2468) & 0xffff)),
    ...fill(0x0101, 7, 1, 0x5a5a), ...fill(0x0200, 9, 2, 0xc3c3), ...fill(0x0301, 5, 2, 0x8181),
    ...copy(0x0005, 0x0401, 11, 1), ...copy(0x0010, 0x0500, 9, 2), ...fill(0xf801, 7, 2, 0x7e7e),   // the last one into the SAT ($F800)
    ...cmd(0x857c), ...W(0x60fe)];
  const r = await gpgxParity({ platform: "genesis", rom: mdImage(code), maxFrames: 3 });
  assert.equal(r.diverged, false, divergenceText(r));
});

test("a DMA fill started past the end of its line completes at once (gpgx's unsigned DMA byte budget)", T, async () => {
  const cmd = (c) => [...W(0x33fc, c), ...L(0xc00004)];
  const cmd2 = (a, cd) => { const c = (((cd & 3) << 30) | ((a & 0x3fff) << 16) | ((cd & 0x3c) << 2) | (a >> 14)) >>> 0; return [...W(0x23fc), ...L(c), ...L(0xc00004)]; };
  // display on: fills of 31 bytes back to back, each polled to completion, the
  // status and the poll count logged; the start drifts across the line
  const fill = [...cmd(0x9300 | 31), ...cmd(0x9400), ...cmd(0x9780), ...cmd2(0x1000, 0x21), ...W(0x13fc, 0x005a), ...L(0xc00000)];
  const poll = [...W(0x5286, 0x3039), ...L(0xc00004), ...W(0x0800, 0x0001, 0x66f4)];   // w: addq #1,d6; move.w status,d0; btst #1; bne w
  const body = [...fill, ...poll, ...W(0x30c0, 0x30c6, 0x4e71)];                       // log d0 and d6
  const loop = [...W(0x41f9), ...L(0xff0000), ...W(0x7e3f), ...body, ...W(0x51cf, (-(body.length + 2)) & 0xffff), ...W(0x60fe)];
  const code = [...cmd(0x8154), ...cmd(0x8f01), ...loop];
  const r = await gpgxParity({ platform: "genesis", rom: mdImage(code), maxFrames: 3 });
  assert.equal(r.diverged, false, divergenceText(r));
});

/**
 * An SVP cart ('SV' at $1C8): the SSP1601 program at its reset PC (byte
 * $800) and a 68000 program that talks to it. The SSP1601 writes XST, fills
 * DRAM through a PM4 programmable-memory window (PMC address + mode, blind
 * access), reads a ROM word through PM4, multiplies (X * Y and two mpya with
 * pointer-register operands), then parks in gpgx's [$30FE08] tight loop
 * (the PM4 read at $854) until the 68000 posts a job there. The 68000 reads
 * XST / PM0, DRAM directly and through both cell arrange windows, posts the
 * job, DMAs DRAM to VRAM (the SVP one-word DMA delay) and writes XST.
 */
function svpImage() {
  const ssp = new Map();
  const put = (byte, ...words) => { for (let i = 0; i < words.length; i++) ssp.set(byte + 2 * i, words[i]); };
  put(0x800, 0x08b0, 0x1234,      // ldi XST,$1234
    0x08e0, 0x0080, 0x08e0, 0x0818, 0x00c0, // ldi PMC,$0080 ; ldi PMC,$0818 ; ld PM4,- (DRAM write, word $80, +1)
    0x08c0, 0x1111, 0x08c0, 0x2222, 0x08c0, 0x3333, 0x08c0, 0x4444, // ldi PM4,...
    0x08e0, 0x0100, 0x08e0, 0x0800, 0x000c, // ldi PMC,$0100 ; ldi PMC,$0800 ; ld -,PM4 (ROM read, word $100)
    0x003c, 0x00c3,                 // ld A,PM4 ; ld PM4,A
    0x0810, 0x0123, 0x0820, 0xfedc, // ldi X,$0123 ; ldi Y,$FEDC
    0x1810, 0x1c10,                 // ldi r0,$10 ; ldi r4,$10
    0x0c00, 0x0007, 0x0d00, 0x0009, // ldi (r0),7 ; ldi (r4),9
    0x9700, 0x9700,                 // mpya (r4),(r0) x2
    0x00c3, 0x00cf,                 // ld PM4,A ; ld PM4,AL
    0x4c00, 0x0440);                // bra $880
  put(0x880, 0xa800, 0x0000,      // andi A,0
    0x08e0, 0x7f04, 0x08e0, 0x0018, 0x000c, // DRAM read of word $7F04 ($30FE08), no increment
    0x4c00, 0x042a);                // bra $854
  put(0x854, 0x003c,              // ld A,PM4 (gpgx: SSP_WAIT_30FE08 while it reads 0)
    0x6800, 0x0000, 0x4d50, 0x042a, // cmpi A,0 ; bra z,$854
    0x00c3, 0x4c00, 0x0430);        // ld PM4,A ; bra $860
  const readW = (a) => [...W(0x30f9), ...L(a)];
  const readB = (a) => [...W(0x10f9), ...L(a)];
  const vdp = (w) => [...W(0x33fc, w), ...L(0xc00004)];
  const spin = [...W(0x3e3c, 0x4000, 0x51cf, 0xfffe)]; // move.w #$4000,d7 ; dbf d7,*
  const code = [...W(0x41f9), ...L(0xff0000),
    ...W(0x3039), ...L(0xa15000), ...W(0x67f8),       // wait for XST
    ...readW(0xa15004), ...readW(0xa15004), ...spin,
    ...[0, 2, 4, 6, 8, 10, 12].flatMap((o) => readW(0x300100 + o)),
    ...readW(0x390004), ...readW(0x390000), ...readW(0x390084), ...readW(0x3a0004), ...readW(0x3a0040),
    ...readB(0x390005), ...readB(0x3a0004),
    ...W(0x33fc, 0x0005), ...L(0x30fe08), ...spin, ...readW(0x30010e),
    ...vdp(0x8114), ...vdp(0x8f02), ...vdp(0x9304), ...vdp(0x9400), ...vdp(0x9580), ...vdp(0x9600), ...vdp(0x9718),
    ...W(0x23fc), ...L(0x40000080), ...L(0xc00004),  // DMA $300100 -> VRAM $0000
    ...W(0x33fc, 0xbeef), ...L(0xa15000), ...readW(0xa15000), ...readW(0xa15004),
    ...W(0x60fe)];
  return mdImage(code, { size: 0x20000, header: { 0x1c8: "SV" }, at: [...ssp].map(([b, w]) => [b, W(w)]) });
}

test("SVP carts: the SSP1601 (PM4 DRAM / ROM windows, mpya, the \$30FE08 wait), XST/PM0, cell arrange reads and the delayed DMA match gpgx", T, async () => {
  const rom = svpImage();
  const r = await gpgxParity({ platform: "genesis", rom, maxFrames: 12 });
  assert.equal(r.diverged, false, divergenceText(r));
  // must fail: the same cart with the SSP1601's mpya broken
  const bad = await gpgxParity({ platform: "genesis", rom, maxFrames: 12, options: { svpBreak: true } });
  assert.equal(bad.diverged, true, "options.svpBreak (one SSP opcode wrong) must diverge");
  assert.ok((bad.regions ?? []).some((x) => x.region.startsWith("svp_")), `the SVP state names it: ${divergenceText(bad)}`);
});

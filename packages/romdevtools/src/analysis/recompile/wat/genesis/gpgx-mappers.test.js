// Genesis behaviours checked against genesis_plus_gx itself: each synthetic
// cart is built through the real build path and compared with the reference
// core frame by frame (work RAM, VRAM, CRAM, VSRAM, Z80 RAM and the 68000
// state block), see ../sms/gpgx-parity.js. Tiny synthetic ROMs only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gpgxParity, divergenceText } from "../sms/gpgx-parity.js";
import { W, L, mdImage, T, readB, readW } from "../../../../../test/helpers/genesis-parity.js";

/** Forge a cart onto a rom_database entry: header checksum, and the last word so the real checksum matches. */
function forgeMdDb(rom, chk, real) {
  rom[0x18e] = chk >> 8; rom[0x18f] = chk & 0xff;
  let s = 0;
  for (let i = 0x200; i + 3 < rom.length; i += 2) s = (s + ((rom[i] << 8) | rom[i + 1])) & 0xffff;
  const last = (real - s) & 0xffff;
  rom[rom.length - 2] = last >> 8; rom[rom.length - 1] = last & 0xff;
  return rom;
}

test("rom_database cart hardware: protection registers (default_regs_r/_16/_w), !TIME registers, bit-swapping custom_regs_w", T, async () => {
  const mb = (v, a) => [...W(0x13fc, v & 0xff), ...L(a)];
  const mw = (v, a) => [...W(0x33fc, v), ...L(a)];
  const reads = (as) => as.flatMap((a) => [...readB(a), ...W(0x5248), ...readW(a & ~1)]); // addq.w #1,a0 keeps (a0)+ even
  const carts = [
    // default_regs_r / default_regs_w, $400000/$400004 with address mask $FFFFFD
    [0x30b9, 0x1c2a, [...reads([0x400000, 0x400002, 0x400004, 0x400006, 0x400008]), ...mb(0x5a, 0x400000), ...mb(0xc3, 0x400006), ...mw(0x1234, 0x400002), ...reads([0x400000, 0x400004])]],
    // default_regs_r_16 with preset registers
    [0x0000, 0x1585, reads([0x400000, 0x400002, 0x400004, 0x400006, 0x400008])],
    // !TIME: custom_regs_r reads, default_regs_w writes
    [0x0000, 0x021e, [...reads([0xa13000, 0xa13002, 0xa1303e, 0xa13004]), ...mb(0x81, 0xa13000), ...mw(0x00fe, 0xa13002), ...reads([0xa13000, 0xa13002])]],
    // custom_regs_w: each of the 4 bit-swap modes
    [0x4eb9, 0x5d8b, [0, 1, 2, 3].flatMap((m) => [...mb(0xb4, 0x600001), ...mb(m, 0x600003), ...reads([0x600005, 0x600001, 0x600003])])],
  ];
  for (const [chk, real, code] of carts) {
    const rom = forgeMdDb(mdImage([...W(0x41f9), ...L(0xff0000), ...code, ...W(0x60fe)]), chk, real);
    const r = await gpgxParity({ platform: "genesis", rom, maxFrames: 3 });
    assert.equal(r.diverged, false, `${chk.toString(16)}/${real.toString(16)}: ${divergenceText(r)}`);
  }
});

test("rom_database bank mappers: mapper_32k_w (32KB halves), mapper_64k_w and the Realtec boot ROM / page lock", T, async () => {
  const mb = (v, a) => [...W(0x13fc, v & 0xff), ...L(a)];
  const reads = (as) => as.flatMap((a) => [...readB(a), ...W(0x5248), ...readW(a & ~1)]); // addq.w #1,a0 keeps (a0)+ even
  const marks = Array.from({ length: 32 }, (_, k) => [k * 0x8000 + 0x100, W(0xa000 | k, 0xb000 | k)]);
  // code above $100000 (the mappers re-base $000000-$0FFFFF)
  const at = (code) => [[4, L(0x100000)], [0x100000, [...W(0x41f9), ...L(0xff0000), ...code, ...W(0x60fe)]], ...marks];
  const probe = reads([0x000100, 0x008100, 0x010100, 0x018100, 0x0f8100]);
  const m32 = forgeMdDb(mdImage([], { size: 0x200000, at: at([...mb(3, 0x700001), ...probe, ...mb(6, 0x700001), ...probe, ...mb(0, 0x700001), ...probe]) }), 0x4eb9, 0x5d8b);
  const r1 = await gpgxParity({ platform: "genesis", rom: m32, maxFrames: 3 });
  assert.equal(r1.diverged, false, `mapper_32k_w: ${divergenceText(r1)}`);
  const m64 = forgeMdDb(mdImage([], { size: 0x200000, at: at([...mb(0x5a, 0x400000), ...reads([0x400000]), ...mb(3, 0x600000), ...probe, ...mb(0, 0x600000), ...probe]) }), 0x9490, 0x8180);
  const r2 = await gpgxParity({ platform: "genesis", rom: m64, maxFrames: 3 });
  assert.equal(r2.diverged, false, `mapper_64k_w: ${divergenceText(r2)}`);
  // Realtec: vectors and boot code in the 8KB at $7E000 (in every bank at reset); a routine run at
  // a pc outside $7E000; then the page registers, ROM access enable, and game code at $000300
  // (a word read of $000100 itself is left out: gpgx's mapper_realtec_r then points bank 0 at cart.base, NULL without a BIOS)
  const boot = [...W(0x41f9), ...L(0xff0000), ...reads([0x000102, 0x030102, 0x07e102]), ...W(0x4eb9), ...L(0x00e180),
    ...mb(1, 0x402000), ...mb(1, 0x404000), ...mb(1, 0x400000), ...mb(0, 0x404000), ...W(0x4ef9), ...L(0x000300)];
  const game = [...reads([0x000102, 0x010100, 0x020100, 0x030100, 0x070100, 0x3f0100]), ...W(0x60fe)];
  const rt = mdImage([], { size: 0x80000, at: [...marks.slice(0, 16), [0x7e000, [...L(0xfffe00), ...L(0x7e200)]], [0x7e200, boot],
    [0x7e180, W(0x5285, 0x4e75)], [0x20300, [...W(0x41f9), ...L(0xff0100), ...game]]] }); // A17 forced: bank 0 is page 2
  const r3 = await gpgxParity({ platform: "genesis", rom: forgeMdDb(rt, 0x0000, 0x06ab), maxFrames: 3 });
  assert.equal(r3.diverged, false, `realtec: ${divergenceText(r3)}`);
});

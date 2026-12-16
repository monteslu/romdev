/** 68000 words -> bytes (big-endian). */
export const W = (...ws) => ws.flatMap((w) => [(w >> 8) & 0xff, w & 0xff]);
export const L = (v) => W((v >>> 16) & 0xffff, v & 0xffff);

/**
 * A Genesis image: vectors (SSP $FFFE00, reset $200), a header and `code` at
 * $200. Every other exception vector points at an `rte` near the end.
 * @param {number[]} code
 * @param {{region?: string, size?: number, io?: string, at?: Array<[number, number[]]>, header?: Record<number, string|number[]>}} [o]
 */
export function mdImage(code, { region = "JUE", size = 0x10000, io = "J", at = [], header = {} } = {}) {
  const rom = new Uint8Array(size);
  rom.set(L(0x00fffe00), 0);
  rom.set(L(0x200), 4);
  const rte = size - 0x10;
  for (let v = 2; v < 64; v++) rom.set(L(rte), v * 4);
  rom.set(W(0x4e73), rte);
  const text = (off, s) => { for (let i = 0; i < s.length; i++) rom[off + i] = s.charCodeAt(i); };
  text(0x100, "SEGA MEGA DRIVE ");
  text(0x150, "SYNTHETIC TEST CART");
  text(0x190, io.padEnd(16, " "));
  text(0x1f0, region.padEnd(16, " "));
  for (const [off, v] of Object.entries(header)) typeof v === "string" ? text(Number(off), v) : rom.set(v, Number(off));
  rom.set(code, 0x200);
  for (const [off, bytes] of at) rom.set(bytes, off);
  return rom;
}

export const T = { timeout: 240000 };

/** move.b #v,abs.l / move.b abs.l,(a0)+ / move.w abs.l,(a0)+ */
export const moveBImm = (v, a) => [...W(0x13fc, v & 0xff), ...L(a)];
export const readB = (a) => [...W(0x10f9), ...L(a)];
export const readW = (a) => [...W(0x30f9), ...L(a)];

export const writeB = (a, v) => [...W(0x13fc, v & 0xff), ...L(a)];
export const writeW = (a, v) => [...W(0x33fc, v & 0xffff), ...L(a)];

// VDP set-up helpers (68000 immediate writes to the control/data ports)
export const vreg = (r, v) => [...W(0x33fc, 0x8000 | (r << 8) | v), ...L(0xc00004)];
export const vcmd = (c) => [...W(0x23fc), ...L(c), ...L(0xc00004)];
export const vramAt = (a) => vcmd((0x40000000 | ((a & 0x3fff) << 16) | (a >> 14)) >>> 0);
export const vdata = (...ws) => ws.flatMap((w) => [...W(0x33fc, w), ...L(0xc00000)]);

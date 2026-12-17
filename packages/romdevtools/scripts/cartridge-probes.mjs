// Each synthetic cartridge copies 5A, C3 to adjacent RAM bytes through the feature under test.
import { writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";
const key = "cart-survey",
  reg = buildToolRegistry(key);
async function call(t, a) {
  const r = await runTool(reg.get(t), a, key);
  if (!r.ok) throw Error(r.error);
  return r.result;
}
async function probe(platform, ext, data, offset = 0) {
  const dir = await mkdtemp(join(tmpdir(), "rd-probe-"));
  const path = join(dir, "check." + ext);
  try {
    await writeFile(path, data);
    await call("loadMedia", { platform, path });
    await call("input", {
      op: "sequence",
      steps: [{ frames: platform === "msx" || platform === "c64" ? 550 : 12 }],
    });
    const ram = await call("memory", { op: "read", region: "system_ram", offset, length: 4 });
    if (!ram.hex.startsWith("5ac3")) throw Error("unexpected marker " + ram.hex);
    console.log(platform, "PASS", ram.hex.slice(0, 4));
  } catch (e) {
    if (platform === "snes" && data[0x7fd6] === 3 && e.message.includes("dsp1b.data.rom")) {
      console.log("SKIP DSP-1 requires external chip data");
      return;
    }
    console.error(platform, e.message);
    process.exitCode = 1;
  } finally {
    clearHost(key);
    await rm(dir, { recursive: true, force: true });
  }
}
// MBC5. Toggle the ninth bank bit for banks 255 and 511.
for (const p of ["gb", "gbc"]) {
  const b = Buffer.alloc(8388608);
  b.set([0xc3, 0x50, 1], 256);
  b[0x143] = p === "gb" ? 0 : 128;
  b[0x147] = 0x19;
  b[0x148] = 8;
  for (let i = 0x134; i < 0x14d; i++) b[0x14d] -= b[i] + 1;
  b[0x3fc000] = 90;
  b[0x7fc000] = 195;
  b.set(
    [
      0xf3, 0x3e, 255, 0xea, 0, 32, 0xfa, 0, 64, 0xea, 0, 192, 0x3e, 1, 0xea, 0, 48, 0xfa, 0, 64, 0xea, 1, 192,
      0x18, 254,
    ],
    0x150,
  );
  await probe(p, p, b);
}
// Sega mapper. Write banks 30 and 31 to $FFFF, read $8000.
for (const p of ["sms", "gg"]) {
  const b = Buffer.alloc(524288);
  b.write("TMR SEGA", 0x7ff0);
  b[0x7fff] = p === "sms" ? 0x41 : 0x61;
  b[30 * 16384] = 90;
  b[31 * 16384] = 195;
  b.set([
    0xf3, 0x3e, 30, 0x32, 255, 255, 0x3a, 0, 128, 0x32, 0, 192, 0x3e, 31, 0x32, 255, 255, 0x3a, 0, 128, 0x32, 1,
    192, 0x18, 254,
  ]);
  await probe(p, p, b);
}
{
  // SuperGame. Run from fixed bank 7. Switch banks 3 and 5 into $8000.
  const b = Buffer.alloc(131072 + 128);
  b[0] = 1;
  b.write("ATARI7800", 1);
  b.writeUInt32BE(131072, 49);
  b[54] = 2;
  b[128 + 16384 * 3] = 90;
  b[128 + 16384 * 5] = 195;
  b.set(
    [
      0x78, 169, 3, 141, 0, 128, 173, 0, 128, 141, 0, 24, 169, 5, 141, 0, 128, 173, 0, 128, 141, 1, 24, 76, 23,
      192,
    ],
    128 + 7 * 16384,
  );
  b.writeUInt16LE(0xc000, b.length - 4);
  await probe("atari7800", "a78", b, 0x1800);
}
{
  // SF2. Map physical $80000 via MPR2. Select pages via $1FF1 and $1FF3.
  const b = Buffer.alloc(0x280000);
  b[0x100000] = 90;
  b[0x200000] = 195;
  b.set([
    0x78, 169, 248, 0x53, 2, 169, 64, 0x53, 4, 141, 241, 255, 173, 0, 64, 141, 0, 32, 141, 243, 255, 173, 0, 64,
    141, 1, 32, 128, 254,
  ]);
  b.writeUInt16LE(0xe000, 0x1ffe);
  await probe("pce", "pce", b);
}
{
  // SSF2. Slot 1 selects 512 KiB banks 12 and 15 via $A130F3.
  const b = Buffer.alloc(8388608);
  b.writeUInt32BE(0xffff00);
  b.writeUInt32BE(0x200, 4);
  b.write("SEGA SSF2       ", 256);
  b.write("U", 0x1f0);
  b[0x600000] = 90;
  b[0x780000] = 195;
  b.set(
    Buffer.from("13fc000c00a130f313f90008000000ff000013fc000f00a130f313f90008000000ff000160fe", "hex"),
    512,
  );
  await probe("genesis", "md", b);
}
{
  // F8. Mirror code into both banks. Read $1FF8 and $1FF9, then draw blank frames.
  const b = Buffer.alloc(8192);
  for (let i = 0; i < 2; i++) {
    b.set(
      [
        120, 173, 248, 31, 173, 0, 17, 133, 128, 173, 249, 31, 173, 0, 17, 133, 129, 169, 2, 133, 0, 133, 2,
        133, 2, 133, 2, 169, 0, 133, 0, 162, 255, 133, 2, 202, 208, 251, 76, 17, 16,
      ],
      4096 * i,
    );
    b.writeUInt16LE(4096, 4096 * i + 4092);
    b[4096 * i + 256] = i ? 195 : 90;
  }
  await probe("atari2600", "a26", b);
}
{
  // ASCII8. Page banks 30 and 31 into $6000 via $6800.
  const b = Buffer.alloc(0x40000);
  b.write("AB", 0);
  b.writeUInt16LE(0x4010, 2);
  b[30 * 8192] = 90;
  b[31 * 8192] = 195;
  b.set(
    [0xf3, 62, 30, 50, 0, 104, 58, 0, 96, 50, 0, 192, 62, 31, 50, 0, 104, 58, 0, 96, 50, 1, 192, 24, 254],
    16,
  );
  await probe("msx", "rom", b);
}
{
  // EasyFlash. Reset in Ultimax mode, switch to 8 KiB mode and select banks via $DE00.
  const b = Buffer.alloc(64 + 4 * 8208);
  b.write("C64 CARTRIDGE   ");
  b.writeUInt32BE(64, 16);
  b[20] = 1;
  b[23] = 32;
  b[24] = 1;
  for (let i = 0; i < 3; i++) {
    const n = 64 + 8208 * i;
    b.write("CHIP", n);
    b.writeUInt32BE(8208, n + 4);
    b[n + 9] = 2;
    b[n + 11] = i;
    b[n + 12] = 128;
    b[n + 14] = 32;
    b.set(
      [
        9, 128, 9, 128, 195, 194, 205, 56, 48, 120, 169, 1, 141, 0, 222, 173, 0, 129, 141, 0, 4, 169, 2, 141, 0,
        222, 173, 0, 129, 141, 1, 4, 76, 32, 128,
      ],
      n + 16,
    );
    b[n + 16 + 256] = i === 1 ? 90 : 195;
  }
  const n = 64 + 8208 * 3;
  b.write("CHIP", n);
  b.writeUInt32BE(8208, n + 4);
  b[n + 9] = 2;
  b[n + 12] = 160;
  b[n + 14] = 32;
  b.set([120, 76, 64, 128], n + 16);
  b.writeUInt16LE(0xe000, b.length - 4);
  b.set([169, 6, 141, 2, 222, 76, 9, 128], 64 + 16 + 64);
  await probe("c64", "crt", b, 1024);
}
for (const sa of [true, false]) {
  const b = Buffer.alloc(1048576);
  b.write("ROMDEV CART TEST     ", 0x7fc0);
  b.set([sa ? 0x23 : 0x20, sa ? 0x35 : 0x15, 10, 5, 1, 0x33, 0, 0xff, 0xff, 0, 0], 0x7fd5);
  b.writeUInt16LE(0x8000, 0x7ffc);
  if (sa) {
    // Start SA-1 at $8100. Multiply 2 by $61AD, return product via shared IRAM.
    b.set(Buffer.from("789c0322a9818d04229c0022ad00308d0000ad01308d010080f2", "hex"));
    b.set(
      Buffer.from(
        "78a9ff8d2a229c5022a9028d51229c5222a9ad8d5322a9618d5422eaeaeaeaad06238d0030ad07238d013080fe",
        "hex",
      ),
      256,
    );
  } else {
    // Start GSU at $8100. IWT R0,#$C35A then STOP. Read R0 at $3000.
    b.set(Buffer.from("789c3430a9188d3a309c1e30a9818d1f30ad00308d0000ad01308d010080f2", "hex"));
    b.set([240, 90, 195, 0, 1], 256);
  }
  console.log(sa ? "SA1" : "FX");
  await probe("snes", "sfc", b);
}
{
  // SVP. SSP1601 writes XST then loops. 68000 copies XST to work RAM.
  const b = Buffer.alloc(2097152);
  b.writeUInt32BE(0xffff00);
  b.writeUInt32BE(0x200, 4);
  b.write("SEGA MEGA DRIVE ", 256);
  b.write("U", 0x1f0);
  b.write("SV", 0x1c8);
  b.set(Buffer.from("33f900a1500000ff000060f4", "hex"), 512);
  b.set(Buffer.from("08b05ac308600400", "hex"), 0x800);
  console.log("SVP");
  await probe("genesis", "md", b);
}
for (const dsp of [true, false]) {
  const b = Buffer.alloc(1048576);
  b.write("ROMDEV CHIP TEST     ", 0x7fc0);
  b.set([0x20, dsp ? 3 : 0xf3, 10, 0, 1, 0x33, 0, 0xff, 0xff, 0, 0], 0x7fd5);
  b.writeUInt16LE(0x8000, 0x7ffc);
  if (dsp) {
    // DSP-1 command 00. Q15 product -32768 * 15526 / 32768 = $C35A.
    b.set([
      0x78,
      ...[0, 0, 128, 166, 60].flatMap((v) => [0xa9, v, 0x8f, 0, 128, 32]),
      ...[0, 1].flatMap((i) => [0xaf, 0, 128, 32, 0x8d, i, 0]),
      0x80,
      0xfe,
    ]);
  } else {
    // Cx4 command $25. Multiply 2 by $61AD in 24-bit registers.
    b.set([
      0x78,
      ...[2, 0, 0, 173, 97, 0].flatMap((v, i) => [0xa9, v, 0x8d, 128 + i, 127]),
      0xa9,
      0x25,
      0x8d,
      0x4f,
      127,
      ...[0, 1].flatMap((i) => [0xad, 128 + i, 127, 0x8d, i, 0]),
      0x80,
      0xfe,
    ]);
  }
  console.log(dsp ? "DSP-1" : "Cx4");
  await probe("snes", "sfc", b);
}
{
  // GBA. Read from ROM past 16 MiB in the standard memory window.
  const b = Buffer.alloc(0x1000004);
  b.writeUInt32LE(0xea00002e);
  b[0xb2] = 0x96;
  b[0xbd] = (-0x19 - 0x96) & 255;
  [0xe3a00409, 0xe1d010b0, 0xe3a02402, 0xe1c210b0, 0xeafffffe].forEach((op, i) =>
    b.writeUInt32LE(op, 192 + i * 4),
  );
  b.writeUInt16LE(0xc35a, 0x1000000);
  await probe("gba", "gba", b);
}

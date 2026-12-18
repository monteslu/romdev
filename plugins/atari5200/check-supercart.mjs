// Exercise the packaged emulator, linker config, binary assets and CPU inspection.
import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildToolRegistry, runTool } from "../../packages/romdevtools/src/http/tool-registry.js";
import { clearHost } from "../../packages/romdevtools/src/mcp/state.js";

const key = "atari5200-supercart";
const tools = buildToolRegistry(key);
async function call(name, args) {
  const response = await runTool(tools.get(name), args, key);
  assert.ok(response.ok && response.result?.ok !== false, response.result?.log || response.error);
  return response.result;
}

// Each of the first 15 banks starts with a unique marker. The last starts
// with SEI ($78). Copy the bank-reading loop into RAM before changing banks.
const source = `.segment "BANKS"
.incbin "banks.dat"
.segment "CODE"
start:
  sei
  cld
  ldx #$ff
  txs
  lda #0
  sta $d400
  sta $d40e
  ldx #0
: lda loop,x
  sta $0600,x
  inx
  cpx #loop_end-loop
  bne :-
  jmp $0600
loop:
.repeat 16,i
  lda $bfc0+(i&12)
  lda $bfd0+((i&3)*4)
  lda $4000
  sta $0500+i
.endrepeat
  lda #$52
: inc $0521
  bne :-
  beq :-
loop_end:
.segment "FOOTER"
.res 22,$ff
.word start`;
const linkerConfig = `MEMORY {
  BLOCKS: start=$0000, size=$78000, file=%O;
  CART: start=$4000, size=$8000, file=%O, fill=yes;
}
SEGMENTS {
  BANKS: load=BLOCKS, type=ro;
  CODE: load=CART, type=ro;
  FOOTER: load=CART, type=ro, start=$BFE8;
}`;
const platform = "atari5200";
const bytes = Buffer.alloc(15 * 32768);
for (let i = 0; i < 15; i++) bytes[i * 32768] = i + 1;
const dir = await mkdtemp(join(tmpdir(), "romdev-atari5200-supercart-"));
try {
  const path = join(dir, "probe.a52");
  await call("build", {
    platform, output: "rom", language: "asm", source, linkerConfig,
    binaryIncludes: {"banks.dat": bytes.toString("base64")}, outputPath: path,
  });
  assert.equal((await stat(path)).size, 512 * 1024);
  await call("loadMedia", {platform, path});
  await call("frame", {op: "step", frames: 180});
  const cpu = await call("cpu", {op: "read"});
  assert.equal(cpu.registers.a, "$52");
  assert.ok(cpu.pc >= 0x600 && cpu.pc < 0x700);
  const ram = await call("memory", {
    op: "read", region: "system_ram", offset: 0x500, length: 16, inline: true,
  });
  assert.equal(ram.hex, "0102030405060708090a0b0c0d0e0f78");
  console.log("Atari 5200 Super Cart passed. Verified all 16 banks and CPU state.");
} finally {
  await clearHost(key);
  await rm(dir, {recursive: true, force: true});
}

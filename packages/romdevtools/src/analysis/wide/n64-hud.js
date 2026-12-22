import { z } from "zod";
import { createHash } from "node:crypto";
import {
  runMipsAs,
  runMipsLd,
  runMipsObjcopy,
} from "../../toolchains/mips-elf-gcc/gcc.js";

const ram = z.number().int().min(0x80000000).max(0x807ffffc).multipleOf(4);
const offset = z.number().int().min(4096).max(0x7ffffff).multipleOf(4);
export const hudSpec = z
  .object({
    startCall: offset,
    endCall: offset,
    codeOffset: offset,
    codeAddress: ram,
    capacity: z.number().int().min(128).max(4096),
    head: ram,
    scratch: ram,
    ortho: ram.optional(),
    pool: ram.optional(),
    orthoOffset: z.number().int().min(0).max(32000).multipleOf(8).optional(),
  })
  .strict();
const hi = (x) => (x + 32768) >>> 16,
  lo = (x) => (x << 16) >> 16;
const load = (reg, x) => `lui ${reg},${hi(x)}
 lw ${reg},${lo(x)}(${reg})`;

// The selected calls must bracket only the overlay. Save the first display
// list address, chain the original callees and adjust completed E4 commands.
// Quarter pixels map into the middle 240 of 320 pixels. Keep the texture
// extent by reciprocally scaling dS/dX. Copy mode ends on an inclusive pixel.
export async function applyHud(original, variant, manifest, input) {
  const p = hudSpec.parse(input);
  if (
    manifest.platform !== "n64" ||
    manifest.sourceAspect !== 4 / 3 ||
    original.readUInt32BE(0) !== 0x80371240
  )
    throw Error("HUD hooks require a 4:3 big-endian z64 source");
  if (
    (p.pool === undefined) !== (p.orthoOffset === undefined) ||
    p.scratch === p.head ||
    p.scratch === p.pool ||
    p.startCall === p.endCall ||
    p.ortho > 0x807fffc0 ||
    p.startCall + 8 > original.length ||
    p.endCall + 8 > original.length ||
    p.codeOffset + p.capacity > original.length ||
    p.codeAddress + p.capacity > 0x80800000
  )
    throw Error("Invalid HUD hook layout");
  const call = (off) => {
    const w = original.readUInt32BE(off);
    if (w >>> 26 !== 3)
      throw Error("HUD hook requires two existing JAL instructions");
    return ".word 0x" + w.toString(16);
  };
  const source = `
.text
.set noreorder
.set noat
.globl _start
_start:
 ${load("$t0", p.head)}
 lui $t1,${hi(p.scratch)}
 .word 0x${((original.readUInt32BE(p.startCall) & 0x03ffffff) | 0x08000000).toString(16)}
 sw $t0,${lo(p.scratch)}($t1)
finish:
 addiu $sp,$sp,-24
 sw $ra,20($sp)
 ${call(p.endCall)}
 nop
 ${load("$t0", p.scratch)}
 lui $t2,${hi(p.scratch)}
 sw $zero,${lo(p.scratch)}($t2)
 ${load("$t1", p.head)}
 subu $t2,$t1,$t0
 sltiu $t2,$t2,0x7fff
 beqz $t2,done
 nop
 andi $t2,$t0,7
 bnez $t2,done
 or $t7,$t0,$zero
 ${
   p.ortho === undefined
     ? ""
     : `lui $t0,${hi(p.ortho)}
 addiu $t0,$t0,${lo(p.ortho)}
 ori $t1,$zero,307
 sh $t1,32($t0)
 ori $t1,$zero,16384
 sh $t1,56($t0)`
 }
 ${
   p.pool === undefined
     ? ""
     : `${load("$t0", p.pool)}
 ori $t1,$zero,307
 sh $t1,${p.orthoOffset + 32}($t0)
 ori $t1,$zero,16384
 sh $t1,${p.orthoOffset + 56}($t0)`
 }
 or $t0,$t7,$zero
 ${load("$t1", p.head)}
loop:
 addiu $t2,$t0,24
 sltu $t2,$t1,$t2
 bnez $t2,done
 nop
 lbu $t2,0($t0)
 ori $t3,$zero,228
 bne $t2,$t3,next
 nop
 lh $t2,20($t0)
 ori $t3,$zero,21845
 mult $t2,$t3
 xori $t4,$t2,4096
 sltiu $t4,$t4,1
 sll $t4,$t4,2
 mflo $t3
 addiu $t3,$t3,8192
 sra $t3,$t3,14
 sh $t3,20($t0)
 ${[0, 4]
   .map(
     (i) => `lw $t2,${i}($t0)
 srl $t3,$t2,12
 andi $t3,$t3,4095
 ${i === 0 ? "addu $t3,$t3,$t4" : ""}
 srl $t3,$t3,2
 addiu $t3,$t3,-160
 sll $t3,$t3,12
 subu $t2,$t2,$t3
 sw $t2,${i}($t0)`,
   )
   .join("\n")}
 addiu $t0,$t0,16
next:
 b loop
 addiu $t0,$t0,8
done:
 lw $ra,20($sp)
 addiu $sp,$sp,24
 jr $ra
 nop
`;
  call(p.startCall);
  const a = await runMipsAs({
    source,
    endian: "big",
    options: ["-march=vr4300"],
  });
  if (!a.object) throw Error(a.log);
  const l = await runMipsLd({
    objects: { "hud.o": a.object },
    linkScript: `SECTIONS { . = 0x${p.codeAddress.toString(16)}; .text : { *(.text) } /DISCARD/ : { *(*) } }`,
    endian: "big",
  });
  if (!l.elf) throw Error(l.log);
  const { binary, log } = await runMipsObjcopy({ elf: l.elf });
  if (!binary || binary.length > p.capacity)
    throw Error("HUD hook exceeds reserved space " + log);
  const used = new Set(manifest.guards.map((g) => g.offset));
  if (
    [p.startCall, p.endCall].some(
      (addr) => addr + 8 > p.codeOffset && addr < p.codeOffset + p.capacity,
    )
  )
    throw Error("HUD hook overlaps call or delay slot");
  const put = (base, bytes) =>
    bytes.forEach((after, i) => {
      const offset = base + i,
        before = original[offset];
      if (used.has(offset)) throw Error("Overlapping HUD hook");
      used.add(offset);
      manifest.guards.push({ offset, before });
      if (before !== after) manifest.edits.push({ offset, before, after });
      variant[offset] = after;
    });
  put(p.codeOffset, binary);
  for (const [off, address] of [
    [p.startCall, p.codeAddress],
    [p.endCall, p.codeAddress + 20],
  ]) {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(0x0c000000 | ((address >>> 2) & 0x3ffffff));
    put(off, b);
  }
  manifest.hudHook = p;
  manifest.variantHash = createHash("sha256").update(variant).digest("hex");
}

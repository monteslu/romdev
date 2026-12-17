// Flat romdev images only. Keep the preview loader and compiler output
// immutable. A signed boot block cannot turn HLE display lists into RSP code.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const bootHashes = {
  compat:"f522db2e31a701f82597f399e76d55c9487760d015aff9d90176b463ae39a068",
  dev:"8bb809b39fd8e6b2df35eded231e7a508bb0cdfab61c10ee3cb9228b5088cf14",
};

async function bootBlock(name) {
  const bytes = await readFile(new URL(name+".ipl3",import.meta.url));
  if (bytes.length !== 4096 || createHash("sha256").update(bytes).digest("hex") !== bootHashes[name])
    throw Error("Unexpected libdragon boot block: "+name);
  return bytes;
}

// All nine instructions of the RSP forwarder in lib/c/lle/n64.c, including
// the final BREAK. The HLE helper only supplies a matching checksum.
const forwarder = Buffer.from("8c080ff08c090ff4240a0005408a5800010948212529fff840884000408948000000000d","hex");
export function hardwareIssue(rom) {
  const bytes = Buffer.from(rom.buffer,rom.byteOffset,rom.byteLength);
  if (bytes.length!==0x101000 || bytes.readUInt32BE(0)!==0x80371240 ||
      bytes.readUInt32BE(8)!==0x80000400 || bytes.readUInt32BE(0x50)!==0x35291000)
    return "The N64 export requires a flat romdev image with a 1 MiB payload at 0x1000 and entry 0x80000400.";
  if (!bytes.includes(forwarder,0x1000))
    return "Preview only. No romdev RSP forwarder detected. Use the flat-colour LLE helper for console builds. The HLE renderer requires graphics emulation.";
}

export async function hardwareRom(rom,{boot="flashcart",title="ROMDEV HOMEBREW",code="RD"}={}) {
  const issue = hardwareIssue(rom);
  if (issue) throw Error(issue);
  const init = await bootBlock("compat");
  const payload = rom.subarray(0x1000);
  let header = init;
  if (boot==="universal") {
    header = await bootBlock("dev");
    // Wait for SP_DMA_BUSY after clearing RDRAM, then run the stock cache
    // and boot flag setup. Skip the high-RAM loader that stalls in HLE.
    const wait = [0x3c08a404,0x8d090018,0x1520fffe,0,0x10000010,0];
    wait.forEach((word,i)=>init.writeUInt32BE(word,0xf4+4*i));
    // The trampoline places init at DMEM. Move the flat loader into its
    // final stage and adjust the PI source to skip both boot blocks.
    init.set(rom.subarray(0x40,0x84),0x1e0);
    init.writeUInt32BE(0x35292000,0x1f0);
  }
  header.write(title.toUpperCase().padEnd(20),0x20,20,"ascii");
  header.write("N"+code.toUpperCase()+"E",0x3b,4,"ascii");
  return Buffer.concat(header===init ? [header,payload] : [header,init,payload]);
}

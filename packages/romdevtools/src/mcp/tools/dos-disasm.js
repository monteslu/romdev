import { open, mkdir, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { getCPUState } from "romdev-core-host/cpu-state.js";
import { getHost } from "../state.js";
import { pluginBuilder } from "../../plugins/install.js";

// For an MZ executable, the stored CS is relative to the load module.
// The listing describes file bytes before DOS applies segment relocations.
export function dosEntry(header, fileSize) {
  if (header[0] !== 0x4d || header[1] !== 0x5a) {
    if (fileSize > 0xff00) throw Error("Not a DOS COM image. Use target:'bytes' for raw 16-bit code.");
    return {format:"COM", fileOffset:0, origin:0x100, end:fileSize};
  }
  if (header.length < 28) throw Error("Truncated DOS MZ header");
  const word = offset => header.readUInt16LE(offset);
  const size = word(4)*512 - (word(2) ? 512-word(2) : 0);
  const base = word(8)*16;
  const fileOffset = base + word(22)*16 + word(20);
  if (word(2)>511 || base<28 || size>fileSize || fileOffset>=size) throw Error("Invalid DOS MZ image or entry point");
  return {format:"MZ", fileOffset, origin:word(20), relativeCS:word(22), end:size};
}

export async function dosListing(args, sessionKey) {
  const {path, base64, target, outputPath, inline, length=128} = args;
  if (!inline && !outputPath) throw Error("Use inline:true or supply outputPath for a DOS listing");
  if (args.endAddress != null) throw Error("Use length for a DOS listing");
  if (path && base64 != null) throw Error("Supply one of path or base64");
  let bytes, location;
  if (!path && base64 == null) {
    if (target!=="range") throw Error("Supply a DOS executable path, or use target:'range' for live RAM");
    const host = getHost(sessionKey);
    if (host?.status?.platform !== "dos") throw Error("Load a DOS game before inspecting RAM");
    const {pc, registers} = getCPUState(host,"dos");
    const linear = args.startAddress ?? pc;
    const origin = args.startAddress ?? registers.EIP;
    location = {format:"RAM", linear, origin, pc, cs:registers.CS, ip:registers.EIP};
    if (linear+length>0xa0000) throw Error("DOS range must fit conventional RAM below 0xA0000");
    bytes = host.readMemory("system_ram", linear, length);
  } else {
    if (base64 != null && target!=="bytes") throw Error("Use target:'bytes' for DOS base64");
    const file = path ? await open(path,"r") : null;
    try {
      const buffer = file ? null : Buffer.from(base64,"base64");
      const source = file ? await file.stat() : null;
      if (source && outputPath) {
        const dest = await stat(outputPath).catch(error => {
          if (error.code !== "ENOENT") throw error;
        });
        if (source.dev === dest?.dev && source.ino === dest.ino) throw Error("DOS listing output must differ from the input file");
      }
      const size = source ? source.size : buffer.length;
      const read = async (offset,n) => {
        if (!file) return buffer.subarray(offset,offset+n);
        const out = Buffer.alloc(n);
        const {bytesRead} = await file.read(out,0,n,offset);
        return out.subarray(0,bytesRead);
      };
      const entry = target==="bytes" ? {format:"raw",fileOffset:0,origin:0,end:size} : dosEntry(await read(0,28),size);
      const fileOffset = args.fileOffset ?? entry.fileOffset;
      const origin = args.startAddress ?? entry.origin + fileOffset-entry.fileOffset;
      if (fileOffset>=entry.end || origin<0 || origin>0xffffffff) throw Error("Invalid DOS offset. Specify fileOffset and startAddress inside the image.");
      location = {...entry,fileOffset,origin};
      bytes = await read(fileOffset,Math.min(length,entry.end-fileOffset));
    } finally {
      await file?.close();
    }
  }
  const { disassemble } = await pluginBuilder("dos");
  const asm = await disassemble(bytes,location.origin);
  if (outputPath) {
    await mkdir(dirname(outputPath),{recursive:true});
    await writeFile(outputPath,asm);
  }
  return {platform:"dos",bits:16,...location,length:bytes.length,outputPath,asm:inline ? asm : undefined};
}

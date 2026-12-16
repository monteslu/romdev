import { open, mkdir, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { getCPUState } from "romdev-core-host/cpu-state.js";
import { getHost } from "../state.js";
import { pluginBuilder } from "../../plugins/install.js";

// For an MZ executable, the stored CS is relative to the load module.
// Without a load segment the listing describes the original bytes on disk.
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

// Read just the requested range and the relocation table for static analysis.
// A simulated load uses a private copy of the conventional-memory image so
// even fixups straddling the requested range are applied in loader order.
// See dos-listings.md for the segment conventions and guarded edits.
export async function executableRange(read, size, args) {
  const header = await read(0, Math.min(28,size));
  const entry = dosEntry(header,size);
  const mz = entry.format === "MZ";
  const imageOffset = mz ? header.readUInt16LE(8)*16 : 0;
  const {fileOffset=entry.fileOffset, length=128, loadSegment} = args;
  if (fileOffset<imageOffset || fileOffset>=entry.end) throw Error("DOS offset outside the load image. Use target:'bytes' for headers or overlays.");
  const count = Math.min(length,entry.end-fileOffset);
  const relative = fileOffset-imageOffset;
  const memoryOffset = relative + (mz ? 0 : 0x100);
  const ip = entry.origin + fileOffset-entry.fileOffset;
  const origin = args.startAddress ?? (ip>=0 && ip<=0xffff ? ip : memoryOffset);
  const location = {...entry,fileOffset,origin,imageOffset,memoryOffset,entryOffset:entry.fileOffset};
  const loaded = loadSegment != null;
  if (loaded) {
    const base = loadSegment*16;
    if (base+entry.end-imageOffset+(mz ? 0 : 0x100)>0xa0000) throw Error("Load image must fit DOS conventional memory");
    Object.assign(location,{loadSegment,linear:base+memoryOffset,entryCS:loadSegment+(entry.relativeCS ?? 0),entryIP:entry.origin});
  }
  const disk = await read(fileOffset,count);
  location.diskHex = disk.subarray(0,64).toString("hex");
  if (!mz) return {location,bytes:disk};

  const total = header.readUInt16LE(6);
  const tableOffset = header.readUInt16LE(24);
  if (total && (tableOffset<28 || tableOffset+4*total>imageOffset)) throw Error("MZ relocation table outside header");
  const table = total ? await read(tableOffset,total*4) : null;
  const image = loaded && total ? await read(imageOffset,entry.end-imageOffset) : null;
  const sites = [];
  let hits = 0;
  for (let i=0; i<total; i++) {
    const offset = table.readUInt16LE(i*4)+16*table.readUInt16LE(i*4+2);
    if (imageOffset+offset+2>entry.end) throw Error("MZ relocation word outside load image at index "+i);
    if (image) image.writeUInt16LE((image.readUInt16LE(offset)+loadSegment)&0xffff,offset);
    if (offset<relative+count && offset+2>relative) {
      if (sites.length<32) sites.push(imageOffset+offset);
      hits++;
    }
  }
  location.relocations = {total,hits,fileOffsets:sites};
  return {location,bytes:image ? image.subarray(relative,relative+count) : disk};
}

export async function dosListing(args, sessionKey) {
  const {path, base64, target, outputPath, inline, length=128} = args;
  if (!inline && !outputPath) throw Error("Use inline:true or supply outputPath for a DOS listing");
  if (args.endAddress != null) throw Error("Use length for a DOS listing");
  if (path && base64 != null) throw Error("Supply one of path or base64");
  if (args.loadSegment!=null && (target==="bytes" || !path)) throw Error("loadSegment requires a DOS COM or MZ file");
  let bytes, location;
  if (!path && base64 == null) {
    if (target!=="range") throw Error("Supply a DOS executable path, or use target:'range' for live RAM");
    if (args.fileOffset!=null) throw Error("Use startAddress for DOS RAM or provide a file path");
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
        if (bytesRead!==n) throw Error("Short read while inspecting DOS file");
        return out;
      };
      if (target==="bytes") {
        const {fileOffset=0,startAddress:origin=fileOffset} = args;
        if (fileOffset>=size) throw Error("Invalid DOS raw offset");
        location = {format:"raw",fileOffset,origin,end:size};
        bytes = await read(fileOffset,Math.min(length,size-fileOffset));
      } else {
        ({location,bytes} = await executableRange(read,size,args));
      }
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

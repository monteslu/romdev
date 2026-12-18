// Read data only. Never import or execute a generator from a user's project.
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
const banked = new Set(["sms", "gg", "gba", "gametank", "msx", "lynx"]);
export async function packRidge(dir, platform, build) {
  if (!build.ok || !build.binary || !banked.has(platform)) return;
  const file = join(dir, "ridge.banks");
  const info = await stat(file).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (!info) return;
  if (!info.isFile() || info.size > 32 * 1024 * 1024 || info.size < 16384) throw Error("Invalid ridge.banks");
  const data = await readFile(file),
    code = Buffer.from(build.binary);
  if (platform === "lynx") {
    if (code.readUInt16LE(4) !== 2048 || code.readUInt16LE(271) !== 512 || code.length > 64 + 211 + 0x2e00)
      throw Error("Lynx boot layout");
    const rom = Buffer.concat([code.subarray(0, 64), data]);
    code.copy(rom, 64, 64);
    rom.fill(0, 10, 58);
    rom.write("Ridge", 10);
    rom.write("romdev", 42);
    rom.writeUInt16LE(0x7e00, 273);
    build.binary = rom;
  } else if (platform === "gametank") {
    if (code.length < 16384 || code.readUInt16LE(16380) < 0xc000) throw Error("Invalid GameTank fixed bank");
    build.binary = Buffer.concat([data, code.subarray(0, 16384)]);
  } else {
    if (platform === "msx") {
      if (data.length !== 64 * 16384 || code.subarray(16384).some((v) => v !== 255 && v !== 0))
        throw Error("MSX fixed page overflow");
      data.fill(Buffer.from([0x32, 0xff, 0x77]), 63 * 16384, 63 * 16384 + 192);
      code.copy(data, 0, 0, 16384);
    } else {
      if (platform === "gba") {
        if (code.length > 65536 || data.length < 0x70000) throw Error("GBA bank layout");
      } else if (code.length !== 32768 || code.toString("ascii", 32752, 32760) !== "TMR SEGA")
        throw Error("Unexpected Sega Mode 4 fixed bank layout");
      data.set(code);
    }
    build.binary = data;
  }
}

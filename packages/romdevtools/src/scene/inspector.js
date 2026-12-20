import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

// Only known layouts emitted by this compiler. Never infer addresses for
// unrelated cartridges from the mapper number alone.
export async function inspectorHTML(rom, mode) {
  if (!["ridge", "walk", "sprint"].includes(mode) || rom[6] !== 0x50 ||
      rom.length !== 16 + 16384 * rom[4] + 8192 * rom[5])
    throw Error("Expected a generated MMC5 scene");
  const template = await readFile(new URL("./inspector.html", import.meta.url), "utf8");
  return template.replace("__MODE__", mode)
    .replace("__HASH__", createHash("sha256").update(rom).digest("hex"))
    .replace("__ROM__", Buffer.from(rom).toString("base64"));
}

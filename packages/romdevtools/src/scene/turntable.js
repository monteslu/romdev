import { readFile } from "node:fs/promises";
import { bakeInWorker } from "./worker.js";
export async function turntable(platform, mesh, views) {
  const result = await bakeInWorker({ platform, mesh, views, mode: "turntable" });
  if (platform !== "nes") return result;
  const { maps, chr, nt, patterns, triangles } = result;
  const memory = [],
    segments = [],
    lines = [];
  function add(id, start, size, file, offset) {
    memory.push(id + ":start=" + start + ",size=" + size + ",file=%O,fill=yes;");
    if (file === false) return;
    segments.push(id + ":load=" + id + ",type=ro;");
    lines.push('.segment "' + id + '"');
    if (file) lines.push('.incbin "' + file + '", ' + offset + ", " + size);
  }
  add("HEADER", 0, 16);
  lines.push(".byte $4e,$45,$53,$1a,64,32,$50,0,0,0,0,0,0,0,0,0");
  for (let i = 0; i < 127; i++)
    add("V" + i, 32768, 8192, i * 8192 < maps.length ? "maps.bin" : false, i * 8192);
  add("FIXED", 57344, 8186);
  add("VECTORS", 65530, 6);
  for (let i = 0; i < 8; i++) add("C" + i, 0, 32768, "tiles.chr", i * 32768);
  lines.push("VIEWS = " + views, await readFile(new URL("./turntable.s", import.meta.url), "utf8"));
  return {
    views,
    tilts: 5,
    ext: "nes",
    controls:
      "Left/right spin, up/down tilt, A reverses, B changes color, Start pauses, Select toggles audio.",
    files: { "maps.bin": maps, "screen.bin": nt, "tiles.chr": chr },
    asm: lines.join("\n"),
    cfg: "MEMORY {\n" + memory.join("\n") + "}\nSEGMENTS {\n" + segments.join("\n") + "}\n",
    patterns,
    triangles,
  };
}

import { panelData } from "./panel.mjs";
import { readFileSync } from "node:fs";
import { bake } from "./atari2600-terrain.mjs";
const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
export function makeProject(options) {
  const { views, tablesAsm } = bake(options);
  const src = ["    processor 6502", "    org 0"];
  for (let i = 0; i < views.length; i += 40) src.push("    .byte " + views.subarray(i, i + 40).join(","));
  src.push("    rorg $1000", tablesAsm, read("flight.asm"), panelData, read("logic.asm"), read("screen.asm"));
  const asm = src.join("\n");
  return {
    ext: "bin",
    views: 168,
    asm,
    files: {},
    controls: "Fire (B) launches, shoots and restarts. Left/right steer, Up accelerates shots, Down brakes.",
  };
}

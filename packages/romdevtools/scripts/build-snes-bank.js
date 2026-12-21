// Rebuild the SNES starter bank before running build-apu-blob.js.
// Keep the two cue addresses stable. Music gets its own looping sample.
import { writeFile } from "node:fs/promises";
import { pcmToBrr } from "../src/platforms/snes/brr.js";

const dir = new URL("../src/platforms/snes/lib/audio/", import.meta.url);
const wave = t => Math.sin(2 * Math.PI * t);
function cue(length, tone) {
  const pcm = Int16Array.from({length}, (_, i) => {
    const t = i / 32000;
    const envelope = Math.min(1, i / 70) * (1 - i / length) ** 2;
    return Math.round(tone(t) * envelope);
  });
  return pcmToBrr(pcm).brr;
}
const shoot = cue(3200, t => 13000 * wave(740*t - 2400*t*t) + 2600 * wave(1480*t));
const impact = cue(6400, t => 15500 * wave(141*t - 250*t*t) + 4500 * wave(227*t - 390*t*t));
// One 32-sample cycle. Pitch $0430 gives C4 at the DSP's 32 kHz rate.
const lead = pcmToBrr(Int16Array.from({length:32}, (_, i) =>
  Math.round(13500*wave(i/32) + 3100*wave(i/16) + 1700*wave(3*i/32))
), {loop:true}).brr;
const bank = Buffer.alloc(256);
let address = 0x1100;
for (const [i, sample] of [shoot, impact, lead].entries()) {
  bank.writeUInt16LE(address, 4*i);
  bank.writeUInt16LE(address, 4*i+2);
  address += sample.length;
}
await writeFile(new URL("shoot.brr", dir), shoot);
await writeFile(new URL("explosion.brr", dir), impact);
await writeFile(new URL("sample_bank.bin", dir), Buffer.concat([bank, shoot, impact, lead]));

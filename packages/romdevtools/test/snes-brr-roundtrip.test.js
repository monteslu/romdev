import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pcmToBrr } from "../src/platforms/snes/brr.js";

// Independent playback in half-scale units. Previous samples are stored
// before doubling, unlike the encoder's history. Each block holds 16 samples.
function decode(bytes) {
  const out = [];
  let a = 0, b = 0;
  for (let i = 0; i < bytes.length; i += 9) {
    const filter = (bytes[i] >> 2) & 3;
    const shift = bytes[i] >> 4;
    assert.ok(shift <= 12);
    for (let j = 0; j < 16; j++) {
      const packed = bytes[i + 1 + (j >> 1)];
      const nibble = (packed << (j % 2 ? 28 : 24)) >> 28;
      let s = (nibble << shift) >> 1;
      if (filter === 1) s += a + (-a >> 4);
      if (filter === 2) s += 2*a - b + ((-3*a) >> 5) + (b >> 4);
      if (filter === 3) s += 2*a - b + ((-13*a) >> 6) + ((3*b) >> 4);
      b = a;
      a = (Math.max(-32768, Math.min(32767, s)) << 17) >> 17;
      out.push(a * 2);
    }
  }
  return out;
}

test("BRR playback follows pitched PCM across block boundaries", () => {
  const pcm = Int16Array.from({length:4096}, (_, i) =>
    11500 * Math.sin(0.083*i) + 2200 * Math.sin(0.17*i));
  const { brr } = pcmToBrr(pcm);
  const samples = decode(brr);
  const error = Math.sqrt(samples.reduce((sum,v,i) => sum + (v-pcm[i])**2, 0) / pcm.length);
  assert.ok(error < 120, 'RMS error ' + error);
});

test("bundled SPC music uses a loop distinct from both one-shot cues", async () => {
  const base = new URL("../src/platforms/snes/lib/audio/", import.meta.url);
  const bank = await readFile(new URL("sample_bank.bin", base));
  const blob = await readFile(new URL("apu_blob.bin", base));
  assert.deepEqual(blob.subarray(0xe00, 0xe00 + bank.length), bank);
  const starts = [0,4,8].map(i => bank.readUInt16LE(i) - 0x1000);
  for (let i = 0; i < 3; i++) {
    const sample = bank.subarray(starts[i], starts[i+1]);
    assert.equal(sample.length % 9, 0);
    assert.equal(sample.at(-9) & 3, i === 2 ? 3 : 1);
    const peak = Math.max(...decode(sample).map(Math.abs));
    assert.ok(peak > 5000 && peak < 18000, 'instrument ' + i + ' peak ' + peak);
  }
  assert.equal(bank.readUInt16LE(10), bank.readUInt16LE(8));
});

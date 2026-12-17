// River Walk. The SPC700 reads a 128-step score at 120 BPM, independent of
// map DMA. Voices 0–6 play the score. Voice 7 takes pickup cues from the CPU.
export function soundtrack() {
  const hex = (n) => "$" + n.toString(16).padStart(2, "0");
  const pitch = (note) =>
    Math.round(((4096 * 64 * 440) / 32000) * 2 ** ((note - 69) / 12));
  const chords = [
    [38, 57, 66],
    [35, 54, 62],
    [31, 55, 59],
    [33, 52, 61],
    [35, 54, 62],
    [30, 57, 61],
    [31, 55, 59],
    [33, 52, 61],
  ];
  const melody = [
    [66, 0, 69, 71, 0, 69, 66, 64],
    [62, 0, 0, 59, 62, 0, 66, 0],
    [67, 0, 66, 62, 0, 59, 62, 64],
    [64, 0, 61, 0, 0, 57, 61, 64],
    [66, 0, 69, 71, 0, 73, 71, 69],
    [66, 0, 64, 61, 0, 0, 57, 61],
    [62, 0, 67, 66, 0, 62, 59, 62],
    [64, 0, 69, 0, 64, 61, 62, 0],
  ];
  const tracks = Array.from({ length: 7 }, () => Array(128).fill(0));
  for (const [bar, [root, third, top]] of chords.entries()) {
    const put = (voice, beat, note) => {
      if (note) tracks[voice][bar * 16 + beat] = pitch(note);
    };
    melody[bar].forEach((n, i) => put(0, 2 * i, n));
    for (const b of [0, 6, 8, 12])
      put(1, b, root + (b === 6 ? 7 : b === 12 ? 12 : 0));
    for (const b of [0, 8]) {
      put(2, b, third);
      put(3, b, top);
      put(6, b + 3, top);
      put(6, b + 6, third);
    }
    for (const b of [0, bar % 2 ? 7 : 6, 10]) tracks[4][bar * 16 + b] = 4096;
    for (const b of [4, 12]) tracks[5][bar * 16 + b] = 4096;
  }
  // Filter-zero BRR. Normalize each block separately to preserve quiet tails.
  function brr(length, sample, loop = true) {
    const data = [];
    for (let i = 0; i < length; i += 16) {
      const block = Array.from({ length: 16 }, (_, j) => sample(i + j));
      const shift = Math.max(
        0,
        Math.min(
          12,
          Math.ceil(Math.log2(Math.max(...block.map(Math.abs)) / 7)),
        ),
      );
      const nibble = (x) =>
        Math.max(-7, Math.min(7, Math.round(x / 2 ** shift))) & 15;
      data.push(shift * 16 + (i + 16 === length ? (loop ? 3 : 1) : 0));
      for (let j = 0; j < 16; j += 2)
        data.push(nibble(block[j]) * 16 + nibble(block[j + 1]));
    }
    return data;
  }
  const tone = (harmonics) =>
    brr(64, (i) =>
      harmonics.reduce(
        (v, a, h) => v + a * Math.sin((2 * Math.PI * (h + 1) * i) / 64),
        0,
      ),
    );
  let seed = 137,
    noise = 0;
  const samples = [
    tone([19000, 3800, 900]),
    tone([21000, 5000, 2500]),
    tone([15500, 1100, 1900]),
    brr(
      4096,
      (i) =>
        26300 *
        Math.sin(0.011 * i + 7 * (1 - Math.exp(-i / 340))) *
        Math.exp(-i / 1100),
      false,
    ),
    brr(
      3072,
      (i) => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        noise = 0.8 * noise + 0.2 * (seed / 2147483648 - 1);
        return (
          (29000 * noise + 9000 * Math.sin(i * 0.038)) * Math.exp(-i / 760)
        );
      },
      false,
    ),
    tone([18000, 0, 1600, 500]),
  ];
  const code = ["TUNE:", "arch spc700", "base $0200"];
  const data = (name, bytes) => {
    code.push(name + ":");
    for (let i = 0; i < bytes.length; i += 16)
      code.push(
        " db " +
          bytes
            .slice(i, i + 16)
            .map(hex)
            .join(","),
      );
  };
  const dsp = (reg, value) =>
    code.push(" mov $f2,#" + hex(reg), " mov $f3,#" + hex(value));
  samples.forEach((_, i) =>
    code.push(" dw Instrument" + i + ",Instrument" + i),
  );
  dsp(0x6c, 0x20);
  dsp(0x5d, 2);
  dsp(0x0c, 100);
  dsp(0x1c, 100);
  for (const r of [0x2d, 0x3d, 0x4d, 0x5c]) dsp(r, 0);
  // Sample, left, right, attack/decay, sustain/release.
  [
    [0, 58, 51, 0xab, 0x72],
    [1, 45, 45, 0xcb, 0x71],
    [2, 28, 14, 0xa8, 0x70],
    [2, 13, 26, 0xa8, 0x70],
    [3, 57, 57, 0x8f, 0xe0],
    [4, 39, 46, 0x8f, 0xe0],
    [5, 18, 27, 0xda, 0x34],
    [5, 56, 56, 0xcb, 0x53],
  ].forEach(([src, l, r, attack, sustain], i) => {
    const base = i * 16;
    dsp(base, l);
    dsp(base + 1, r);
    dsp(base + 4, src);
    dsp(base + 5, attack);
    dsp(base + 6, sustain);
  });
  code.push(`
 mov $fa,#$7d
 mov $f1,#$01
 mov a,$f4
 mov $02,a
 mov x,#$00
Beat:
 mov $f2,#$4c
 mov a,Keys+x
 mov $03,a`);
  // One trigger mask per tick. Sustaining voices keep their previous pitch.
  tracks.forEach((_, i) =>
    code.push(`
 mov a,High${i}+x
 beq Rest${i}
 mov $f2,#${hex(i * 16 + 3)}
 mov $f3,a
 mov $f2,#${hex(i * 16 + 2)}
 mov a,Low${i}+x
 mov $f3,a
Rest${i}:`),
  );
  code.push(`
 mov $f2,#$4c
 mov $f3,$03
 inc x
 cmp x,#$80
 bne CountTicks
 mov x,#$00
CountTicks:
 mov y,#$08
WaitTick:
 mov a,$f4
 cmp a,$02
 beq Poll
 mov $02,a
 mov $f2,#$72
 mov $f3,$f5
 mov $f2,#$73
 mov $f3,$f6
 mov $f2,#$4c
 mov $f3,#$80
Poll:
 mov a,$fd
 beq WaitTick
 dec y
 bne WaitTick
 jmp Beat`);
  data(
    "Keys",
    tracks[0].map((_, t) =>
      tracks.reduce((m, tr, i) => m | (tr[t] ? 1 << i : 0), 0),
    ),
  );
  tracks.forEach((tr, i) => {
    data(
      "Low" + i,
      tr.map((p) => p & 255),
    );
    data(
      "High" + i,
      tr.map((p) => p >> 8),
    );
  });
  samples.forEach((sample, i) => data("Instrument" + i, sample));
  code.push(
    "base off",
    "arch 65816",
    "TUNE_END:",
    "bells: dw " + [62, 66, 69, 66, 64, 62, 57, 62].map(pitch).join(","),
  );
  return code.join("\n") + "\n";
}

// Pack the attract screen's sky into an independent set of MMC5 entries.
// Only the center 24 x 6 cells change. Reuse the existing sky shades.
export function titleSky(chr, sky) {
  const title = Buffer.from(sky);
  const ink = new Uint8Array(256 * 80);
  const rect = (x, y, w, h, c) => {
    for (let j = 0; j < h; j++) ink.fill(c, 256 * (y + j) + x, 256 * (y + j) + x + w);
  };
  const font = {
    E: [31, 16, 16, 30, 16, 16, 31],
    S: [15, 16, 16, 14, 1, 1, 30],
    T: [31, 4, 4, 4, 4, 4, 4],
    U: [17, 17, 17, 17, 17, 17, 14],
    A: [14, 17, 17, 31, 17, 17, 17],
    R: [30, 17, 17, 30, 20, 18, 17],
    Y: [17, 17, 10, 4, 4, 4, 4],
    K: [17, 18, 20, 24, 20, 18, 17],
  };
  function word(text, scale, sy, y) {
    const width = (text.length * 6 - 1) * scale;
    for (let i = 0; i < text.length; i++)
      for (let r = 0; r < sy * 7; r++)
        for (let u = 0; u < 5; u++) {
          if (!(font[text[i]][Math.floor(r / sy)] & (16 >> u))) continue;
          const x = 128 - width / 2 + i * 6 * scale + u * scale + Math.floor((3 * sy - r) / 4);
          rect(x, y + r, scale, 1, r >= sy * 4 ? 3 : 4);
        }
  }
  word("SKY", 2, 2, 11);
  word("ESTUARY", 4, 3, 30);
  for (let j = 0; j < 3; j++) {
    const w = 30 - j * 7;
    rect(101 - w, 13 + j * 4, w, 2, 4 - j);
    rect(155, 13 + j * 4, w, 2, 4 - j);
  }
  const pixels = ink.slice();
  for (let i = 0; i < ink.length; i++)
    if (ink[i])
      for (let dx = -2; dx <= 2; dx++)
        for (let dy = -1; dy <= 3; dy++) {
          let n = i + dx + dy * 256;
          if (!ink[n]) pixels[n] = 1;
        }
  for (let j = 0; j < 6; j++)
    for (let i = 0; i < 24; i++) {
      const cell = (j + 1) * 32 + i + 4;
      const old = (sky[cell] + ((sky[cell + 320] & 63) << 8)) * 16;
      const id = 256 + j * 24 + i;
      title[cell] = id & 255;
      title[cell + 320] = 0x81;
      for (let y = 0; y < 8; y++)
        for (let b = 0; b < 2; b++) {
          let v = chr[old + y + 8 * b];
          for (let x = 0; x < 8; x++) {
            const c = pixels[(j * 8 + y + 8) * 256 + i * 8 + 32 + x];
            if (!c) continue;
            const m = 128 >> x;
            v = (c - 1) & (1 << b) ? v | m : v & ~m;
          }
          chr[id * 16 + y + 8 * b] = v;
        }
    }
  return title;
}

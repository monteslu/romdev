export const pilot = [
  "000111111000",
  "001333333100",
  "013333333310",
  "133111111131",
  "131122122111",
  "131122122111",
  "133111111131",
  "011333333110",
  "001111111100",
  "012233332210",
  "132233332231",
  "132222222231",
  "011211112110",
  "001220022100",
  "001110011100",
  "011110011110",
];
export const gem = [
  "00011000",
  "00133100",
  "01332310",
  "13222231",
  "01222310",
  "00123100",
  "00011000",
  "00000000",
];

// Still water is shared across views. Draw sparse, irregular glints and
// follow the silhouette with a narrow foam line. Skip neutral GLB backgrounds.
export function coast(pixels, width = 256, height = 240) {
  const water = pixels.slice();
  let seed = 47;
  function random(limit) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * limit);
  }
  for (let i = 0; i < 154; i++) {
    const y = random(height - 22) + 10,
      x = random(width - 12),
      len = random(8) + 2;
    for (let k = 0; k < len; k++) {
      const j = y * width + x + k;
      if (!pixels[j]) water[j] = i % 5 ? 2 : 3;
    }
  }
  for (let j = width; j < pixels.length - width; j++) {
    if (!pixels[j] && (pixels[j - width] || pixels[j - 1] || pixels[j + 1])) water[j] = 3;
    else if (!pixels[j] && pixels[j - 2 * width]) water[j] = 2;
  }
  return water;
}

// Shared by ps1-n64-examples.test.js: is a frame a real scene or one flat shape?
//
// A "flat shape" frame (one polygon on a plain background, a BIOS logo, a blank
// screen) has a handful of colours and one of them covers most of the picture.
// A lit, textured, fogged 3D scene has hundreds. Colours are counted after
// dropping the low 4 bits of each channel, and a colour only counts when at
// least 20 pixels use it, so dither noise and a few stray pixels cannot pass
// for a scene.

/**
 * @param {{width:number, height:number, rgba:Uint8Array}} frame
 * @returns {{colours:number, dominant:number, ok:boolean, why:string}}
 */
export function frameRichness(frame, { minColours = 40, maxDominant = 0.6 } = {}) {
  const bins = new Uint32Array(4096);
  const px = frame.rgba;
  const total = frame.width * frame.height;
  for (let i = 0; i < total * 4; i += 4) bins[((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4)]++;
  let colours = 0, top = 0;
  for (let i = 0; i < 4096; i++) { if (bins[i] >= 20) colours++; if (bins[i] > top) top = bins[i]; }
  const dominant = top / total;
  const ok = colours >= minColours && dominant <= maxDominant;
  return { colours, dominant, ok, why: `${colours} colours (need ${minColours}), largest covers ${(dominant * 100).toFixed(0)}% (max ${maxDominant * 100}%)` };
}

/** Fraction of pixels that differ noticeably between two frames of the same size (1 if sizes differ). */
export function frameDifference(a, b) {
  if (a.width !== b.width || a.height !== b.height) return 1;
  let n = 0;
  const total = a.width * a.height;
  for (let i = 0; i < total * 4; i += 4) {
    if (Math.abs(a.rgba[i] - b.rgba[i]) + Math.abs(a.rgba[i + 1] - b.rgba[i + 1]) + Math.abs(a.rgba[i + 2] - b.rgba[i + 2]) > 48) n++;
  }
  return n / total;
}

/** Require both halves of gameplay to have signal, so a single start chime
 * or a constant DC offset cannot pass for a soundtrack. */
export function hasGameAudio(chunks) {
  const middle = Math.floor(chunks.length / 2);
  function hasSignal(start, end) {
    let lo = Infinity, hi = -Infinity;
    for (let i = start; i < end; i++) {
      for (const sample of chunks[i]) {
        if (sample < lo) lo = sample;
        if (sample > hi) hi = sample;
        if (hi - lo > 256) return true;
      }
    }
    return false;
  }
  return hasSignal(0, middle) && hasSignal(middle, chunks.length);
}

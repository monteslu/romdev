// Compare every candidate against the original pixels. Tile edges carry
// extra weight because discontinuities between neighbors form visible seams.
export function match(tile, atlas, best = Infinity) {
  let id = -1;
  for (let k = 0; k < atlas.length; k++) {
    const candidate = atlas[k];
    let sum = 0;
    for (let i = 0; i < 64; i++) {
      const d = tile[i] - candidate[i];
      sum += d * d * ((i & 7) === 0 || (i & 7) === 7 || i < 8 || i >= 56 ? 2 : 1);
      if (sum >= best) break;
    }
    if (sum < best) {
      id = k;
      best = sum;
    }
  }
  return { id, error: best };
}

// Penalize a seam when adjacent tiles invent an edge absent from the source.
// Optimize against a fixed set of neighbors, then sweep back the other way.
export function joinEdges(frame, table, width) {
  for (const reverse of [false, true]) {
    for (let k = 0; k < frame.length; k++) {
      const i = reverse ? frame.length - 1 - k : k,
        t = frame[i];
      const target = Float32Array.from(t);
      function side(other, start, stride, delta) {
        const src = frame[other],
          actual = table[src.id];
        for (let j = start, n = 0; n < 8; j += stride, n++) {
          const adj = j + delta;
          target[j] += 0.65 * (actual[adj] - src[adj]);
        }
      }
      if (i % width) side(i - 1, 0, 8, 7);
      if (i % width !== width - 1) side(i + 1, 7, 8, -7);
      if (i >= width) side(i - width, 0, 1, 56);
      if (i + width < frame.length) side(i + width, 56, 1, -56);
      t.id = match(target, table).id;
    }
  }
}

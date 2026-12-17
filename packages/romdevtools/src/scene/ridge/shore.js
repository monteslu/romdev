// Filter signed lighting before fitting 4bpp tiles. Keep coverage and light
// separate so a half-covered riverbank can never turn into a yellow highlight.
export function landscape(light, height) {
  const stride = 768;
  const filtered = new Float32Array(512 * 512 * 3);
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const cx = (x + 0.5) * 1.5 - 0.5;
      const p = (y * 512 + x) * 3;
      for (let i = Math.floor(cx) - 2; i <= cx + 3; i++) {
        const w = Math.max(0, 2.75 - Math.abs(i - cx));
        const v = light[y * stride + Math.max(0, Math.min(767, i))];
        filtered[p] += w * (v < 0);
        filtered[p + 1] += w * Math.max(0, v);
        filtered[p + 2] += w * Math.max(0, -v);
      }
    }
  }
  const pixels = new Uint8Array(512 * height);
  for (let y = 0; y < height; y++) {
    const cy = (y + 0.5) * 512 / height - 0.5;
    for (let x = 0; x < 512; x++) {
      let wet = 0, grass = 0, river = 0, total = 0;
      for (let i = Math.floor(cy) - 2; i <= cy + 3; i++) {
        const w = Math.max(0, 2.75 - Math.abs(i - cy));
        const p = (Math.max(0, Math.min(511, i)) * 512 + x) * 3;
        wet += w * filtered[p];
        grass += w * filtered[p + 1];
        river += w * filtered[p + 2];
        // Both horizontal sample phases (0.25, 0.75) have total weight 7.5.
        total += w * 7.5;
      }
      const coverage = wet / total;
      pixels[y * 512 + x] = coverage < 0.16
        ? 1 + Math.round(2.8 * grass / (total - wet))
        : coverage > 0.84
          ? 16 + Math.max(1, Math.min(15, Math.round(7 + (river / wet - 1.25) * 4.5)))
          : 32 + Math.round(coverage * 10);
    }
  }
  return pixels;
}

// Leave a gap between materials for two intermediate blue-green shades.
// The tile fitter can interpolate through this gap at curved edges.
export function shoreValue(v) {
  if (v >= 32) return 9 + (v - 32) * 2;
  return v > 16 ? 28 + Math.max(0, Math.min(3, Math.round((v - 20) / 2))) : 9 - Math.round((v - 1) * 8 / 14);
}

export function shoreIndex(v) {
  return v < 10 ? Math.max(1, 10 - Math.round(v)) : v < 17 ? 10 : v < 24 ? 11 : Math.max(12, Math.round(v) - 16);
}

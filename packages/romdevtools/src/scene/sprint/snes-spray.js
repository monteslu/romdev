// Bright droplets and specular glints sit above the half-add surface.
export function spray(poses, tile) {
  const { round, cos, sin, abs, PI } = Math;
  for (let i = 0; i < 8; i++) {
    tile(
      poses,
      192 + i,
      Uint8Array.from({ length: 64 }, (_, j) => {
        const x = (j % 8) - 3,
          y = (j >> 3) - 3;
        if (i < 4) return Math.hypot(x, y * 0.85) < 0.9 + 0.45 * i ? (y > 0 ? 7 : 9) : 0;
        return (x === 0 || y === 0) && abs(x + y) < i - 3 ? (x + y === 0 ? 9 : 8) : 0;
      }),
    );
    for (let k = 0; k < 2; k++)
      tile(
        poses,
        200 + i * 2 + k,
        Uint8Array.from({ length: 64 }, (_, j) => {
          const y = j >> 3,
            x = (j % 8) + k * 8 - 8 + round(2.4 * sin(y * 3 + i * 0.79));
          return y % 2 || abs(x) > 7 - y * 0.71 ? 0 : abs(x) < 3 ? 2 : 4;
        }),
      );
  }
  const offsets = [],
    points = [];
  for (let n = 0; n < 64; n++) {
    offsets.push(points.length);
    function point(x, y, tile) {
      points.push((round(x) - 3) & 255, (round(y) - 3) & 255, tile);
    }
    for (let i = 0; i < 21; i++) {
      const t = n - (i % 4);
      if (t < 0 || t >= 20) continue;
      const x = (i & 1 ? -1 : 1) * (4 + ((i * 5) % 8) + (0.4 + sin(i * 1.7) * 0.32) * t);
      const y = -t * (20 - t) * (0.08 + 0.14 * (1 + cos(i * 9)) * 0.5);
      point(x, y, 192 + (i + t < 12 ? 2 : 1));
    }
    if (n > 5 && n < 52)
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4 + 0.14 * sin(i * 4),
          r = 6 + 1.81 * n;
        const sparkle = sin(n * 0.31 + i * 1.3);
        if (sparkle > 0.08) point(r * cos(a), (r * sin(a)) / 2.16, 196 + round(sparkle * 2));
      }
    points.push(0, 0, 0);
  }
  return 'glintOffset: dw ' + offsets.join(',') + '\nglintPoints: db ' + points.join(',') + '\n';
}

// Each turn leaves a short-lived wake. Reuse the same graphics
// for all four quadrants, with glints in the leading edge and a dark trough.
export function wake(poses, tile) {
  const offsets = [],
    data = [];
  let id = 0;
  for (let frame = 0; frame < 32; frame++) {
    offsets.push(data.length);
    const r = 7 + frame * 0.79,
      fade = Math.min(1, (32 - frame) / 14);
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 4; x++) {
        const t = Uint8Array.from({ length: 64 }, (_, i) => {
          const u = x * 8 + (i % 8) + 0.5,
            v = y * 8 + (i >> 3) + 0.5;
          const z = Math.hypot(u, v * 2.25) - r + 0.35 * Math.cos(v * 0.75 + frame * 0.26);
          const f = fade * (1 + 0.2 * Math.sin(u + v * 0.82 + frame * 0.43));
          const d = f * (Math.exp(-((z / 1.85) ** 2)) - 0.84 * Math.exp(-(((z + 3) / 1.92) ** 2)));
          if (Math.abs(d) < 0.125) return 0;
          return d < 0 ? (d < -0.45 ? 1 : 3) : d < 0.27 ? 6 : d < 0.58 ? 7 : d < 0.8 ? 8 : 9;
        });
        if (!t.some(Boolean)) continue;
        if (id >= 256) throw Error('wake tile budget');
        tile(poses, 256 + id, t);
        for (let j = 0; j < 4; j++) {
          const dx = j & 1 ? -8 * (x + 1) : 8 * x,
            dy = j & 2 ? -8 * (y + 1) : y * 8;
          data.push(64 + dx, dy & 255, id, 0x29 | (j << 6));
        }
        id++;
      }
    data.push(0);
  }
  return 'wakeIndex: dw ' + offsets.join(',') + '\nwakeData: db ' + data.join(',') + '\n';
}

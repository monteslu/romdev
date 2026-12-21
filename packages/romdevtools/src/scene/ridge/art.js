export function art(chr, expanded = false) {
  function dot(id, x, y, p) {
    for (let b = 0; b < 2; b++)
      chr[id * 16 + 8 * b + y] |= ((p >> b) & 1) << (7 - x);
  }
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++)
      if ((x - 7.5) ** 2 + 12 * (y - 4) ** 2 < 44) dot(2, x, y, 1);
  chr.fill(255, 3 * 16, 3 * 16 + 8);
  // The wavelets break into shorter, dimmer arcs as they expand.
  for (let phase = 0; phase < 8; phase++) {
    for (let j = 0; j < 2; j++) {
      const progress = ((phase + 4 * j) % 8) / 8;
      for (let i = 0; i < 48; i++) {
        const a = (i * Math.PI) / 24;
        if (
          Math.sin(a * 3 + phase * 0.61) + Math.cos(a * 7 - j) <
          progress * 1.8 - 0.75
        )
          continue;
        const x = Math.round(11.5 + Math.cos(a) * (5 + 7 * progress));
        const y = Math.round(3.4 + Math.sin(a) * (1.1 + 2.8 * progress));
        if (x >= 0 && x < 24 && y >= 0 && y < 8)
          dot(
            4 + 3 * phase + (x >> 3),
            x % 8,
            y,
            progress > 0.69 ? 1 : i % 4 === 1 ? 3 : 2,
          );
      }
    }
  }
  const gem = [
    "00011000",
    "00133100",
    "01333210",
    "13232221",
    "12322221",
    "01222110",
    "00121000",
    "00010000",
  ];
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) dot(1, x, y, +gem[y][x]);
  for (let s = 0; s < 16; s++)
    for (let action = 0; action < (expanded ? 8 : 3); action++)
      for (let dir = 0; dir < 5; dir++) {
        const h = expanded ? 30 + s : 29 + Math.round(s * 11 / 15),
          frame = (3 * s + action) * 5 + dir,
          height = expanded ? 48 : 40,
          b = expanded ? 16384 + (s * 16 + action * 2 + (dir >= 3)) * 64 + 18 * (dir % 3) : (1 + (frame >> 2)) * 64 + 15 * (frame % 4);
        // Orthographic render of a jointed fox in local coordinates.
        const angle = (dir * Math.PI) / 4,
          c = Math.cos(angle),
          t = Math.sin(angle);
        const zbuf = new Float32Array(24 * height).fill(-100),
          ink = new Uint8Array(24 * height);
        const jump = expanded ? action >= 6 : action === 2,
          stride = expanded ? [0, 0, 1, 0.32, -1, -0.32, 0.75, -0.6][action] : action === 1;
        function oval(x, y, z, rx, ry, rz, col) {
          const center = c * x + t * z,
            near = c * z - t * x;
          for (let j = height - h; j < height; j++)
            for (let i = 0; i < 24; i++) {
              const u = ((i - 11.5) * 40) / h - center,
                v = ((j - height + 0.5 + h) * 40) / h - y;
              const a = (t * t) / (rx * rx) + (c * c) / (rz * rz),
                b = u * c * t * (1 / (rz * rz) - 1 / (rx * rx));
              const d =
                b * b -
                a *
                  (u * u * ((c * c) / (rx * rx) + (t * t) / (rz * rz)) +
                    (v / ry) ** 2 -
                    1);
              if (d < 0) continue;
              const p = (Math.sqrt(d) - b) / a,
                k = j * 24 + i;
              if (p + near <= zbuf[k]) continue;
              zbuf[k] = p + near;
              const l = (-u / rx) * 0.42 - (v / ry) * 0.68 + (p / rz) * 0.6;
              ink[k] =
                col === 2 && l > 0.98 && (i + j) % 2 === 0
                  ? 3
                  : col === 2 && l < -0.28 && (i + j) & 1
                    ? 1
                    : col;
            }
        }
        const sway = expanded ? 2.5 * stride + (action === 1 ? 2 : 0) : jump ? -2 : stride ? 3 : 0;
        oval(-3 + sway, 30, -6, 3.8, 4.6, 4.5, 2);
        oval(-5 + sway, 27, -9, 2.6, 3, 2.7, 3);
        for (const side of [-1, 1]) {
          const leg = side * (expanded ? 3.6 * stride : stride ? 3.4 : 0.3);
          oval(4 * side, 34, leg, 2.8, 4.3, 2.7, 1);
          oval(4 * side, jump ? 35 : leg < -1 ? 35 : 37, leg + 1, 3.1, 2.1, 3.7, 1);
          oval(7 * side, jump ? 24 : 28, -leg, 2.4, 4.2, 2.7, 2);
          oval(8 * side, jump ? 21 : 31, -leg, 2.4, 2.6, 2.6, 3);
        }
        oval(0, 28, 0, 6.6, 7, 5, 2);
        oval(0, 28, 4, 4.5, 5, 1.7, 3);
        oval(0, 23, 0, 7, 2.2, 6, 1);
        const bob = expanded ? (action === 1 || Math.abs(stride) === 1 ? 1 : 0) : stride ? 1 : 0;
        for (const side of [-1, 1]) {
          for (let j = 0; j < 10; j++)
            oval(
              (8 - 0.22 * j) * side,
              2 + j + bob,
              0,
              1 + 0.39 * j,
              1.3,
              1 + 0.23 * j,
              j < 3 ? 1 : 2,
            );
          oval(7 * side, 8 + bob, 2.6, 1.7, 3, 1, 3);
        }
        oval(0, 14 + bob, 0, 10, 9, 8.25, 2);
        for (const side of [-1, 1]) {
          oval(side * 4.1, 17.5 + bob, 4.8, 4.6, 3.2, 3, 3);
          oval(side * 4, 13.6 + bob, 7.4, 1.45, 2.7, 1.25, 1);
          oval(side * 4 - 0.3, 12.6 + bob, 8.5, 0.56, 0.76, 0.54, 3);
        }
        oval(0, 17.7 + bob, 7.8, 4, 3.3, 2.8, 3);
        oval(0, 16.6 + bob, 10.4, 1.9, 1.35, 1.2, 1);
        for (let y = 0; y < height; y++)
          for (let x = 0; x < 24; x++) {
            const i = y * 24 + x;
            const outline =
              ink[i + 24] ||
              ink[i - 24] ||
              (x && ink[i - 1]) ||
              (x < 23 && ink[i + 1]);
            dot(
              b + 3 * (y >> 3) + (x >> 3),
              x % 8,
              y % 8,
              ink[i] || (outline ? 1 : 0),
            );
          }
      }
}

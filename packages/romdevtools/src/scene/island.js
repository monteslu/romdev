// Tideglass. An irregular headland with a signal tower and wind-shaped firs.
export function island() {
  const mesh = [];
  const grass = [0.22, 0.65, 0.12],
    pine = [0.05, 0.32, 0.12],
    rock = [0.42, 0.39, 0.4],
    brick = [0.96, 0.2, 0.08],
    chalk = [1, 1, 0.88];
  const height = (x, z) =>
    1.2 +
    3.8 * Math.exp(-((x + 4) ** 2 + (z + 6) ** 2) / 32) +
    2.1 * Math.exp(-((x - 8) ** 2 + (z - 3) ** 2) / 14) +
    0.34 * Math.sin(0.5 * x + 0.23 * z) * Math.cos(0.42 * z);
  function ring(x, y, z, r, n, phase = 0) {
    return Array.from({ length: n }, (_, i) => {
      const a = (i * 2 * Math.PI) / n + phase;
      return [x + r * Math.cos(a), y, z + r * Math.sin(a)];
    });
  }
  function connect(a, b, color) {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      mesh.push([a[i], b[i], a[j], color], [a[j], b[i], b[j], color]);
    }
  }
  let prev;
  for (let i = 0; i <= 13; i++) {
    const edge = ring(0, 0, 0, 1, 42).map(([x, , z], j) => {
      const d =
        (i / 13) * (13.5 + 1.5 * Math.sin(j * 0.45) + 0.81 * Math.cos(j * 1.2) + 0.55 * Math.sin(j * 2.66));
      return [d * x, height(d * x, d * z), d * z];
    });
    if (prev) connect(prev, edge, grass);
    prev = edge;
  }
  connect(
    prev,
    prev.map(([x, , z]) => [x * 1.04, -1, z * 1.04]),
    rock,
  );
  function spire(x, z, n, sections, phase = 0) {
    let base;
    for (const [y, r, color] of sections) {
      const next = ring(x, height(x, z) + y, z, r, n, phase);
      if (base) connect(base, next, color);
      base = next;
    }
  }
  spire(-4, -6, 9, [
    [-1, 1.7],
    [0.6, 1.6, rock],
    [2, 1.28, chalk],
    [3.2, 1.17, brick],
    [4.5, 1, chalk],
    [4.65, 1.45, rock],
    [5, 1.45, rock],
    [5.1, 0.9, rock],
    [6.1, 0.9, [1, 0.75, 0.13]],
    [6.2, 1.35, brick],
    [7.4, 0, brick],
  ]);
  for (const [x, z, h] of [
    [6, -6, 4],
    [8, -5, 2.7],
    [-9, 1, 3.5],
    [3, 9, 2.2],
    [-6, 6, 3],
    [9, 4, 3.8],
    [0, -10, 2.5],
  ]) {
    spire(
      x,
      z,
      7,
      [
        [-0.5, 0.38],
        [0.75, 0.32, rock],
        [0.76, h * 0.38, pine],
        [h * 0.67, 0.42, grass],
        [h * 0.55, h * 0.28, pine],
        [h + 0.7, 0, pine],
      ],
      x,
    );
  }
  // A few outlying reefs and isolated sandbars vary the shoreline.
  for (const [x, z, r] of [
    [-11, -9, 0.83],
    [12, 7, 0.55],
    [10, 10, 1.1],
    [-8, 12, 0.64],
    [6, -13, 0.39],
  ]) {
    const base = ring(x, -1, z, r, 6, z);
    const top = ring(x + 0.1, 0, z + 0.16, r * 0.55, 6, z);
    connect(base, top, rock);
    connect(top, ring(x, 0.17, z, 0, 6), chalk);
  }
  return mesh;
}

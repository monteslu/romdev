// A grid covers the playable square in row-major order. Bilinear sampling
// keeps the collision surface and the higher-resolution lighting in sync.
export function surface({ heightMap, relief = 1, channel = 1, seed } = {}) {
  if (
    !Number.isFinite(relief) ||
    relief < 0 ||
    relief > 1.4 ||
    !Number.isFinite(channel) ||
    channel < 0.85 ||
    channel > 1.05
  )
    throw Error("Invalid relief or channel");
  if (heightMap !== undefined) {
    const n = heightMap?.length,
      w = heightMap?.[0]?.length;
    if (
      !Array.isArray(heightMap) ||
      n < 2 ||
      n > 32 ||
      w < 2 ||
      w > 32 ||
      heightMap.some(
        (row) =>
          !Array.isArray(row) || row.length !== w || row.some((h) => !Number.isFinite(h) || h < 0 || h > 5),
      )
    )
      throw Error("heightMap needs a rectangular 2–32 by 2–32 grid with heights from 0 to 5");
  }
  const phase = seed === undefined ? 0 : ((seed * 0.61803398875) % 1) * Math.PI * 2;
  function elevation(x, z, base) {
    if (!heightMap) return base * relief;
    const u = Math.min(1, Math.max(0, (x + 16) / 32)) * (heightMap[0].length - 1);
    const v = Math.min(1, Math.max(0, (z + 16) / 32)) * (heightMap.length - 1);
    const i = Math.min(Math.floor(u), heightMap[0].length - 2);
    const j = Math.min(Math.floor(v), heightMap.length - 2);
    const mix = (row) => row[i] + (row[i + 1] - row[i]) * (u - i);
    return relief * (mix(heightMap[j]) * (1 - (v - j)) + mix(heightMap[j + 1]) * (v - j));
  }
  return { elevation, channel, phase };
}

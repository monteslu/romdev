// Coordinates are in captured pixels, including the N64 core's 2x raster.
// Check both cockpit meters and the illuminated windows of the two towers
// outside the old frustum. Native PSP uses the same view for both builds.
export function demoProbes(platform) {
  if (platform === "psp")
    return {
      native: true,
      strict: true,
      hud: [80, 300].map((x) => ({ x, y: 232, width: 96, height: 38 })),
    };
  const factor = { ps1: 1, ps2: 0.4, n64: 2, dreamcast: 2 }[platform];
  if (!Number.isFinite(factor)) throw Error("Unknown widescreen demo platform");
  const rect = (x, y, w, h) => ({
    x: Math.round(x * factor),
    y: Math.round(y * factor),
    width: Math.round(w * factor),
    height: Math.round(h * factor),
  });
  return {
    anamorphic: true,
    strict: true,
    hud: [16, 212].map((x) => rect(x, 204, 90, 33)),
    edges: [
      { ...rect(2, 44, 16, 20), rgb: [255, 202, 86] },
      { ...rect(286, 32, 20, 18), rgb: [151, 248, 255] },
    ],
  };
}

// Evenly spaced lateral camera anchors, with a smooth wrap at the finish.
// Point spacing and range keep projection tables and drift in byte range.
export function flightCourse(period, { cameraPath, terrain = {} }, fallback, width) {
  const { seed = 8219, relief = 1, channel = 1 } = terrain;
  if (
    !Number.isInteger(seed) ||
    seed < 1 ||
    seed > 2147483646 ||
    !Number.isFinite(relief) ||
    relief < 0 ||
    relief > 1.4 ||
    !Number.isFinite(channel) ||
    channel < 0.85 ||
    channel > 1.05
  )
    throw Error("Invalid flight terrain seed, relief or channel");
  let course = fallback;
  if (cameraPath !== undefined) {
    if (
      !Array.isArray(cameraPath) ||
      cameraPath.length < 4 ||
      cameraPath.length > 12 ||
      cameraPath.some((x) => !Number.isFinite(x) || Math.abs(x) > 48)
    )
      throw Error("cameraPath needs 4 to 12 lateral offsets from -48 to 48");
    course = (z) => {
      const count = cameraPath.length,
        t = ((((z % period) + period) % period) * count) / period;
      const i = Math.floor(t),
        fraction = t - i;
      return (
        cameraPath[i % count] +
        ((cameraPath[(i + 1) % count] - cameraPath[i % count]) * (1 - Math.cos(Math.PI * fraction))) / 2
      );
    };
  }
  return { course, seed, relief, width: (z) => width(z) * channel };
}

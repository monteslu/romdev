// Require a majority of the footprint to be closer than the actor.
// Samples outside the projection are empty, never wrapped into another row.
export function covered(depth, width, x, y, limit, step = 1) {
  let hits = 0;
  for (let row = y - step; row <= y + step; row += step) {
    for (let col = x - step; col <= x + step; col += step) {
      if (col >= 0 && col < width && depth[row * width + col] > limit) hits++;
    }
  }
  return hits >= 5;
}

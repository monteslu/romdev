// Quantize complete tiles using a variance-prioritized tree of vector centroids.
function cluster(list) {
  let error = 0,
    axis = 0,
    peak = 0,
    avg = [];
  for (let i = 0; i < 64; i++) {
    let s = 0,
      q = 0;
    for (const t of list) {
      let x = t[i];
      s += x;
      q += x * x;
    }
    avg.push(s / list.length);
    let v = q - (s * s) / list.length;
    error += v;
    if (v > peak) {
      peak = v;
      axis = i;
    }
  }
  return { error, list, axis, avg };
}
export function quantize(tiles, n) {
  let groups = [cluster(tiles)];
  while (groups.length < n) {
    let k = 0;
    for (let i = 1; i < groups.length; i++)
      if (groups[i].error > groups[k].error) k = i;
    const { axis, avg, list, error } = groups[k];
    if (!error) break;
    const a = [],
      b = [];
    for (let t of list) (t[axis] < avg[axis] ? a : b).push(t);
    groups[k] = cluster(a);
    groups.push(cluster(b));
  }
  return groups.map(({ list, avg }, id) => {
    for (let t of list) t.id = id;
    return avg.map(Math.round);
  });
}

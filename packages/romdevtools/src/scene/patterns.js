// Split the group with the greatest weighted pixel error. Each split
// partitions on one 2-bit pixel. Freeze exact patterns once they fit.
export function fitPatterns(records, limit) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 16128)
    throw Error("NES tileBudget must be 1..16128");
  if (records.length <= limit) {
    records.forEach((record, id) => { record.id = id; });
    return records.map(r => r.bytes);
  }
  for (const record of records) {
    const b = record.bytes;
    record.pixels = Uint8Array.from({length:64}, (_, i) =>
      ((b[i >> 3] >> (7 - (i & 7))) & 1) | (((b[8 + (i >> 3)] >> (7 - (i & 7))) & 1) << 1));
  }
  function group(list) {
    if (list.length === 1) return {list, error:0};
    let axis = 0, variance = 0, error = 0;
    const mean = [];
    for (let i = 0; i < 64; i++) {
      let weight = 0, sum = 0, squares = 0;
      for (const {pixels, count} of list) {
        weight += count;
        sum += pixels[i] * count;
        squares += pixels[i] ** 2 * count;
      }
      mean.push(sum / weight);
      const v = squares - sum * sum / weight;
      error += v;
      if (v > variance) { axis = i; variance = v; }
    }
    return {list, error, axis, mean};
  }
  // Max heap keeps a nearly full 16K atlas from doing quadratic scans.
  const heap = [group(records)];
  function push(item) {
    let i = heap.length;
    while (i && heap[(i-1)>>1].error < item.error) {
      heap[i] = heap[(i-1)>>1];
      i = (i-1)>>1;
    }
    heap[i] = item;
  }
  while (heap.length < limit) {
    const {list, axis, mean} = heap[0];
    const a = [], b = [];
    for (const r of list) (r.pixels[axis] < mean[axis] ? a : b).push(r);
    let i = 0;
    const left = group(a);
    while (2*i+1 < heap.length) {
      let j = 2*i+1;
      if (j+1 < heap.length && heap[j+1].error > heap[j].error) j++;
      if (heap[j].error <= left.error) break;
      heap[i] = heap[j];
      i = j;
    }
    heap[i] = left;
    push(group(b));
  }
  return heap.map(({list,mean}, id) => {
    for (const record of list) record.id = id;
    if (!mean) return list[0].bytes;
    const bytes = Buffer.alloc(16);
    mean.forEach((v,i) => {
      const p = Math.round(v), shift = 7 - (i & 7);
      bytes[i >> 3] |= (p & 1) << shift;
      bytes[8 + (i >> 3)] |= (p >> 1) << shift;
    });
    return bytes;
  });
}

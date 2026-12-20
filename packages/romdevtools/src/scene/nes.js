import { fitPatterns } from "./patterns.js";
import { pilot, gem, coast } from "./art.js";
// MMC5 extended attributes select a 4 KiB CHR bank and palette per tile.
// Reserve bank zero for 16 scales of the pilot plus the signal lights.
function tile(sample) {
  const data = Buffer.alloc(16);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const n = sample(x, y);
      data[y] |= (n & 1) << (7 - x);
      data[y + 8] |= ((n >> 1) & 1) << (7 - x);
    }
  return data;
}

function sprites(chr) {
  for (let n = 0; n < 16; n++) {
    const h = n + 9,
      w = Math.round(h * 0.66);
    for (let i = 0; i < 6; i++)
      tile((x, y) => {
        const row = Math.floor(((y + 8 * (i >> 1) - 24 + h) * 16) / h);
        const col = Math.floor(((x + 8 * (i % 2) - 8 + w / 2) * 12) / w);
        return Number(pilot[row]?.[col] ?? 0);
      }).copy(chr, 16 * (n * 6 + i));
  }
  tile((x, y) => Number(gem[y][x])).copy(chr, 96 * 16);
}

export function nesAssets({ frames, walk }, ocean, tileBudget = 16128) {
  const chr = Buffer.alloc(262144),
    patterns = new Map(),
    cells = [],
    banks = Buffer.alloc(8192 * frames.length);
  sprites(chr);
  for (const [n, { pixels, x, y, size, clip }] of frames.entries()) {
    const image = ocean ? coast(pixels) : pixels;
    const bank = banks.subarray(n * 8192, (n + 1) * 8192);
    for (let i = 0; i < 960; i++) {
      const start = (i >> 5) * 2048 + (i % 32) * 8;
      const counts = [0, 0, 0, 0];
      const bytes = tile((u, v) => {
        const p = image[start + v * 256 + u];
        if (p) counts[p >> 2]++;
        return p & 3;
      });
      const key = bytes.toString("hex");
      if (!patterns.has(key)) patterns.set(key, {bytes, count:0});
      const pattern = patterns.get(key);
      pattern.count++;
      cells.push({ pattern, offset:n * 8192 + i, palette:counts.indexOf(Math.max(...counts)) });
    }
    [x, y, size, clip, walk].forEach((data, k) => bank.set(data, 2048 + 1024 * k));
  }
  const atlas = fitPatterns([...patterns.values()], tileBudget);
  atlas.forEach((bytes, i) => bytes.copy(chr, (256 + i) * 16));
  for (const { pattern, offset, palette } of cells) {
    const id = pattern.id + 256;
    banks[offset] = id & 255;
    banks[offset + 1024] = (id >> 8) | (palette << 6);
  }
  return { files: { "scene.bin": banks, "tiles.chr": chr }, patterns: atlas.length,
    exactPatterns: patterns.size, tileBudget };
}

// One switchable PRG bank per view. Mirror the unused half with padding,
// keeping the last reset bank fixed at $e000.
export function layout(count) {
  const areas = [],
    segments = [],
    source = [];
  function add(name, start, size, file, offset = 0) {
    areas.push(name + ": start=" + start + ", size=" + size + ", file=%O, fill=yes;");
    if (file) {
      segments.push(name + ": load=" + name + ", type=ro;");
      source.push('.segment "' + name + '"');
      if (file !== true) source.push('.incbin "' + file + '", ' + offset + ", " + size);
    }
  }
  add("HEADER", 0, 16, true);
  source.push(".byte $4e,$45,$53,$1a," + count + ",32,$50,0,0,0,0,0,0,0,0,0");
  for (let i = 0; i < count; i++) add("VIEW" + i, 32768, 8192, "scene.bin", 8192 * i);
  for (let i = 0; i < count - 1; i++) add("PAD" + i, 32768, 8192);
  add("FIXED", 57344, 8186, true);
  add("VECTORS", 65530, 6, true);
  for (let i = 0; i < 8; i++) add("CHR" + i, 0, 32768, "tiles.chr", 32768 * i);
  return {
    cfg: "MEMORY {\n" + areas.join("\n") + "\n}\nSEGMENTS {\n" + segments.join("\n") + "\n}\n",
    source: source.join("\n"),
  };
}

export function runtime({ frames, spots }, code) {
  const n = frames.length;
  const { cfg, source } = layout(n);
  const rows = [];
  for (let i = 0; i < n; i++) {
    const a = (Math.round((i * 8) / n) * Math.PI) / 4;
    const r = Math.round(Math.cos(a)) - 32 * Math.round(Math.sin(a));
    const d = Math.round(Math.sin(a)) + 32 * Math.round(Math.cos(a));
    rows.push([r, -r, d, -d]);
  }
  const bytes = (list) => ".byte " + list.map((v) => v & 255).join(",");
  const tables = ["right", "left", "down", "up"].map(
    (name, i) => name + ": " + bytes(rows.map((row) => row[i])),
  );
  return {
    cfg,
    asm: [
      source,
      "MASK = " + (n - 1),
      '.segment "FIXED"',
      ...tables,
      "spotLo: " + bytes(spots),
      "spotHi: " + bytes(spots.map((v) => v >> 8)),
      code,
    ].join("\n"),
  };
}

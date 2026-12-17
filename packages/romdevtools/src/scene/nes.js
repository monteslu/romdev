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
  const pilot = [
    "000111111000",
    "001333333100",
    "013333333310",
    "133111111131",
    "131122122111",
    "131122122111",
    "133111111131",
    "011333333110",
    "001111111100",
    "012233332210",
    "132233332231",
    "132222222231",
    "011211112110",
    "001220022100",
    "001110011100",
    "011110011110",
  ];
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
  const gem = ["00011000", "00133100", "01332310", "13222231", "01222310", "00123100", "00011000", "00000000"];
  tile((x, y) => Number(gem[y][x])).copy(chr, 96 * 16);
}

// Still water is shared across views. Draw sparse, irregular glints and
// follow the silhouette with a narrow foam line. Skip neutral GLB backgrounds.
function coast(pixels) {
  const water = pixels.slice();
  let seed = 47;
  function random(limit) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * limit);
  }
  for (let i = 0; i < 154; i++) {
    const y = random(218) + 10,
      x = random(244),
      len = random(8) + 2;
    for (let k = 0; k < len; k++) {
      const j = y * 256 + x + k;
      if (!pixels[j]) water[j] = i % 5 ? 2 : 3;
    }
  }
  for (let j = 256; j < pixels.length - 256; j++) {
    if (!pixels[j] && (pixels[j - 256] || pixels[j - 1] || pixels[j + 1])) water[j] = 3;
    else if (!pixels[j] && pixels[j - 512]) water[j] = 2;
  }
  return water;
}

export function nesAssets({ frames, walk }, ocean) {
  const chr = Buffer.alloc(262144),
    patterns = new Map(),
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
      if (!patterns.has(key)) {
        const index = 256 + patterns.size;
        if (index >= 16384)
          throw Error("Scene exceeds MMC5 pattern budget. Reduce views or simplify geometry.");
        patterns.set(key, index);
        bytes.copy(chr, index * 16);
      }
      const id = patterns.get(key);
      bank[i] = id & 255;
      bank[1024 + i] = (id >> 8) | (counts.indexOf(Math.max(...counts)) << 6);
    }
    [x, y, size, clip, walk].forEach((data, k) => bank.set(data, 2048 + 1024 * k));
  }
  return { files: { "scene.bin": banks, "tiles.chr": chr }, patterns: patterns.size };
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

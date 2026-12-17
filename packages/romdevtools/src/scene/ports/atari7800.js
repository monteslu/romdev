import { readFile } from "node:fs/promises";
import { renderer } from "../turntable-render.js";

// Each 16 KiB SOUPER bank holds twelve views, with 896 frequent tiles always
// mapped at $c000. MARIA reads a separate palette index per 8x8 stamp.
function bake() {
  const N = 120;
  const { render } = renderer(null, N);
  const tiles = [],
    features = new Map(),
    views = [];
  const dither = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (const tilt of [2, 4, 1])
    for (let f = 0; f < N; f++) {
      const frame = render(f, tilt);
      const pic = [];
      for (let z = 0; z < 26; z++) {
        const row = [];
        for (let part = 0; part < 20; part++) {
          const a = new Float32Array(64);
          let peak = 0;
          for (let k = 0; k < 64; k++) {
            const x = part * 8 + (k % 8),
              y = z * 8 + (k >> 3);
            const u = 127.5 + (x - 79.5) * 1.64,
              v = 119.5 + (y - 103.5) * 0.96,
              i = Math.floor(u),
              j = Math.floor(v);
            const tx = u - i,
              ty = v - j,
              q = 256 * j + i;
            const c =
              (1 - ty) * ((1 - tx) * (frame[q] || 0) + tx * (frame[q + 1] || 0)) +
              ty * ((1 - tx) * (frame[q + 256] || 0) + tx * (frame[q + 257] || 0));
            a[k] = c;
            peak = Math.max(peak, c);
          }
          if (!peak) {
            row.push(0);
            continue;
          }
          const p = Math.max(0, Math.min(7, Math.round((peak - 3) * 1.75)));
          const ramps = [
            [0, 1, 2, 3],
            [0, 1.35, 2.4, 3.55],
            [0, 1.7, 2.85, 4.15],
            [0, 2.1, 3.45, 4.7],
            [0, 2.45, 3.8, 5.3],
            [0, 2.8, 4.2, 5.85],
            [0, 3.1, 4.8, 6.4],
            [0, 3.5, 5.2, 7],
          ][p];
          const data = Buffer.alloc(16);
          for (let k = 0; k < 64; k++) {
            const v = a[k],
              i = v < ramps[1] ? 0 : v < ramps[2] ? 1 : 2;
            const b =
              i +
              Number(
                (v - ramps[i]) / (ramps[i + 1] - ramps[i]) >
                  (dither[((k >> 3) % 4) * 4 + (k % 4)] + 0.5) / 16,
              );
            data[k >> 2] |= b << (6 - 2 * (k % 4));
          }
          const key = data.toString("hex");
          if (!features.has(key)) {
            features.set(key, tiles.length);
            tiles.push({ data: key, count: 0 });
          }
          const id = features.get(key);
          tiles[id].count++;
          row.push((id + 1) * 8 + p);
        }
        pic.push(row);
      }
      views.push(pic);
    }

  return { tiles, views };
}
function pack({ tiles, views }) {
  const bytes = (i) => Buffer.from(tiles[i - 1].data, "hex");
  const pixels = tiles.map(({ data }) =>
    Array.from(Buffer.from(data, "hex")).flatMap((v) => [v >> 6, (v >> 4) & 3, (v >> 2) & 3, v & 3]),
  );
  function putTile(buf, index, id) {
    const at = Math.floor(index / 128) * 2048 + (index % 128) * 2;
    const b = bytes(id);
    for (let y = 0; y < 8; y++) {
      buf[at + 256 * (7 - y)] = b[2 * y];
      buf[at + 256 * (7 - y) + 1] = b[2 * y + 1];
    }
    return at;
  }
  const common = Buffer.alloc(14336);
  const global = new Map();
  tiles
    .map((t, i) => i + 1)
    .sort((a, b) => tiles[b - 1].count - tiles[a - 1].count)
    .slice(0, 896)
    .forEach((id, i) => global.set(id, 49152 + putTile(common, i, id)));
  const banks = Buffer.alloc(31 * 16384);
  for (let n = 0; n < 30; n++) {
    const raw = banks.subarray(n * 16384, (n + 1) * 16384);
    const list = views.slice(n * 12, n * 12 + 12);
    let size = 2;
    const rows = new Map(),
      uses = new Map();
    for (const view of list)
      for (const row of view) {
        const key = row.join(",");
        const words = row.filter(Boolean);
        if (!words.length) continue;
        for (const code of words) {
          const id = code >> 3;
          if (!global.has(id)) uses.set(id, (uses.get(id) || 0) + 1);
        }
        if (!rows.has(key)) {
          rows.set(key, row);
          size += 4 * words.length + 2;
        }
      }
    const groups = Math.floor((15232 - size) / 2048);
    if (groups < 1) throw Error("bank overflow " + n + " " + size);
    const local = new Map(global);
    const order = [...uses.keys()].sort((a, b) => uses.get(b) - uses.get(a));
    order.slice(0, 128 * groups).forEach((id, i) => local.set(id, 32768 + putTile(raw, i, id)));
    const candidates = [...local.keys()];
    for (const id of order.slice(128 * groups)) {
      const a = pixels[id - 1];
      let best = Infinity,
        pick;
      for (const j of candidates) {
        const b = pixels[j - 1];
        let d = 0;
        for (let k = 0; k < 64 && d < best; k++) d += (a[k] - b[k]) ** 2;
        if (d < best) {
          best = d;
          pick = j;
        }
      }
      local.set(id, local.get(pick));
    }
    let cursor = 2048 * groups;
    const empty = cursor + 32768;
    cursor += 2;
    const loc = new Map();
    for (const [key, row] of rows) {
      loc.set(key, cursor + 32768);
      row.forEach((code, x) => {
        if (!code) return;
        const addr = local.get(code >> 3);
        raw[cursor++] = addr;
        raw[cursor++] = 30 + 32 * (code & 7);
        raw[cursor++] = addr >> 8;
        raw[cursor++] = 8 * x;
      });
      cursor += 2;
    }
    list.forEach((view, i) => {
      let j = 15232 + 96 * i;
      function zone(h, p) {
        raw[j++] = h - 1;
        raw[j++] = p >> 8;
        raw[j++] = p;
      }
      zone(16, empty);
      for (const r of view) zone(8, loc.get(r.join(",")) || empty);
      for (let k = 0; k < 5; k++) zone(16, empty);
    });
  }
  const ramps = [];
  for (const hue of [0x90, 0x30, 0x60, 0x00])
    for (const [a, b, c] of [
      [2, 4, 6],
      [3, 5, 7],
      [3, 6, 8],
      [4, 7, 9],
      [5, 8, 11],
      [6, 9, 12],
      [6, 10, 13],
      [7, 11, 14],
    ])
      ramps.push(hue + a, hue + b, c === 14 ? 14 : hue + c, 0);

  return {
    "common.bin": common,
    "views.bin": banks,
    "ramps.bin": Buffer.from(ramps),
  };
}
export async function makeProject() {
  let source =
    '.segment "HEADER"\n.byte 1,"ATARI7800       "\n.byte "UTAH TEAPOT"\n.res 21,0\n.byte 0,8,0,0,16,0,1,1\n';
  for (let i = 0; i < 31; i++)
    source += '.segment "V' + i + '"\n.incbin "views.bin", ' + i * 16384 + ",16384\n";

  source += await readFile(new URL("./atari7800.s", import.meta.url), "utf8");
  const cfg = await readFile(new URL("./atari7800.cfg", import.meta.url), "utf8");
  return {
    files: pack(bake()),
    asm: source,
    cfg,
    ext: "a78",
    views: 120,
    tilts: 3,
    controls: "Left/right spin, up/down tilt, A pauses, B changes glaze, A+B resets.",
  };
}

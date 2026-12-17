import { renderer } from "../turntable-render.js";
import { readFileSync } from "node:fs";

function easyFlash(count) {
  // CRT records in file order. Bootstrap in Ultimax ROMH, then copy the game
  // from ROML to RAM so that both cartridge windows can switch together.
  const mem = [],
    seg = [],
    asm = [];
  function area(name, start, size) {
    mem.push(name + ": start=" + start + ", size=" + size + ", file=%O, fill=yes;");
    seg.push(name + ": load=" + name + ", type=ro;");
    asm.push('.segment "' + name + '"');
  }
  // Literal strings would be translated to PETSCII by the ca65 C64 target.
  area("HEADER", 0, 64);
  asm.push(".byte 67,54,52,32,67,65,82,84,82,73,68,71,69,32,32,32,0,0,0,64,1,0,0,32,1,0");
  for (let n = 0; n <= count; n++)
    for (let h = 0; h < 2; h++) {
      const id = n * 2 + h;
      area("PACKET" + id, 0, 16);
      asm.push(".byte 67,72,73,80,0,0,32,16,0,2,0," + n + "," + (h ? 160 : 128) + ",0,32,0");
      if (!n) {
        if (!h) {
          area("GAME", 8192, 8192);
        } else {
          area("BOOT", 57344, 8186);
          area("VECTORS", 65530, 6);
        }
      } else {
        area("DATA" + id, h ? 40960 : 32768, 8192);
        asm.push('.incbin "scene.bin", ' + (id - 2) * 8192 + ",8192");
      }
    }
  return {
    source: asm.join("\n"),
    cfg: "MEMORY {\n" + mem.join("\n") + "\n}\nSEGMENTS {\n" + seg.join("\n") + "\n}\n",
  };
}

export async function makeProject() {
  const { render } = renderer(null, 192);
  const image = Buffer.alloc(61 * 16384);
  const pattern = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let t = 0; t < 5; t++) {
    const tiles = new Map();
    for (let f = 0; f < 192; f++) {
      const light = render(f, t);
      for (let j = 0; j < 1000; j++) {
        let sum = 0;
        const tile = Buffer.alloc(32);
        for (let k = 0; k < 32; k++) {
          const x = 4 * (j % 40) + (k % 4),
            y = 8 * Math.floor(j / 40) + (k >> 2);
          if (x < 16 || x >= 144) continue;
          const i = (x - 16) * 2 + (y + 20) * 256;
          const v = (light[i] + light[i + 1]) * 0.5;
          tile[k] = v === 0 ? 0 : Math.min(3, Math.floor(0.4 + 0.45 * v + (pattern[k % 16] + 0.5) / 16));
          sum += tile[k];
        }
        if (!sum) continue;
        const key = tile.toString("latin1");
        if (!tiles.has(key)) tiles.set(key, { tile, refs: [] });
        tiles.get(key).refs.push(16384 + 1024 * (192 * t + f) + j);
      }
    }
    let id = 1;
    const lut = [];
    function split(items, n) {
      if (items.length === 1 || n === 1) {
        const mean = new Float64Array(32);
        let total = 0;
        for (const it of items) {
          let w = it.refs.length;
          total += w;
          for (let j = 0; j < 32; j++) mean[j] += it.tile[j] * w;
        }
        const tile = Uint8Array.from(mean, (v) => Math.round(v / total));
        lut[id] = tile;
        for (let j = 0; j < 32; j++) image[t * 2048 + id * 8 + (j >> 2)] |= tile[j] << (6 - (j % 4) * 2);
        id++;
        return;
      }
      let best = -1,
        p = 0,
        m = 0;
      for (let i = 0; i < 32; i++) {
        let s = 0,
          q = 0;
        for (const t of items) {
          const v = t.tile[i];
          s += v;
          q += v * v;
        }
        const sc = items.length * q - s * s;
        if (sc > best) {
          best = sc;
          p = i;
          m = s / items.length;
        }
      }
      const a = [],
        b = [];
      let aw = 0,
        bw = 0;
      for (const t of items) {
        const w = Math.sqrt(t.refs.length);
        if (t.tile[p] < m) {
          a.push(t);
          aw += w;
        } else {
          b.push(t);
          bw += w;
        }
      }
      const na = Math.max(1, n - b.length, Math.min(n - 1, a.length, Math.round((n * aw) / (aw + bw))));
      split(a, na);
      split(b, n - na);
    }
    const all = [...tiles.values()].sort((x, y) => y.refs.length - x.refs.length);
    for (const t of all.splice(0, 64)) split([t], 1);
    split(all, 191);
    for (const t of tiles.values()) {
      let low = 1e9,
        idx = 0;
      for (let i = 1; i < 256; i++) {
        let score = 0;
        const values = lut[i];
        for (let j = 0; j < 32; j++) {
          const d = values[j] - t.tile[j];
          score += d * d;
          if (score >= low) break;
        }
        if (score < low) {
          low = score;
          idx = i;
        }
      }
      for (const off of t.refs) image[off] = idx;
    }
  }
  const { cfg, source } = easyFlash(61);
  return {
    files: { "scene.bin": image },
    asm: source + "\n" + readFileSync(new URL("c64.s", import.meta.url), "utf8"),
    cfg,
    ext: "crt",
    controls:
      "Port 2 joystick. Left/right manually spin. Up/down adjust elevation. Fire toggles pause and cycles glaze.",
    views: 192,
    tilts: 5,
  };
}

import { renderer } from "../turntable-render.js";
import { readFileSync } from "node:fs";
export async function makeProject() {
  const { render } = renderer(null, 136);
  const image = Buffer.alloc(126 * 8192);
  for (let t = 0; t < 3; t++) {
    const base = t * 42 * 8192;
    const unique = new Map();
    for (let f = 0; f < 136; f++) {
      const buffer = render(f, t + 1);
      for (let i = 0; i < 896; i++) {
        const start = (i >> 5) * 2048 + (i & 31) * 8 + 2048;
        const tile = Buffer.alloc(64);
        let sum = 0;
        for (let k = 0; k < 64; k++) {
          const x = k & 7,
            y = k >> 3;
          const l = buffer[start + x + y * 256];
          tile[k] = Math.min(15, Math.round((l * 15) / 7));
          sum += tile[k];
        }
        const ref = base + 65536 + 2048 * f + 2 * i;
        if (!sum) {
          image.writeUInt16LE(64, ref);
          continue;
        }
        const key = tile.toString("latin1");
        if (!unique.has(key)) unique.set(key, { tile, refs: [] });
        unique.get(key).refs.push(ref);
      }
    }
    let id = 65;
    const lut = [];
    function encode(list, n) {
      if (n === 1 || list.length === 1) {
        let total = 0;
        const means = new Float64Array(64);
        for (let it of list) {
          const w = it.refs.length;
          for (let i = 0; i < 64; i++) means[i] += w * it.tile[i];
          for (let ref of it.refs) image.writeUInt16LE(id, ref);
          total += w;
        }
        for (let i = 0; i < 64; i++) {
          const val = Math.round(means[i] / total);
          (lut[id] ??= new Uint8Array(64))[i] = val;
          for (let p = 0; p < 4; p++)
            image[base + 32 * (id - 64) + (i >> 3) * 2 + (p & 1) + 16 * (p >> 1)] |=
              ((val >> p) & 1) << (7 - (i % 8));
        }
        id++;
        return;
      }
      let max = -1,
        pivot = 0,
        mid = 0;
      for (let k = 0; k < 64; k++) {
        let avg = 0,
          varsum = 0;
        for (let it of list) {
          const c = it.tile[k];
          avg += c;
          varsum += c * c;
        }
        const v = varsum * list.length - avg * avg;
        if (v > max) {
          max = v;
          mid = avg / list.length;
          pivot = k;
        }
      }
      let a = [],
        b = [],
        aw = 0,
        bw = 0;
      for (let it of list) {
        const w = Math.sqrt(it.refs.length);
        if (it.tile[pivot] < mid) {
          a.push(it);
          aw += w;
        } else {
          b.push(it);
          bw += w;
        }
      }
      const m = Math.max(1, n - b.length, Math.min(n - 1, a.length, Math.round((n * aw) / (aw + bw))));
      encode(a, m);
      encode(b, n - m);
    }
    encode([...unique.values()], 1983);
    // Final reassignment minimizes actual squared error in the quantized dictionary.
    for (const { tile, refs } of unique.values()) {
      let best = Infinity,
        chosen = 64;
      for (let j = 65; j < id; j++) {
        let s = 0;
        const values = lut[j];
        for (let i = 0; i < 64; i++) {
          const delta = tile[i] - values[i];
          s += delta * delta;
          if (s >= best) break;
        }
        if (s < best) {
          best = s;
          chosen = j;
          if (!s) break;
        }
      }
      for (const ref of refs) image.writeUInt16LE(chosen, ref);
    }
  }
  let mem = "MEMORY { BOOT:start=$e000,size=$1ff6,file=%O,fill=yes; V:start=$fff6,size=10,file=%O;\n";
  let seg = "SEGMENTS { CODE:load=BOOT,type=ro; VEC:load=V,type=ro;\n";
  let source = readFileSync(new URL("pce.s", import.meta.url), "utf8");
  for (let i = 0; i < 127; i++) {
    mem += "B" + i + ":start=$4000,size=8192,file=%O,fill=yes;\n";
    if (i < 126) {
      seg += "B" + i + ":load=B" + i + ",type=ro;\n";
      source += '.segment "B' + i + '"\n.incbin "views.bin",' + 8192 * i + ",8192\n";
    }
  }
  return {
    files: { "views.bin": image },
    asm: source,
    cfg: mem + "}\n" + seg + "}\n",
    ext: "pce",
    controls:
      "Run pauses. Left/right manually spin, Up/down change elevation. A reverses and B cycles glazes.",
    views: 136,
    tilts: 3,
  };
}

// The rotationally symmetric body stays resident. Each view overrides the 128
// tiles that differ most from each cell's median view (spout, handle, lip).
import { renderer } from "../turntable-render.js";
import { readFile } from "node:fs/promises";
export async function makeProject() {
  const N = 128,
    cells = 32 * 24,
    { render } = renderer(null, N);
  const data = Buffer.alloc(5 * 128 * 5632),
    bases = Buffer.alloc(5 * cells * 32);
  function pack(b, start, pixels, pos) {
    for (let i = 0; i < 64; i += 2) b[start + i / 2] = (pixels[pos + i] << 4) | pixels[pos + i + 1];
  }
  for (let tilt = 0; tilt < 5; tilt++) {
    const base = new Uint8Array(cells * 64),
      frames = [];
    for (let k = 0; k < N; k++) {
      const l = render(k, tilt);
      const frame = base.slice();
      for (let t = 0; t < cells; t++) {
        const origin = (24 + 8 * (t >> 5)) * 256 + (t % 32) * 8;
        for (let i = 0; i < 64; i++) {
          const v = l[origin + 256 * (i >> 3) + (i % 8)];
          frame[t * 64 + i] = Math.min(
            15,
            Math.round(
              2.14 * v +
                0.82 * (((Math.sin((origin + 256 * (i >> 3) + (i % 8)) * 78.233) * 4543.71) % 1) * 0.5),
            ),
          );
        }
      }
      frames.push(frame);
    }
    const hist = new Uint8Array(16);
    for (let i = 0; i < base.length; i++) {
      hist.fill(0);
      for (const fr of frames) hist[fr[i]]++;
      let m = 0;
      while (hist[m + 1] !== undefined && hist[m] < 64) {
        hist[m + 1] += hist[m];
        m++;
      }
      base[i] = m;
    }
    for (let t = 0; t < cells; t++) pack(bases, (tilt * cells + t) * 32, base, t * 64);

    for (const [k, fr] of frames.entries()) {
      const at = (tilt * N + k) * 5632;
      const errs = Array.from({ length: cells }, (_, t) => {
        let e = 0;
        for (let i = t * 64; i < t * 64 + 64; i++) e += (fr[i] - base[i]) ** 2;
        data.writeUInt16BE(16 + 896 * (tilt % 2) + t, at + t * 2);
        return { e, t };
      }).sort((a, b) => b.e - a.e);
      for (let j = 0; j < 128; j++) {
        const t = errs[j].t;
        data.writeUInt16BE(16 + cells + j, at + t * 2);
        pack(data, at + 1536 + j * 32, fr, t * 64);
      }
    }
  }
  const read = (name) => readFile(new URL(name, import.meta.url), "utf8");
  const sources = {
    "main.c": await read("genesis.c"),
    "assets.s": await read("genesis.s"),
  };
  return {
    sources,
    language: "c",
    files: { "views.bin": data, "body.bin": bases },
    ext: "bin",
    views: 128,
    tilts: 5,
    controls:
      "Left/right rotate, up/down tilt, A reverse, B glaze, C mute, Start pause. RetroPad y/b/a correspond to A/B/C.",
  };
}

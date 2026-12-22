// Paired, synchronized captures. Measure the image at the expected projection
// rather than auto-aligning it (alignment could hide a crop or zoom).
import { PNG } from "pngjs";
import { z } from "zod";

const pixel = z.number().int().min(0).max(4096);
const rect = z.object({
  x: pixel,
  y: pixel,
  width: pixel.min(2),
  height: pixel.min(2),
});
const byte = pixel.max(255);
const optionsSchema = z
  .object({
    sourceAspect: z
      .number()
      .min(1)
      .lt(16 / 9)
      .optional(),
    strict: z.boolean().default(false),
    anamorphic: z.boolean().default(false),
    native: z.boolean().default(false),
    hud: z
      .array(
        rect.extend({ toX: pixel.optional(), toY: pixel.optional() }).strict(),
      )
      .max(16)
      .default([]),
    edges: z
      .array(
        rect
          .extend({
            rgb: z.tuple([byte, byte, byte]).optional(),
            tolerance: byte.default(12),
          })
          .strict(),
      )
      .max(16)
      .default([]),
  })
  .strict();

function decode(bytes) {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length < 33 ||
    bytes.length > 24 * 1024 * 1024
  )
    throw Error("Expected a PNG up to 24 MiB");
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Bound decompression before pngjs allocates. Interlaced images use an
  // unbounded inflate path. Only accept a single leading image header.
  const w = buf.readUInt32BE(16),
    h = buf.readUInt32BE(20);
  if (
    w < 64 ||
    h < 48 ||
    w > 4096 ||
    h > 4096 ||
    w * h > 4096 * 2160 ||
    buf[28] ||
    buf[24] !== 8 ||
    buf.readUInt32BE(8) !== 13 ||
    buf.toString("latin1", 12, 16) !== "IHDR"
  )
    throw Error(
      "Use non-interlaced 8-bit frame PNGs, 64x48 to 4096x2160 pixels",
    );
  for (let pos = 33, n = 0; pos < buf.length; ) {
    if (
      ++n > 8192 ||
      pos + 12 > buf.length ||
      buf.toString("latin1", pos + 4, pos + 8) === "IHDR"
    )
      throw Error("Invalid or excessive PNG chunks");
    pos += buf.readUInt32BE(pos) + 12;
    if (pos > buf.length) throw Error("Truncated PNG");
  }
  const p = PNG.sync.read(buf);
  for (let i = 3; i < p.data.length; i += 4)
    if (p.data[i] !== 255) throw Error("Use opaque emulator captures");
  return p;
}

function inside(p, { x, y, width, height }) {
  if (x < 0 || y < 0 || x + width > p.width || y + height > p.height)
    throw Error("Probe falls outside the frame");
}

// Integrate a small RGB grid in display coordinates. Subpixel samples reduce
// nearest-neighbor differences from the two different rasterizations.
function grid(p, box, cols, rows) {
  const values = new Float32Array(cols * rows * 3);
  for (let y = 0; y < 4 * rows; y++) {
    const py = Math.floor(box.y + ((y + 0.5) * box.height) / (rows * 4));
    for (let x = 0; x < 4 * cols; x++) {
      const px = Math.floor(box.x + ((x + 0.5) * box.width) / (cols * 4));
      const src = (py * p.width + px) * 4;
      const dst = ((y >> 2) * cols + (x >> 2)) * 3;
      for (let c = 0; c < 3; c++) values[dst + c] += p.data[src + c] / 16;
    }
  }
  return values;
}

const round = (v) => Math.round(v * 100) / 100;
function compare(a, b) {
  let error = 0,
    contrast = 0;
  const mean = [0, 0, 0];
  for (let i = 0; i < a.length; i++) mean[i % 3] += (a[i] * 3) / a.length;
  for (let i = 0; i < a.length; i++) {
    contrast += Math.abs(a[i] - mean[i % 3]);
    error += Math.abs(a[i] - b[i]);
  }
  const detail = contrast / a.length;
  return {
    detail: round(detail),
    error: round(error / a.length),
    match: detail >= 3 && error <= contrast * 0.45,
  };
}

function sideEvidence(p, box) {
  // A whole mirrored/repeated strip or an edge smeared across the extension
  // can look detailed without revealing anything at all.
  const cols = 12,
    rows = 72;
  const a = grid(p, box, cols, rows);
  let horizontal = 0,
    vertical = 0,
    closest = Infinity;
  for (let i = 0; i < a.length; i++) {
    if (i % (cols * 3) >= 3) horizontal += Math.abs(a[i] - a[i - 3]);
    if (i >= cols * 3) vertical += Math.abs(a[i] - a[i - cols * 3]);
  }
  const usable = p.width - 3 * box.width;
  const positions = Math.min(80, Math.ceil((usable * cols) / box.width));
  for (let j = 0; j <= positions; j++) {
    const b = grid(
      p,
      { ...box, x: box.width + (usable * j) / positions },
      cols,
      rows,
    );
    closest = Math.min(closest, compare(a, b).error);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols / 2; x++) {
        const i = (y * cols + x) * 3,
          k = i + (cols - 1 - x * 2) * 3;
        for (let c = 0; c < 3; c++) [b[i + c], b[k + c]] = [b[k + c], b[i + c]];
      }
    closest = Math.min(closest, compare(a, b).error);
  }
  horizontal /= a.length;
  vertical /= a.length;
  return {
    horizontal: round(horizontal),
    vertical: round(vertical),
    closest,
    match: horizontal >= 1 && vertical >= 1 && closest >= 2,
  };
}

export function verifyWide(beforePNG, afterPNG, options = {}) {
  const { native, anamorphic, sourceAspect, strict, hud, edges } =
    optionsSchema.parse(options);
  if (native && (edges.length || anamorphic || sourceAspect !== undefined))
    throw Error(
      "Native PSP checks do not use sourceAspect, extensions or anamorphic mode",
    );
  const a = decode(beforePNG),
    b = decode(afterPNG);
  const reasons = [];
  if (
    !native &&
    a.width === b.width &&
    a.height === b.height &&
    a.data.equals(b.data)
  )
    reasons.push(
      "Unchanged image. Check another camera or a later gameplay frame.",
    );
  if (native) {
    if ([a, b].some((p) => p.width * 272 !== p.height * 480))
      reasons.push("PSP native requires the full 480:272 raster");
  } else if (!anamorphic && Math.abs(b.width - (b.height * 16) / 9) > 1) {
    reasons.push(
      "Expected 16:9 output. Declare anamorphic only for a 16:9 display mapping",
    );
  }
  const pad = native
    ? 0
    : (b.width * (1 - ((sourceAspect ?? 4 / 3) * 9) / 16)) / 2;
  if (!native && pad < 4)
    reasons.push("Too few pixels to measure each extension");
  if (strict) {
    if (!hud.length) reasons.push("A HUD reference is required");
    if (
      !native &&
      (!edges.some((r) => r.rgb && r.x + r.width <= pad) ||
        !edges.some((r) => r.rgb && r.x >= b.width - pad))
    )
      reasons.push("Color references are required at both edges");
  }
  const width = b.width - pad * 2;
  const masks = [];
  const hudChecks = hud.map((r, i) => {
    inside(a, r);
    const sx = width / a.width,
      sy = b.height / a.height;
    const target = {
      x: r.toX ?? pad + r.x * sx,
      y: r.toY ?? r.y * sy,
      width: r.width * sx,
      height: r.height * sy,
    };
    inside(b, target);
    const check = compare(grid(a, r, 24, 24), grid(b, target, 24, 24));
    if (!check.match) {
      reasons.push("HUD mismatch " + i);
      if (!native) {
        const factor = b.width / a.width;
        const scaled = {
          x: r.x * factor,
          y: r.y * sy,
          width: r.width * factor,
          height: r.height * sy,
        };
        const original = compare(grid(a, r, 24, 24), grid(b, scaled, 24, 24));
        if (original.match && original.error < check.error * 0.5) {
          check.sameRaster = a.width === b.width && a.height === b.height;
          check.stretched = true;
          reasons.push(
            "HUD " +
              i +
              " fills its old fraction of the screen and may stretch in 16:9.",
          );
        }
      }
    }
    if (check.match && (r.toX !== undefined || r.toY !== undefined)) {
      const ox = (target.x - pad) / sx,
        oy = target.y / sy;
      if (Math.abs(ox - r.x) > 1 || Math.abs(oy - r.y) > 1) {
        masks.push(r, { x: ox, y: oy, width: r.width, height: r.height });
        check.relocated = true;
      }
    }
    return check;
  });
  const landmarks = {};
  let detail = 0,
    error = 0;
  // Verify top and bottom independently. Large featureless skies are
  // inconclusive even if the center of the scene matches perfectly.
  for (const [name, y0, y1] of [
    ["top", 0, 0.16],
    ["center", 0.16, 0.84],
    ["bottom", 0.84, 1],
  ]) {
    const band = (landmarks[name] = { tested: 0, matched: 0 });
    const rows = name === "center" ? 3 : 1;
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < 6; x++) {
        const sample = (p, left, w) =>
          grid(
            p,
            {
              x: left + (x * w) / 6,
              y: (y0 + (y * (y1 - y0)) / rows) * p.height,
              width: w / 6,
              height: (p.height * (y1 - y0)) / rows,
            },
            10,
            10,
          );
        const first = sample(a, 0, a.width),
          second = sample(b, pad, width);
        // A relocated panel covers different world pixels in the two views.
        // Exclude only intersecting cells for independently matched panels.
        // The full-width crop test below remains completely unmasked.
        let cells = 100;
        if (masks.length) {
          const dx = a.width / 60,
            dy = (a.height * (y1 - y0)) / (rows * 10);
          cells = 0;
          for (let i = 0; i < 100; i++) {
            const left = (10 * x + (i % 10)) * dx,
              top = y0 * a.height + (10 * y + Math.floor(i / 10)) * dy;
            if (
              masks.some(
                (m) =>
                  left < m.x + m.width &&
                  left + dx > m.x &&
                  top < m.y + m.height &&
                  top + dy > m.y,
              )
            )
              continue;
            for (let c = 0; c < 3; c++) {
              first[3 * cells + c] = first[3 * i + c];
              second[3 * cells + c] = second[3 * i + c];
            }
            cells++;
          }
          band.maskedCells = (band.maskedCells ?? 0) + 100 - cells;
          if (cells < 50) continue;
        }
        const r = compare(
          first.subarray(0, 3 * cells),
          second.subarray(0, 3 * cells),
        );
        detail += (r.detail * cells) / 100;
        error += (r.error * cells) / 100;
        if (r.detail >= 3) band.tested++;
        if (r.match) band.matched++;
      }
    if (band.maskedCells > 200 * rows)
      reasons.push("Too much relocated HUD coverage at " + name);
    if (band.matched < 2 || band.matched < band.tested * 0.66)
      reasons.push("Insufficient matching landmarks at " + name);
  }
  if (error > detail * 0.4)
    reasons.push("Projection differs from the expected framing");
  // Check whether a slightly shorter original viewport explains both bands
  // better. This catches fine zooms that still match the coarser landmarks.
  const strip = (p, x, w, trim) =>
    [0, 0.8].map((y) =>
      grid(
        p,
        {
          x,
          width: w,
          y: (trim + y * (1 - 2 * trim)) * p.height,
          height: 0.2 * (1 - 2 * trim) * p.height,
        },
        48,
        24,
      ),
    );
  const bands = strip(b, pad, width, 0);
  const loss = (trim) =>
    strip(a, 0, a.width, trim).map((v, i) => compare(v, bands[i]).error);
  const normal = loss(0);
  let cropHint = 0;
  for (const pixels of [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48]) {
    const trim = pixels / a.height;
    if (trim > 0.13) break;
    if (loss(trim).every((v, i) => v + 0.4 < normal[i] * 0.75)) {
      cropHint = pixels;
      reasons.push("A vertically cropped view fits the landmarks better");
      break;
    }
  }
  const sides = {};
  if (!native && pad >= 4)
    for (const [name, x] of [
      ["left", 0],
      ["right", b.width - pad],
    ]) {
      sides[name] = sideEvidence(b, { x, y: 0, width: pad, height: b.height });
      if (!sides[name].match)
        reasons.push("Missing distinct detail on " + name);
    }
  const edgeChecks = edges.map((r, i) => {
    inside(b, r);
    if (r.x < b.width - pad && r.x + r.width > pad)
      throw Error("Edge probes must lie fully in the new left or right strip");
    const samples = grid(b, r, 16, 16);
    let hits = 0;
    if (r.rgb)
      for (let j = 0; j < samples.length; j += 3) {
        if (r.rgb.every((v, c) => Math.abs(samples[j + c] - v) <= r.tolerance))
          hits++;
      }
    const { detail } = compare(samples, samples);
    const match = r.rgb ? hits >= 2 : detail >= 3;
    if (!match) reasons.push("Edge probe failed " + i);
    return { detail, hits, match };
  });
  return {
    verified: reasons.length === 0,
    mode: native ? "native" : "hor+",
    reasons,
    landmarks,
    cropHint,
    meanError: round(error / 30),
    sides,
    hud: hudChecks,
    edges: edgeChecks,
  };
}

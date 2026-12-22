import test from "node:test";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { verifyWide } from "../src/analysis/wide/verify.js";

// Asymmetric calibration marks in a 16:9 field. No emulator resources required.
function scene(x, y) {
  if (x >= 4 && x < 24 && y >= 32 && y < 52) return [255, 0, 0];
  return [
    (Math.floor((x + y / 3) / 17) * 73 + 128) & 255,
    (Math.floor((y - x / 2) / 14) * 59 + 110) & 255,
    (Math.floor((y + x) / 11) * 37 + 220) & 255,
  ];
}
function image(w, h, fn) {
  const png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      png.data.set([...fn(x, y), 255], (y * w + x) * 4);
  return PNG.sync.write(png);
}
const before = image(240, 180, (x, y) => scene(x + 40, y));
const wide = image(320, 180, scene);
const probe = { x: 6, y: 34, width: 16, height: 16, rgb: [255, 0, 0] };

test("4:3 landmarks and both 16:9 extensions, including requested HUD and color evidence", () => {
  const hud = [{ x: 35, y: 80, width: 32, height: 24 }];
  const result = verifyWide(before, wide, { hud, edges: [probe] });
  assert.ok(result.verified, JSON.stringify(result));
  assert.equal(result.mode, "hor+");
  assert.equal(result.meanError, 0);
  assert.ok(
    !verifyWide(before, wide, { edges: [{ ...probe, rgb: [0, 255, 0] }] })
      .verified,
  );
  assert.ok(
    !verifyWide(before, wide, { hud: [{ ...hud[0], toX: 40 }] }).verified,
  );
  assert.throws(
    () => verifyWide(before, wide, { edges: [{ ...probe, x: 32 }] }),
    /strip/,
  );
});

test("rejects cropped, stretched, flat, smeared, mirrored, one-sided and repeated video", () => {
  for (const fn of [
    (x, y) => scene(40 + x * 0.75, y * 0.75 + 22),
    (x, y) => scene(40 + x * 0.75, y),
    (x, y) => (x < 40 ? [0, 0, 0] : scene(x, y)),
    (x, y) => scene(Math.min(x, 279), y),
    (x, y) => scene(x < 40 ? 79 - x : x, y),
    (x, y) => scene(x >= 280 ? x - 40 : x, y),
    (x, y) => (y < 28 ? [10, 20, 30] : scene(x, y)),
  ])
    assert.equal(
      verifyWide(before, image(320, 180, fn)).verified,
      false,
      fn.toString(),
    );
});

test("anamorphic requires explicit display mapping and matching normalized geometry", () => {
  const squished = image(240, 180, (x, y) => scene((x * 4) / 3, y));
  assert.ok(!verifyWide(before, squished).verified);
  const r = verifyWide(before, squished, { anamorphic: true });
  assert.ok(r.verified, JSON.stringify(r));
  assert.ok(!verifyWide(before, before, { anamorphic: true }).verified);
});

test("native PSP preserves the whole raster and earns no Hor+ verdict", () => {
  const psp = image(480, 272, scene);
  const r = verifyWide(psp, psp, { native: true });
  assert.equal(r.mode, "native");
  assert.ok(r.verified);
  assert.equal(
    verifyWide(psp, image(480, 270, scene), { native: true }).verified,
    false,
  );
  assert.throws(
    () => verifyWide(psp, psp, { native: true, edges: [probe] }),
    /Native/,
  );
});

test("bounds inputs and declines frames without detail", () => {
  const blank = image(320, 180, () => [0, 0, 0]);
  assert.equal(verifyWide(blank, blank).verified, false);
  const huge = Buffer.from(before);
  huge.writeUInt32BE(0xffffffff, 16);
  assert.throws(() => verifyWide(huge, wide), /PNG/);
  assert.throws(() => verifyWide(before, wide, { hud: Array(17).fill(probe) }));
  assert.throws(() => verifyWide(before, wide, { anamorphic: 1 }));
});

test("custom source aspect preserves vertical extent, strict mode needs HUD and both edges", () => {
  const src = image(270, 180, (x, y) => scene(x + 25, y));
  const options = {
    sourceAspect: 1.5,
    strict: true,
    hud: [{ x: 60, y: 48, width: 38, height: 36 }],
    edges: [probe],
  };
  assert.equal(verifyWide(src, wide, options).verified, false);
  options.edges.push({
    x: 306,
    y: 12,
    width: 4,
    height: 4,
    rgb: scene(307, 13),
  });
  assert.ok(verifyWide(src, wide, options).verified);
  assert.equal(verifyWide(src, wide, { ...options, hud: [] }).verified, false);
  assert.throws(() => verifyWide(src, wide, { sourceAspect: 16 / 9 }));
  assert.throws(() =>
    verifyWide(src, wide, { native: true, sourceAspect: 4 / 3 }),
  );
});

test("fine zoom on a native PSP frame fails even at the same display resolution", () => {
  const src = image(480, 272, scene);
  const zoom = image(480, 272, (x, y) =>
    scene(x, Math.floor(2 + ((y + 0.5) * 268) / 272)),
  );
  const result = verifyWide(src, zoom, { native: true });
  assert.equal(result.verified, false);
  assert.ok(result.cropHint > 0);
});
test("identical anamorphic output reports unchanged pixels and a stretched HUD", () => {
  const r = verifyWide(before, before, {
    anamorphic: true,
    hud: [{ x: 35, y: 80, width: 32, height: 24 }],
  });
  assert.equal(r.verified, false);
  assert.ok(r.reasons.some((s) => s.includes("Unchanged")));
  assert.equal(r.hud[0].sameRaster, true);
});
test("HUD stretched to screen is detected even with different capture dimensions", () => {
  const stretched = image(320, 180, (x, y) =>
    scene(Math.floor(x * 0.75) + 40, y),
  );
  const r = verifyWide(before, stretched, {
    hud: [{ x: 35, y: 80, width: 32, height: 24 }],
  });
  assert.ok(r.hud[0].stretched);
  assert.equal(r.hud[0].sameRaster, false);
  assert.equal(r.verified, false);
});

test("only matched relocated panels occlude scenery and they cannot excuse a crop", () => {
  const panel = (x, _y) => (x < 15 ? [240, 250, 255] : [0, 0, 15]);
  const hud = [{ x: 10, y: 140, width: 30, height: 32, toX: 5 }];
  const a = image(240, 180, (x, y) =>
    x >= 10 && x < 40 && y >= 140 && y < 172
      ? panel(x - 10, y)
      : scene(x + 40, y),
  );
  const candidate = (trim, hide) =>
    image(320, 180, (x, y) =>
      !hide && x >= 5 && x < 35 && y >= 140 && y < 172
        ? panel(x - 5, y)
        : scene(x, Math.floor(trim + (y * (180 - 2 * trim)) / 180)),
    );
  const ok = verifyWide(a, candidate(0, false), { hud });
  assert.ok(ok.verified, JSON.stringify(ok.reasons));
  assert.ok(ok.hud[0].relocated);
  assert.ok(ok.landmarks.bottom.maskedCells > 0);
  const fail = verifyWide(a, candidate(0, true), { hud });
  assert.equal(fail.verified, false);
  assert.equal(fail.landmarks.bottom.maskedCells, undefined);
  const cropped = verifyWide(a, candidate(12, false), { hud });
  assert.ok(cropped.hud[0].match);
  assert.equal(cropped.verified, false);
});
test("very large matching panels cannot hide a whole band of the frame", () => {
  const a = image(240, 180, scene);
  const r = verifyWide(a, wide, {
    hud: [{ x: 0, y: 0, width: 200, height: 70, toX: 0 }],
  });
  assert.ok(r.hud[0].match);
  assert.ok(r.reasons.some((reason) => reason.includes("coverage")));
  assert.equal(r.verified, false);
});

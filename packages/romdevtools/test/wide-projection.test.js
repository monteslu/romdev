import { test } from "node:test";
import assert from "node:assert/strict";
import {
  scanProjection,
  patchProjection,
} from "../src/analysis/wide/projection.js";

function pack(platform, original, target, extra = {}) {
  const found = scanProjection(original, { platform, ...extra });
  return patchProjection(original, {
    ...found,
    targets: [target ?? found.candidates[0]],
    ...extra,
  });
}

test("PS2 EE projection matrix preserves every other coefficient, binds source, emits PNACH", () => {
  const m = Buffer.alloc(72);
  const matrix = [1.5, 0, 0, 0, 0, 2, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0];
  matrix.forEach((v, i) => m.writeFloatLE(v, 8 + i * 4));
  const found = scanProjection(m, { platform: "ps2" });
  assert.equal(found.candidates[0].kind, "matrix");
  const opts = { ...found, targets: found.candidates, eeBase: 0x110000 };
  const { manifest, bytes, pnach } = patchProjection(m, opts);
  assert.equal(manifest.guards.length, 64);
  assert.equal(manifest.verified, false);
  assert.equal(bytes.readFloatLE(8), 1.125);
  assert.equal(m.readFloatLE(8), 1.5);
  assert.deepEqual(bytes.subarray(12), m.subarray(12));
  assert.equal(
    pnach,
    "[Romdev Hor+ 16:9]\ngsaspectratio=16:9\npatch=1,EE,00110008,word,3F900000\n",
  );
  // The portable manifest replays as data, without trusting its edit list.
  assert.deepEqual(
    patchProjection(m, JSON.parse(JSON.stringify(manifest))).bytes,
    bytes,
  );
  assert.throws(
    () => patchProjection(m, { ...opts, eeBase: 0x2000000 }),
    /EE RAM/,
  );
  assert.throws(
    () =>
      patchProjection(m, {
        ...opts,
        targets: [opts.targets[0], opts.targets[0]],
      }),
    /Overlapping/,
  );
  m.writeFloatLE(3, 28);
  assert.throws(() => patchProjection(m, opts), /hash/);
  assert.throws(
    () =>
      patchProjection(m, {
        ...opts,
        sourceHash: scanProjection(m, { platform: "ps2" }).sourceHash,
      }),
    /matrix/,
  );
});

test("N64 split s16.16 m00 changes both halves in z64/v64/LE dword memory order", () => {
  const original = Buffer.alloc(72);
  original.writeUInt32BE(0x80371240);
  const x = 0.9375;
  const matrix = [x, 0, 0, 0, 0, 1.25, 0, 0, 0, 0, -1.1, -1, 0, 0, -0.2, 0];
  matrix.forEach((v, i) => {
    const q = Math.round(v * 65536);
    original.writeInt16BE(q >> 16, 8 + i * 2);
    original.writeUInt16BE(q & 65535, 40 + i * 2);
  });
  for (const endian of ["be", "le", "v64"]) {
    const swap = (b) =>
      endian === "be" ? b : endian === "v64" ? b.swap16() : b.swap32();
    const raw = swap(Buffer.from(original));
    const found = scanProjection(raw, { platform: "n64" });
    const t = found.candidates[0];
    assert.equal(found.endian, endian);
    assert.deepEqual(
      [t.offset, t.format, t.kind, t.value],
      [8, "n64", "matrix", x],
    );
    const { bytes } = patchProjection(raw, { ...found, targets: [t] });
    const desired = Buffer.from(original);
    desired.writeUInt16BE(0xb400, 40);
    assert.deepEqual(swap(bytes), desired);
  }
  // Integral component changes across unity.
  original.writeUInt16BE(1, 8);
  original.writeUInt16BE(0x2000, 40);
  original.writeUInt16BE(0x8000, 50);
  const { bytes } = pack("n64", original);
  assert.equal(bytes.readUInt16BE(8), 0);
  assert.equal(bytes.readUInt16BE(40), 0xd800);
});

test("PSP is protected by default, including its physical 480x272 aspect", () => {
  const raw = Buffer.alloc(4);
  raw.writeFloatLE(4 / 3);
  const found = scanProjection(raw, { platform: "psp" });
  assert.ok(found.alreadyWide);
  assert.equal(found.candidates.length, 0);
  const target = { offset: 0, kind: "aspect", format: "f32", value: 4 / 3 };
  assert.throws(
    () => patchProjection(raw, { ...found, targets: [target] }),
    /Already wide/,
  );
  const { bytes } = pack("psp", raw, target, { sourceAspect: 4 / 3 });
  assert.equal(bytes.readFloatLE(), Math.fround(16 / 9));
});

test("Dreamcast degree and radian horizontal FOV obey constant vertical tangent", () => {
  const raw = Buffer.alloc(8);
  raw.writeFloatLE(90);
  raw.writeFloatLE(Math.PI / 2, 4);
  const found = scanProjection(raw, { platform: "dreamcast" });
  assert.equal(found.candidates.length, 2);
  const { bytes } = patchProjection(raw, {
    ...found,
    targets: found.candidates,
  });
  assert.ok(Math.abs(bytes.readFloatLE() - 106.2602) < 0.0001);
  assert.ok(
    Math.abs(Math.tan(bytes.readFloatLE(4) / 2) / (16 / 9) - 0.75) < 1e-6,
  );
  assert.equal(
    scanProjection(raw, { platform: "dreamcast", start: 1, length: 7 })
      .candidates[0].offset,
    4,
  );
});

test("PS1 signed Q12 and Q16 constants use 32-bit storage and strict old values", () => {
  const raw = Buffer.alloc(12);
  raw.writeInt32LE(3072);
  raw.writeInt32LE(87381, 4);
  raw.writeInt32LE(8192, 8);
  const found = scanProjection(raw, { platform: "ps1" });
  const scale = { offset: 8, kind: "xScale", format: "q12", value: 2 };
  const { bytes } = patchProjection(raw, {
    ...found,
    targets: [...found.candidates, scale],
  });
  assert.deepEqual(
    [0, 4, 8].map((i) => bytes.readInt32LE(i)),
    [2304, 116508, 6144],
  );
  assert.throws(() => pack("ps1", raw, { ...scale, value: 3 }), /Unexpected/);
  assert.throws(() => pack("ps1", raw, { ...scale, offset: 9 }), /aligned/);
  assert.throws(() => pack("ps1", raw, scale, { eeBase: 0 }), /PNACH/);
});

test("explicit raw integer projection scales work on both byte orders", () => {
  for (const platform of ["ps1", "n64", "ps2", "dreamcast"]) {
    const b = Buffer.alloc(8),
      i = platform === "n64" ? 7 : 4;
    b[i] = 12;
    const { bytes } = pack(platform, b, {
      offset: 4,
      format: "i32",
      kind: "xScale",
      value: 12,
    });
    assert.equal(bytes[i], 9);
  }
});

test("optional UI and culling fields use independent transforms and preserve packed neighbours", () => {
  const raw = Buffer.alloc(16, 0xcd);
  raw.writeInt16LE(0, 2);
  raw.writeInt16LE(48, 4);
  raw.writeFloatLE(-0.5, 8);
  raw.writeFloatLE(12, 12);
  const targets = [
    { kind: "hudX", center: 160, format: "i16", offset: 2, value: 0 },
    { kind: "hudWidth", format: "i16", offset: 4, value: 48 },
    { kind: "hudX", center: 0, format: "f32", offset: 8, value: -0.5 },
    { kind: "cullXLimit", format: "f32", offset: 12, value: 12 },
  ];
  const found = scanProjection(raw, { platform: "ps2" });
  const { bytes, pnach } = patchProjection(raw, {
    ...found,
    targets,
    eeBase: 0x120000,
  });
  assert.equal(bytes.readInt16LE(2), 40);
  assert.equal(bytes.readInt16LE(4), 36);
  assert.equal(bytes.readUInt16LE(0), 0xcdcd);
  assert.equal(bytes.readUInt16LE(6), 0xcdcd);
  assert.equal(bytes.readFloatLE(8), -0.375);
  assert.equal(bytes.readFloatLE(12), 16);
  assert.match(pnach, /patch=1,EE,00120002,short,0028/);
  assert.throws(
    () => pack("ps2", raw, { ...targets[0], center: undefined }),
    /center/,
  );
});

test("an early run of fixed point or inverse hits cannot hide the direct Dreamcast ratio", () => {
  const bytes = Buffer.alloc(256);
  for (let i = 0; i < 120; i += 4) bytes.writeInt32LE(3072, i);
  bytes.writeFloatLE(0.75, 120);
  bytes.writeFloatLE(4 / 3, 248);
  const r = scanProjection(bytes, { platform: "dreamcast", limit: 1 });
  assert.equal(r.candidates[0].offset, 248);
});
test("cartridge titles identify a selected image across N64 byte orders", () => {
  const bytes = Buffer.alloc(80);
  bytes.writeUInt32BE(0x80371240);
  bytes.write("RACING TEST", 32);
  bytes.write("NABE", 59);
  bytes[63] = 2;
  for (const input of [
    bytes,
    Buffer.from(bytes).swap16(),
    Buffer.from(bytes).swap32(),
  ]) {
    const r = scanProjection(input, { platform: "n64" });
    assert.deepEqual(r.cartridge, {
      title: "RACING TEST",
      code: "NABE",
      revision: 2,
    });
  }
});

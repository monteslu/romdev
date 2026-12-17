// Static, self-contained glTF 2.0. Bake node transforms into Y-up triangles.
import { open } from "node:fs/promises";

function check(ok, reason) {
  if (!ok) throw Error("scene3d GLB: " + reason);
}
const natural = (n) => Number.isSafeInteger(n) && n >= 0;

function matrix(node) {
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [a, b, c] = node.scale ?? [1, 1, 1];
  const m = node.matrix ?? [
    a * (1 - 2 * (y * y + z * z)),
    a * 2 * (x * y + w * z),
    a * 2 * (x * z - w * y),
    0,
    b * 2 * (x * y - w * z),
    b * (1 - 2 * (x * x + z * z)),
    b * 2 * (y * z + w * x),
    0,
    c * 2 * (x * z + w * y),
    c * 2 * (y * z - w * x),
    c * (1 - 2 * (x * x + y * y)),
    0,
    ...(node.translation ?? [0, 0, 0]),
    1,
  ];
  check(m.length === 16 && m.every(Number.isFinite), "invalid node transform");
  return m;
}

export async function loadGlb(path) {
  const file = await open(path, "r");
  let bytes;
  try {
    const stat = await file.stat();
    check(
      stat.isFile() && stat.size >= 28 && stat.size <= 16777216,
      "expected a regular GLB file up to 16 MiB",
    );
    bytes = Buffer.alloc(stat.size);
    for (let offset = 0; offset < bytes.length; ) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset);
      check(bytesRead > 0, "incomplete file");
      offset += bytesRead;
    }
  } finally {
    await file.close();
  }
  const u32 = (i) => bytes.readUInt32LE(i);
  check(
    u32(0) === 0x46546c67 && u32(4) === 2 && u32(8) === bytes.length && u32(16) === 0x4e4f534a,
    "invalid header",
  );
  const end = 20 + u32(12);
  check(
    end + 8 <= bytes.length && u32(end + 4) === 0x004e4942 && end + 8 + u32(end) === bytes.length,
    "missing BIN chunk",
  );
  const doc = JSON.parse(bytes.toString("utf8", 20, end));
  const bin = bytes.subarray(end + 8);
  check(
    doc.asset?.version === "2.0" &&
      doc.buffers?.length === 1 &&
      !doc.buffers[0].uri &&
      natural(doc.buffers[0].byteLength) &&
      doc.buffers[0].byteLength <= bin.length,
    "requires embedded glTF 2.0 data",
  );
  check(
    !doc.animations?.length && !doc.extensionsRequired?.length,
    "export static geometry without required extensions",
  );
  function accessor(index, pos) {
    const a = doc.accessors?.[index];
    const v = doc.bufferViews?.[a?.bufferView];
    check(
      v?.buffer === 0 &&
        !v.extensions &&
        !a.sparse &&
        !a.normalized &&
        natural(a.count) &&
        (pos
          ? a.type === "VEC3" && a.componentType === 5126
          : a.type === "SCALAR" && [5121, 5123, 5125].includes(a.componentType)),
      "unsupported position or index accessor",
    );
    const size = pos ? 12 : a.componentType === 5121 ? 1 : a.componentType === 5123 ? 2 : 4;
    const base = v.byteOffset ?? 0,
      start = a.byteOffset ?? 0,
      stride = v.byteStride ?? size;
    check(
      [base, start, stride, v.byteLength].every(natural) &&
        stride >= size &&
        stride <= 252 &&
        base + v.byteLength <= doc.buffers[0].byteLength &&
        a.count &&
        start + (a.count - 1) * stride + size <= v.byteLength,
      "accessor outside buffer",
    );
    return {
      count: a.count,
      read(i) {
        check(natural(i) && i < a.count, "bad vertex index");
        const p = base + start + i * stride;
        return pos ? [0, 4, 8].map((k) => bin.readFloatLE(p + k)) : bin.readUIntLE(p, size);
      },
    };
  }

  const triangles = [],
    seen = new Set();
  function visit(id, parent, level) {
    const node = doc.nodes?.[id];
    check(
      node && natural(id) && !seen.has(id) && level < 64 && seen.size < 4096 && node.skin == null,
      "invalid, skinned or excessive nodes",
    );
    seen.add(id);
    const m = matrix(node).map((_, i, M) =>
      [0, 1, 2, 3].reduce((s, k) => s + parent[(i % 4) + 4 * k] * M[i - (i % 4) + k], 0),
    );
    if (node.mesh != null)
      for (const p of doc.meshes[node.mesh].primitives) {
        check((p.mode ?? 4) === 4 && !p.targets && !p.extensions, "requires uncompressed static triangles");
        const vertices = accessor(p.attributes.POSITION, true);
        const indices = p.indices == null ? null : accessor(p.indices, false);
        const n = indices?.count ?? vertices.count;
        check(n % 3 === 0 && n && triangles.length + n / 3 <= 20000, "expected up to 20000 triangles");
        const color = doc.materials?.[p.material]?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1];
        check(
          Array.isArray(color) && color.length >= 3 && color.length <= 4 && color.every(Number.isFinite),
          "invalid material",
        );
        function point(i) {
          const [x, y, z] = vertices.read(indices ? indices.read(i) : i);
          const xyz = [0, 1, 2].map((k) => x * m[k] + y * m[k + 4] + z * m[k + 8] + m[k + 12]);
          check(xyz.every(Number.isFinite), "non-finite vertex");
          return xyz;
        }
        for (let i = 0; i < n; i += 3) triangles.push([point(i), point(i + 1), point(i + 2), color]);
      }
    for (const child of node.children ?? []) visit(child, m, level + 1);
  }
  for (const root of doc.scenes?.[doc.scene ?? 0]?.nodes ?? []) visit(root, matrix({}), 0);
  check(triangles.length, "no triangles in default scene");
  return triangles;
}

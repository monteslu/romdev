// A wasm cart's linear memory: its declared limits (read from the module's
// bytes: the memory import or the memory section) and its size now. What
// wasm({op:'info'}), catalog status and the `wasm.memory` field report, so a
// cart near its ceiling is one call to see, never a binary search with reads.
//
// Linear memory never shrinks, so the size now is also the most the cart has
// held since it was loaded (its peak).
//
// Plain JS ESM + JSDoc.

export const WASM_PAGE = 65536;
/** wasm32's address space in pages: the ceiling when a module declares no maximum */
export const WASM32_MAX_PAGES = 65536;

/**
 * The first memory's limits in a wasm binary: an imported memory (import
 * section, kind 2) or a defined one (memory section, id 5).
 * @param {Uint8Array} bytes
 * @returns {{initial:number, maximum:number|null, shared:boolean, imported:boolean, memory64:boolean}|null}
 */
export function parseWasmMemoryLimits(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (buf.length < 8 || buf[0] !== 0x00 || buf[1] !== 0x61 || buf[2] !== 0x73 || buf[3] !== 0x6d) return null;
  let pos = 8;
  const leb = () => {
    let result = 0, mul = 1, b;
    do {
      if (pos >= buf.length) throw new Error("truncated LEB128");
      b = buf[pos++];
      result += (b & 0x7f) * mul;
      mul *= 128;
    } while (b & 0x80);
    return result;
  };
  const limits = (imported) => {
    const flags = buf[pos++];
    const initial = leb();
    const maximum = flags & 0x01 ? leb() : null;
    return { initial, maximum, shared: !!(flags & 0x02), imported, memory64: !!(flags & 0x04) };
  };
  try {
    while (pos < buf.length) {
      const id = buf[pos++];
      const size = leb();
      const end = pos + size;
      if (id === 2) {
        const count = leb();
        for (let i = 0; i < count; i++) {
          let n = leb(); pos += n; // module name (read the length first: `pos += leb()` reads pos before leb moves it)
          n = leb(); pos += n; // field name
          const kind = buf[pos++];
          if (kind === 0x00) leb();
          else if (kind === 0x01) { pos++; const f = buf[pos++]; leb(); if (f & 0x01) leb(); }
          else if (kind === 0x02) return limits(true);
          else if (kind === 0x03) pos += 2;
          else if (kind === 0x04) { pos++; leb(); } // tag
          else return null;
        }
      } else if (id === 5) {
        if (leb() < 1) return null;
        return limits(false);
      } else if (id > 5 && id !== 0 && id !== 12) {
        return null; // past where a memory can be declared
      }
      pos = end;
    }
  } catch { return null; }
  return null;
}

/**
 * The memory report: size now (= the peak since load: wasm memory never
 * shrinks), the declared ceiling and the headroom left.
 * @param {number} bytes  memory.buffer.byteLength now
 * @param {ReturnType<typeof parseWasmMemoryLimits>} lim
 * @param {number|null} [atLoad]  bytes right after the load
 */
export function memoryReport(bytes, lim, atLoad = null) {
  const pages = Math.floor(bytes / WASM_PAGE);
  const declared = lim?.maximum ?? null;
  const maxPages = declared ?? (lim?.memory64 ? null : WASM32_MAX_PAGES);
  const maxBytes = maxPages == null ? null : maxPages * WASM_PAGE;
  const headroomBytes = maxBytes == null ? null : Math.max(0, maxBytes - bytes);
  const r = {
    bytes,
    mb: Math.round(bytes / 1048576 * 10) / 10,
    pages,
    peakBytes: bytes,
    initialPages: lim?.initial ?? null,
    maxPages,
    maxBytes,
    maxDeclared: lim ? declared != null : null,
    headroomBytes,
    usedOfMax: maxBytes ? Math.round(bytes / maxBytes * 1000) / 1000 : null,
    shared: lim?.shared ?? null,
    imported: lim?.imported ?? null,
    ...(atLoad != null ? { grownSinceLoadBytes: bytes - atLoad } : {}),
  };
  // one grow step from the ceiling: an allocator asking for a few MB more gets nothing
  r.nearCeiling = headroomBytes != null && headroomBytes < Math.max(16 * 1048576, (maxBytes ?? 0) * 0.02);
  r.note = "wasm memory never shrinks: bytes is also the peak since the load." +
    (lim == null ? " The module's limits could not be read, so maxPages is wasm32's ceiling." : declared == null ? " The module declares no maximum: maxPages is wasm32's 4 GiB address space." : "") +
    (r.nearCeiling ? " NEAR THE CEILING: a memory.grow can fail here, and a cart allocator that cannot grow usually aborts as a wasm `unreachable` trap." : "");
  return r;
}

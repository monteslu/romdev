// Inspect the final DOSBox code section before asking V8 to compile it.
// This targets wasm32 Emscripten with single-byte local value types.
import { readFileSync } from "node:fs";

export function checkLocals(bytes) {
  let pos = 8;
  function uint() {
    let value = 0;
    for (let shift = 0; shift <= 28 && pos < bytes.length; shift += 7) {
      const byte = bytes[pos++];
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
    throw Error("Invalid wasm32 length");
  }
  while (pos < bytes.length) {
    const id = bytes[pos++];
    const end = uint() + pos;
    if (end > bytes.length) throw Error("Truncated WASM section");
    if (id !== 10) { pos = end; continue; }
    const count = uint();
    let max = 0;
    for (let i = 0; i < count; ++i) {
      const next = uint() + pos;
      let locals = 0;
      for (let groups = uint(); groups > 0; --groups) {
        locals += uint();
        pos++;
      }
      if (pos > next || next > end) throw Error("Invalid function body");
      // The broken Asyncify build had 28,683 in a single CPU dispatch loop.
      if (locals > 8192) throw Error(`DOSBox function ${i} has ${locals} locals. Check CPU_Core_* Asyncify exclusions before running.`);
      max = Math.max(max, locals);
      pos = next;
    }
    if (pos !== end || !count) throw Error("Invalid WASM code section");
    return max;
  }
  throw Error("No WASM code section");
}
if (import.meta.main) console.log("DOSBox maximum locals per function", checkLocals(readFileSync(process.argv[2])));

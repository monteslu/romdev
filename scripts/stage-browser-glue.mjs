// One-time migration for existing Emscripten 4.0.18 MEMFS artifacts. Future
// builds use node,web,worker. The legacy browser path requires wasmBinary.
import { readFileSync, writeFileSync } from "node:fs";
import { BROWSER_GLUE } from "./browser-glue.mjs";
for (const [pkg, files] of Object.entries(BROWSER_GLUE)) {
  for (const name of files) {
    const url = new URL("../packages/" + pkg + "/wasm/" + name, import.meta.url);
    const js = readFileSync(url, "utf8");
    if (!/ENVIRONMENT_IS_NODE\s*=\s*true\b/.test(js)) continue;
    const out = js
      .replace(
        /ENVIRONMENT_IS_NODE\s*=\s*true\b/,
        'ENVIRONMENT_IS_NODE=typeof process==="object" && !!process?.versions?.node && process.type!=="renderer"',
      )
      .replace(
        /ENVIRONMENT_IS_WORKER\s*=\s*false\b/,
        'ENVIRONMENT_IS_WORKER=typeof WorkerGlobalScope!=="undefined"',
      )
      .replace(/ENVIRONMENT_IS_WEB\s*=\s*false\b/, 'ENVIRONMENT_IS_WEB=typeof window==="object"');
    writeFileSync(url, out);
  }
}

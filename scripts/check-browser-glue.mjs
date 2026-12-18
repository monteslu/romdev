// Run with node --experimental-vm-modules scripts/check-browser-glue.mjs.
// Instantiate the shipped bytes without Node globals. No module resolution
// callback is provided, so any import of Node builtins fails the test.
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { BROWSER_GLUE } from "./browser-glue.mjs";
for (const [pkg, files] of Object.entries(BROWSER_GLUE))
  for (const name of files) {
    const url = new URL("../packages/" + pkg + "/wasm/" + name, import.meta.url);
    const wasmBinary = readFileSync(new URL(name.replace(/\.js$/, ".wasm"), url));
    for (const context of [{ window: {} }, { WorkerGlobalScope: class {} }]) {
      const globals = {
        ...context,
        console,
        performance,
        URL,
        TextEncoder,
        TextDecoder,
        atob,
        btoa,
        setTimeout,
        clearTimeout,
        queueMicrotask,
        crypto,
      };
      globals.self = globals;
      const script = new vm.SourceTextModule(readFileSync(url, "utf8"), {
        context: vm.createContext(globals),
        initializeImportMeta(m) {
          m.url = "https://example.com/" + name;
        },
      });
      try {
        await script.link(() => {
          throw Error("unexpected dependency");
        });
        await script.evaluate();
        const core = await script.namespace.default({ wasmBinary, noInitialRun: true });
        if (!core.HEAPU8 && !core.FS && !core.callMain) throw Error("Missing exports");
      } catch (e) {
        console.error(pkg, name, String(e).slice(0, 160));
        process.exitCode = 1;
        break;
      }
    }
  }

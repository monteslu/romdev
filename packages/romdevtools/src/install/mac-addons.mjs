// npm can skip nested lifecycle scripts. Resolve each native dependency
// from the package that imports it, including non-hoisted webgl-node copies.
import { findPackageJSON } from "node:module";
import { open } from "node:fs/promises";
import { dirname, join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile);
export function matchesMac(bytes, arch) {
  const cpu = { arm64: 0x100000c, x64: 0x1000007 }[arch];
  if (!cpu || bytes.length < 8) return false;
  if (bytes.readUInt32LE(0) === 0xfeedfacf) return bytes.readUInt32LE(4) === cpu;
  const magic = bytes.readUInt32BE(0);
  if (magic !== 0xcafebabe && magic !== 0xcafebabf) return false;
  const size = magic === 0xcafebabe ? 20 : 32;
  for (let i = 0; i < bytes.readUInt32BE(4) && 12 + i * size <= bytes.length; i++)
    if (bytes.readUInt32BE(8 + i * size) === cpu) return true;
  return false;
}
async function compatible(path) {
  const file = await open(path, "r").catch(() => null);
  if (!file) return false;
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(4096));
    return matchesMac(buffer.subarray(0, bytesRead), process.arch);
  } finally {
    await file.close();
  }
}
export async function repairMacAddons() {
  if (process.platform !== "darwin") return;
  const visited = new Set();
  for (const chain of [
    ["native-gles"],
    ["webgl-node", "native-gles"],
    ["wasmcart", "webgpu-node", "native-dawn"],
  ]) {
    let manifest = import.meta.url;
    try {
      for (const dep of chain) manifest = findPackageJSON(dep, manifest);
      const dir = dirname(manifest);
      if (visited.has(dir)) continue;
      visited.add(dir);
      const dawn = chain.at(-1) === "native-dawn";
      if (process.env[dawn ? "NATIVE_DAWN_SKIP_INSTALL" : "NATIVE_GLES_FROM_SOURCE"] === "1") continue;
      const binary = join(dir, "dist", dawn ? "darwin-" + process.arch + "/lib/dawn.node" : "gles.node");
      if (await compatible(binary)) continue;
      const installer = join(dir, "scripts", dawn ? "install.mjs" : "download-release.mjs");
      await run(process.execPath, [installer], { cwd: dir, timeout: 90000 });
      if (!(await compatible(binary))) throw Error("No compatible Mach-O binary at " + binary);
    } catch (e) {
      console.warn("[romdevtools] " + chain.join(" / ") + ": " + e.message);
    }
  }
}

// Install approved npm artifacts without invoking npm lifecycle scripts,
// resolving a second dependency tree, or changing the user's project.
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile, link } from "node:fs/promises";
import path from "node:path";
import { createGunzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { packageDir, pluginFor, requirements } from "./catalog.js";

// Bound bytes on both sides of decompression, before tar can allocate
// metadata or create files. Limits apply equally to local and npm archives.
const MiB = 1024 * 1024;
function limitBytes(max, label, hash) {
  return async function* (chunks) {
    let size = 0;
    for await (const chunk of chunks) {
      size += chunk.length;
      if (size > max) throw new Error(`${label} exceeds ${max / MiB} MiB`);
      hash?.update(chunk);
      yield chunk;
    }
  };
}

const inflight = new Map();
const marker = ".romdev-ready";
export function coreFiles(record, dir = packageDir(record)) {
  const base = path.join(dir, "wasm", record.coreName + "_libretro");
  return { jsPath: base + ".js", wasmPath: base + ".wasm" };
}
function validate(record, dir) {
  const manifest = path.join(dir, "package.json");
  if (statSync(manifest).size > MiB) throw new Error("Oversized plugin package.json");
  const pkg = JSON.parse(readFileSync(manifest, "utf8"));
  if (pkg.name !== record.pkg || pkg.version !== record.version) throw new Error("package name or version mismatch");
  const files = record.kind === "shared" ? record.files.map(file=>path.join(dir,file)) : Object.values(coreFiles(record, dir));
  if (record.api) {
    if (pkg.romdev?.api !== record.api || pkg.romdev?.platform !== record.platform) {
      throw new Error("incompatible romdev plugin API or platform");
    }
    files.push(path.join(dir, "build.mjs"));
    if (record.systemDir && !statSync(path.join(dir, record.systemDir)).isDirectory()) {
      throw new Error("systemDir must be a directory inside the plugin");
    }
    for (const t of Object.values(record.templates)) {
      files.push(path.join(dir, "examples", record.platform, t.main));
      for (const f of t.runtime ?? []) files.push(path.join(dir, "src", "platforms", record.platform, f.src));
    }
  }
  for (const file of files) {
    const s = statSync(file);
    if (!s.isFile() || !s.size) throw new Error(`Invalid plugin file: ${file}`);
  }
}
export function installed(record) {
  return cached(record) && requirements(record).every(cached);
}
function cached(record) {
  const dir = packageDir(record);
  if (!existsSync(path.join(dir, marker))) return false;
  try {
    validate(record, dir);
    return readFileSync(path.join(dir, marker), "utf8") === record.integrity;
  } catch { return false; }
}

// Inspect without fetching, extracting or creating a cache directory.
export function installationStatus(record) {
  const states = [record,...requirements(record)].map(cacheStatus);
  return ["archive-unavailable","offline","registry","local","ready"].find(state=>states.includes(state));
}
function cacheStatus(record) {
  if (cached(record)) return "ready";
  if (record.archive) {
    try { if (statSync(record.archive).isFile()) return "local"; } catch { /* absent or inaccessible */ }
    return "archive-unavailable";
  }
  return process.env.ROMDEV_PLUGIN_OFFLINE === "1" ? "offline" : "registry";
}

async function unpack(record, stage) {
  const { pkg, version, integrity, archive } = record;
  const name = pkg.split("/").at(-1);
  const tarball = path.join(stage, "download.tgz");
  let stream;
  if (archive) stream = createReadStream(archive);
  else {
    const url = `https://registry.npmjs.org/${pkg}/-/${name}-${version}.tgz`;
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error(`npm registry HTTP ${response.status}`);
    stream = response.body;
  }
  const hash = createHash("sha512");
  await pipeline(stream, limitBytes(512 * MiB, "Plugin download", hash),
    createWriteStream(tarball, { flags: "wx" }));
  if ("sha512-" + hash.digest("base64") !== integrity) throw new Error("npm archive integrity mismatch");

  const { x } = await import("tar");
  let entries = 0;
  let failure;
  // tar.x uses a Minipass stream. With Node pipeline it can miss close on
  // filtered archives. Give tar a file after checking the decompressed size.
  await pipeline(createReadStream(tarball), createGunzip(),
    limitBytes(1024 * MiB, "Expanded plugin"), async chunks => {
      for await (const chunk of chunks) void chunk;
    });
  await x({ cwd: stage, file: tarball, strict: true, keep: true, maxDepth: 64,
    filter(name, entry) {
      if (failure) return false;
      if (++entries > 32768) {
        failure = "Too many plugin archive entries";
        return false;
      }
      const parts = name.replace(/\/$/, "").split("/");
      const accepted = parts[0] === "package" && !name.includes("\\") && !name.includes(":") &&
        parts.every(p => p && p !== ".." && p !== ".") &&
        ["File", "Directory", "OldFile"].includes(entry.type);
      if (!accepted) failure = "Unsafe path or unsupported plugin archive entry";
      return accepted;
    },
  });
  if (failure) throw new Error(failure);
  const dir = path.join(stage, "package");
  validate(record, dir);
  await writeFile(path.join(dir, marker), integrity, { flag: "wx" });
  return dir;
}

async function install(record) {
  const dir = packageDir(record);
  if (cached(record)) return dir;
  if (process.env.ROMDEV_PLUGIN_OFFLINE === "1" && !record.archive) {
    throw new Error("not cached and ROMDEV_PLUGIN_OFFLINE=1");
  }
  const parent = path.dirname(dir);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const stage = await mkdtemp(path.join(parent, ".stage-"));
  // Multiple host processes can request the same release simultaneously.
  // A hard link publishes the owner's PID atomically, including on Windows.
  const lock = dir + ".lock";
  const owner = path.join(stage, "owner");
  const deadline = Date.now() + 150000;
  let held = false;
  try {
    await writeFile(owner, String(process.pid));
    while (!held) {
      if (cached(record)) return dir;
      try { await link(owner, lock); held = true; }
      catch (error) {
        if (error.code !== "EEXIST") throw error;
        if (Date.now() > deadline) throw new Error("timed out waiting for another installer");
        try { process.kill(Number(await readFile(lock, "utf8")), 0); }
        catch (e) { if (e.code === "ESRCH") await rm(lock, { force: true }); }
        await delay(100);
      }
    }
    if (cached(record)) return dir;
    const payload = await unpack(record, stage);
    if (existsSync(dir)) await rename(dir, path.join(stage, "damaged"));
    await rename(payload, dir);
    return dir;
  } finally {
    if (held) await rm(lock, { force: true });
    await rm(stage, { recursive: true, force: true });
  }
}

export async function ensureInstalled(record) {
  for (const pin of requirements(record)) await installOne(pin);
  return installOne(record);
}
function installOne(record) {
  const key = packageDir(record);
  if (!inflight.has(key)) inflight.set(key, install(record)
    .catch(error => { throw new Error(`Cannot install ${record.platform ?? "shared package"} (${record.pkg}@${record.version}): ${error.message}`, { cause: error }); })
    .finally(() => inflight.delete(key)));
  return inflight.get(key);
}

export async function pluginBuilder(platform) {
  const record = pluginFor(platform);
  const dir = await ensureInstalled(record);
  const mod = await import(pathToFileURL(path.join(dir, "build.mjs")).href);
  if (typeof mod.build !== "function") throw new Error(`${platform} plugin must export build(args)`);
  const { makeArmGccTools } = await import("../toolchains/arm-none-eabi-gcc/gcc.js");
  const mips = await import("../toolchains/mips-elf-gcc/gcc.js");
  const dependencies = Object.fromEntries(requirements(record).map(pin=>[pin.pkg,packageDir(pin)]));
  const tools = { makeArmGccTools, mips, dependencies };
  if (platform === "atari5200" || platform === "atari800") {
    const {runCa65,runLd65} = await import("../toolchains/cc65/cc65.js");
    Object.assign(tools,{runCa65,runLd65});
  }
  if (platform === "amiga" || platform === "mac") {
    const { makeM68kGccTools } = await import("../toolchains/m68k-elf-gcc/gcc.js");
    tools.makeM68kGccTools = makeM68kGccTools;
  }
  if (record.requires?.includes("romdev-toolchain-sh-gcc")) {
    const { makeShGccTools } = await import("../toolchains/sh-elf-gcc/gcc.js");
    tools.makeShGccTools = makeShGccTools;
  }
  return { ...mod, build: args => mod.build(args, tools) };
}

// Trust comes from the release or the operator's explicit configuration.
// Neither MCP arguments nor a game's working directory can add entries.
import { readFileSync } from "node:fs";
import path from "node:path";
import { homedir } from "node:os";
import { z } from "zod";

const id = z.string().regex(/^[a-z][a-z0-9]*$/).refine(s => !(s in Object.prototype));
const stem = z.string().regex(/^[a-zA-Z0-9_-]+$/).refine(s => !(s in Object.prototype));
const file = z.string().regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_./-]*$/)
  .refine(s => s.split("/").every(part => part && part !== "." && part !== ".."));
const artifact = z.strictObject({
  pkg: z.string().regex(/^(?:@[a-z0-9_-]+\/)?[a-z0-9][a-z0-9_-]*$/),
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/),
  integrity: z.string().regex(/^sha512-[A-Za-z0-9+/]{86}==$/),
  archive: z.string().refine(s => path.isAbsolute(s)).optional(),
});
const shared = artifact.extend({
  kind: z.literal("shared"), files: z.array(file).min(1).max(128),
});
const release = artifact.extend({
  platform: id, coreName: stem,
  requires: z.array(artifact.shape.pkg).max(16).optional(),
});
const plugin = release.extend({
  api: z.literal(1),
  displayName: z.string().min(1).max(100),
  extension: z.string().regex(/^\.[a-z0-9]+$/),
  language: stem, toolchain: stem, additionalLanguages: z.array(stem).optional(),
  disassembler: z.literal("ndisasm").optional(),
  cpuState: z.enum(["dos-x86", "saturn-sh2", "amiga-m68k", "mac-m68k", "atari5200-6502", "atari800-6502"]).optional(),
  hwRender: z.boolean().optional(), noderawfs: z.boolean().optional(),
  proxied: z.boolean().optional(),
  systemDir: file.optional(),
  coreOptions: z.record(stem, z.string()).optional(),
  templates: z.record(stem, z.strictObject({
    main: file, describe: z.string(), language: stem.optional(),
    runtime: z.array(z.strictObject({ src: file, dst: file })).optional(),
  })).default({}),
});

export const pluginHome = process.env.ROMDEV_PLUGIN_DIR || path.join(homedir(), ".romdev", "plugins");
if (!path.isAbsolute(pluginHome)) throw new Error("ROMDEV_PLUGIN_DIR must be absolute");

// A core-only release fills a missing binary for an existing platform.
// Full plugin releases add a new platform, builder, templates and guides.
// Dependencies are leaves. Only catalog pins can select a package, never
// package.json dependencies, npm lifecycle scripts or request parameters.
const packages = new Map();
export function sharedPackage(name) {
  const pin = packages.get(name);
  if (!pin) throw Error("Unknown shared package: " + name);
  return pin;
}
export const requirements = record => (record.requires ?? []).map(sharedPackage);
const fallbacks = new Map();
export const fallbackFor = platform => fallbacks.get(platform);
const catalog = new Map();
function register(rows, official) {
  for (const data of z.array(z.unknown()).parse(rows)) {
    if (data?.kind !== "shared") continue;
    const pin = shared.parse(data);
    if (official && pin.archive) throw Error("Local archive in official shared package");
    const prev = packages.get(pin.pkg);
    if (prev) {
      if (!prev.official || official || !pin.archive || prev.integrity !== pin.integrity || prev.version !== pin.version)
        throw Error("Conflicting shared package: " + pin.pkg);
      pin.files = prev.files;
    }
    packages.set(pin.pkg,{...pin,official});
  }
  for (const data of rows) {
    if (data?.kind === "shared") continue;
    if (official && data?.kind === "core") {
      const record = release.extend({ kind: z.literal("core"), onDemand: z.boolean().optional() }).parse(data);
      requirements(record);
      if (fallbacks.has(record.platform)) throw Error("Duplicate core: " + record.platform);
      fallbacks.set(record.platform, { ...record, official });
      continue;
    }
    const row = plugin.parse(data);
    requirements(row);
    if (row.disassembler && row.platform !== "dos") throw Error("NDISASM requires DOS");
    if (row.cpuState === "atari800-6502" && row.platform !== "atari800") throw new Error("atari800-6502 requires Atari 8-bit");
    if (row.cpuState === "atari5200-6502" && row.platform !== "atari5200") throw new Error("atari5200-6502 requires Atari 5200");
    if (row.cpuState === "mac-m68k" && row.platform !== "mac") throw new Error("mac-m68k requires Mac");
    if (row.cpuState === "amiga-m68k" && row.platform !== "amiga") throw new Error("amiga-m68k requires Amiga");
    if (row.cpuState === "saturn-sh2" && row.platform !== "saturn") throw new Error("saturn-sh2 requires Saturn");
    if (row.cpuState === "dos-x86" && row.platform !== "dos") throw new Error("dos-x86 requires DOS");
    const languages = new Set([row.language, ...(row.additionalLanguages ?? [])]);
    for (const t of Object.values(row.templates)) {
      if (t.language && !languages.has(t.language)) throw new Error(`Unknown template language: ${t.language}`);
    }
    if (row.proxied && (!row.hwRender || row.noderawfs)) {
      throw new Error("Proxied plugins require hardware rendering and MEMFS");
    }
    // Operators can opt into a local build of a published system. Never let
    // a second registry record shadow a pin, or accept two operator entries.
    const localOverride = !official && row.archive && catalog.get(row.platform)?.official;
    if ((catalog.has(row.platform) && !localOverride) || ["wasmcart", "jsgame", "guide", "guides", "romhacking"].includes(row.platform)) {
      throw new Error(`Duplicate or reserved plugin platform: ${row.platform}`);
    }
    catalog.set(row.platform, { ...row, official });
  }
}
register(JSON.parse(readFileSync(new URL("./official.json", import.meta.url), "utf8")), true);
const approved = process.env.ROMDEV_PLUGIN_CATALOG;
if (approved) {
  if (!path.isAbsolute(approved)) throw new Error("ROMDEV_PLUGIN_CATALOG must be an absolute, operator-approved file");
  register(JSON.parse(readFileSync(approved, "utf8")), false);
}
export const plugins = [...catalog.values()];
export const pluginFor = platform => catalog.get(platform);
export function packageDir(record) {
  const digest = Buffer.from(record.integrity.slice(7), "base64").toString("base64url");
  if (record.kind === "shared") {
    return path.join(pluginHome, "_shared",record.pkg,record.version,digest);
  }
  return path.join(pluginHome, record.platform, record.version, digest);
}

#!/usr/bin/env node
// binary-manifest.mjs - record/verify a hash for every shipped prebuilt binary.
//
// WHY THIS EXISTS. A release-prep pass rewrote builder-absolute paths inside
// prebuilt wasm/.a files, padding replacements to the original byte length with
// "/". On z80-elf-objdump that padding overran a path string and overwrote
// binutils' 8-bit register table, so every Z80 "h" operand disassembled as "/".
// It shipped. Nothing in romdev's JS was wrong, every wasm module still passed
// WebAssembly.validate, and the compilers still produced working ROMs - the
// damage was only visible in one tool's OUTPUT.
//
// A decode test catches that instance. This catches the CLASS: any byte of any
// shipped binary changing without someone intending it. These files are
// prebuilt artifacts, so their bytes should only ever change when a build
// script regenerates them - and then the manifest is updated deliberately.
//
//   node scripts/binary-manifest.mjs --write    refresh after a real rebuild
//   node scripts/binary-manifest.mjs            verify (exit 1 on drift)
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANIFEST = path.join(ROOT, "romdevtools", "binary-manifest.json");

export function shippedBinaries() {
  const out = execFileSync("find", [ROOT, "-name", "*.wasm", "-o", "-name", "*.a"], { encoding: "utf8", maxBuffer: 1 << 28 });
  return out.split("\n").filter(Boolean)
    .map((f) => path.relative(ROOT, f))
    // Ignore build intermediates and the private, user-supplied IDO toolchain.
    .filter((f) => !/(^|\/)(node_modules|build|\.romdev-build)\//.test(f) && !f.startsWith("romdev-toolchain-ido/"))
    // Legacy dev mirrors excluded by romdevtools/package.json. npm ships
    // the corresponding payloads in their own packages, checked above.
    .filter((f) => !/^romdevtools\/src\/(cores|analysis(?:\/decompiler)?|toolchains\/[^/]+)\/wasm\//.test(f))
    .sort();
}

export function hashOf(rel) {
  return createHash("sha256").update(readFileSync(path.join(ROOT, rel))).digest("hex");
}

// The pinned npm 0.2.3 tarball predates the XL4 assembler patch. A clean
// checkout uses that release until the next SDCC publish. Select the entire
// set by assembler digest so a mixed or corrupted build still fails.
const publishedXL3 = {
  "romdev-toolchain-sdcc/wasm/sdasgb.wasm": "642d402730ce88ae3029ad4dc8fefa6e10465a174ce63438c239416ce8acb436",
  "romdev-toolchain-sdcc/wasm/sdasz80.wasm": "cbd8b612f846f9d6253c940088e25d9fb8c1f448f8da73ba6d1ff64f8a3eed38",
  "romdev-toolchain-sdcc/wasm/sdcc.wasm": "ff3ba6e6eddeecceaefb3e1de336f7082e1325d3b056d89dabfd1fad9df3c43f",
  "romdev-toolchain-sdcc/wasm/sdld.wasm": "9c76886065a71fdaacf5adc4c071630a715bea50316cf5e5d301c53c786556cc"
};

function usingPublishedXL3() {
  const asm = "romdev-toolchain-sdcc/wasm/sdasgb.wasm";
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "romdev-toolchain-sdcc/package.json"), "utf8"));
  return pkg.version === "0.2.3" && existsSync(path.join(ROOT, asm)) && hashOf(asm) === publishedXL3[asm];
}

export function verify() {
  if (!existsSync(MANIFEST)) return { ok: false, reason: "no manifest", changed: [], missing: [], added: [] };
  const man = JSON.parse(readFileSync(MANIFEST, "utf8"));
  const now = shippedBinaries();
  const changed = [], missing = [], added = [];
  const expected = usingPublishedXL3() ? { ...man.binaries, ...publishedXL3 } : man.binaries;
  for (const [rel, want] of Object.entries(expected)) {
    if (!existsSync(path.join(ROOT, rel))) { missing.push(rel); continue; }
    if (hashOf(rel) !== want) changed.push(rel);
  }
  for (const rel of now) if (!(rel in man.binaries)) added.push(rel);
  return { ok: !changed.length && !missing.length, changed, missing, added, count: Object.keys(man.binaries).length };
}

function write() {
  const binaries = {};
  for (const rel of shippedBinaries()) binaries[rel] = hashOf(rel);
  // Refreshing another package from a clean checkout must not replace
  // the patched XL4 hashes with the published XL3 compatibility set.
  if (usingPublishedXL3()) {
    const prior = JSON.parse(readFileSync(MANIFEST, "utf8")).binaries;
    for (const [rel, hash] of Object.entries(publishedXL3)) {
      if (binaries[rel] !== hash || !prior[rel]) throw new Error("Incomplete or mixed SDCC release: " + rel);
      binaries[rel] = prior[rel];
    }
  }
  writeFileSync(MANIFEST, JSON.stringify({
    note: "sha256 of every shipped prebuilt binary. Regenerate ONLY when a build script legitimately rebuilds one: node scripts/binary-manifest.mjs --write",
    generated: new Date().toISOString().slice(0, 10),
    binaries,
  }, null, 2) + "\n");
  console.log(`wrote ${Object.keys(binaries).length} hashes to ${path.relative(ROOT, MANIFEST)}`);
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  if (process.argv.includes("--write")) write();
  else {
    const r = verify();
    if (r.ok && !r.added.length) { console.log(`ok - ${r.count} binaries match the manifest`); process.exit(0); }
    if (r.changed.length) console.error(`CHANGED (${r.changed.length}):\n  ` + r.changed.join("\n  "));
    if (r.missing.length) console.error(`MISSING (${r.missing.length}):\n  ` + r.missing.join("\n  "));
    if (r.added.length) console.error(`UNTRACKED (${r.added.length}):\n  ` + r.added.join("\n  "));
    console.error("\nIf a build script legitimately rebuilt these, refresh with --write.");
    process.exit(1);
  }
}

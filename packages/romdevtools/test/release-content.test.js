import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkReleaseContent } from "../../../scripts/release-content.mjs";

test("release checks reject local paths, credentials, saves and disguised disc images", t => {
  const dir = mkdtempSync(join(tmpdir(), "content-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const disc = Buffer.alloc(34816);
  disc.write("CD001", 32769);
  const files = { "sound.bin": "instrument", "disc.dat": disc, "save.ppst": "",
    "test.cso": "", "secret.js": "npm_" + "0".repeat(36), "debug.wasm": "/home/example/build" };
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), bytes);
  const issues = checkReleaseContent("example", dir, Object.keys(files));
  assert.equal(issues.length, 5);
  assert.ok(!issues.join("").includes("sound.bin"));
  assert.ok(!issues.join("").includes("0".repeat(36)));
});

test("replacement firmware must match a reviewed digest and ship its notices", t => {
  const dir = mkdtempSync(join(tmpdir(), "content-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "roms"));
  const name = "roms/basic-901226-01.bin";
  writeFileSync(join(dir, name), "different bytes");
  const issues = checkReleaseContent("romdev-core-vice", dir, [name]);
  assert.ok(issues.some(m => m.includes("unexpected firmware digest")));
  assert.ok(issues.some(m => m.includes("missing attribution")));
  assert.ok(issues.some(m => m.includes("missing pinned firmware")));
});

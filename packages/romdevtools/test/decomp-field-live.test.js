import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const url = process.env.ROMDEV_AUDIT_URL;
const file = process.env.ROMDEV_FIELD_FIXTURE;
const fixture = url && file ? JSON.parse(await readFile(file, "utf8")) : null;
const { project, symbol, candidate, alias, wrongAlias, artifactId, swaps, jobId } = fixture ?? {};
async function call(args) {
  const response = await fetch(`${url}/tool/decomp`, { method: "POST",
    headers: { "Content-Type": "application/json", "x-romdev-session": "field-regression-tests" },
    body: JSON.stringify({ project, symbol, ...args }) });
  const result = await response.json();
  assert.equal(response.ok, true, JSON.stringify(result));
  return result;
}

test("HTTP actual compiler resolves the registered project alias without accepting a wrong or unknown address", { skip: !fixture }, async () => {
  const text = await readFile(candidate, "utf8");
  assert.ok(alias && wrongAlias && text.includes(alias));
  const compare = candidateText => call({ op: "compare", candidateText, detail: true, noCache: true });
  const good = await compare(text);
  assert.equal(good.compileSucceeded, true);
  assert.equal(good.measurementValidity.state, "valid");
  assert.equal(good.romLinked.status, "exact");
  assert.equal(good.romLinked.mismatches, 0);
  // Raw relocation spelling remains a separate strict check, not silently
  // relaxed: textExact follows the strict count, and a function with
  // spelling differences is exact only as "resolved-relocations" (both
  // spellings link to the ROM's own words).
  assert.equal(good.strictMismatches, 2);
  assert.equal(good.textExact, false);
  assert.equal(good.verdict.checks.text.equivalence, "resolved-relocations");
  assert.equal(good.exactFunctionMatch, true);
  const wrong = await compare(text.replaceAll(alias, wrongAlias));
  assert.equal(wrong.compileSucceeded, true);
  assert.equal(wrong.romLinked.status, "mismatch");
  assert.ok(wrong.romLinked.mismatches > 0);
  const missing = await compare("extern s32 romdev_field_unknown_alias;\n" + text.replaceAll(alias, "romdev_field_unknown_alias"));
  assert.equal(missing.compileSucceeded, true);
  assert.equal(missing.romLinked.status, "unresolved-relocations");
  assert.equal(missing.romLinked.mismatches, null);
  assert.ok(missing.romLinked.uncheckableWords > 0);
  assert.equal(missing.exactFunctionMatch, false);
});

test("HTTP fixture diagnoses the expected scheduling swaps", { skip: !fixture }, async () => {
  const result = await call({ op: "diagnose", artifactId });
  assert.deepEqual(result.groups.map(g => g.instructions.indices), swaps);
  assert.ok(result.groups.every(g => g.mechanism === "scheduling-permutation"));
});

test("HTTP original stopped search reports no progress, not backend failure", { skip: !fixture }, async () => {
  const result = await call({ op: "job", jobId, action: "report" });
  assert.equal(result.status, "complete-no-progress");
  assert.equal(result.accounting.terminationReason, "no-improvement-budget");
});

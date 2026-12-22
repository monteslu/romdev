// Persist only compact observations. A campaign reports what was measured at
// the time, never a source integration verdict or current source coverage.
import { mkdir, open, readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { atomicJson, fileIdentities, hashRecord } from "./measurement.js";
import { VERIFIER_VERSION } from "./verdict.js";

const fail = (message, code = "BAD_ARGS") => { throw Object.assign(new Error(message), { code }); };

async function baseline(project) {
  const { rom, built, splat, toolchain } = project.m;
  const files = [rom.path, built?.map, splat.yaml, ...splat.symbolAddrs].filter(Boolean).map(p => project.abs(p));
  const references = await fileIdentities(files);
  if (references.some(f => f.missing)) fail("Campaign reference file missing. Restore the ROM and project maps before resuming.", "CAMPAIGN_STALE");
  return hashRecord({ project: project.id, rom, splat, toolchain, build: project.m.build, references, verifier: VERIFIER_VERSION });
}

function observation(target, result) {
  const { sizeBytes, error, compileSucceeded, exactFunctionMatch, functionLocal, missingDeclarations } = result;
  const exact = !error && compileSucceeded === true && exactFunctionMatch === true && functionLocal === "exact";
  const bytes = Number.isSafeInteger(sizeBytes) && sizeBytes > 0 ? sizeBytes : null;
  if (exact) return { bytes, exact };
  const op = error ? "resolve" : compileSucceeded ? "diagnose" : "context";
  const reason = error || (missingDeclarations?.length ? "Check declarations for " + missingDeclarations.slice(0, 5).join(", ")
    : result.hint || functionLocal || "Check the owning translation unit and compiler diagnostics.");
  return { bytes, exact, next: { op, ...target, reason: String(reason).slice(0, 300) } };
}

function progress(project, name, { queue, rows, binding }, maxFunctions, timeBudgetS) {
  const remaining = queue.length - rows.length;
  const attemptedBytes = rows.reduce((n, row) => n + (row.bytes ?? 0), 0);
  const matchedBytes = rows.reduce((n, row) => n + (row.exact ? row.bytes ?? 0 : 0), 0);
  const nextSteps = rows.filter(r => r.next).sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0))
    .slice(0, 12).map(({ next: { reason, ...args } }) => ({ reason, call: { project: project.id, ...args } }));
  return { name, binding, completed: rows.length, total: queue.length, remaining, done: !remaining,
    exactMatches: rows.filter(r => r.exact).length, attemptedBytes, matchedBytes,
    matchedBytePercent: attemptedBytes ? Math.round(matchedBytes / attemptedBytes * 10000) / 100 : null,
    unknownSize: rows.filter(r => r.bytes === null).length, scope: "historical function-local results, weighted by known target size",
    resume: remaining ? { op: "batch", project: project.id, campaign: name, maxFunctions, timeBudgetS } : null, nextSteps };
}

export async function runCampaign(project, symbols, { campaign, maxFunctions, timeBudgetS, started = Date.now() }, normalize, measure) {
  if (typeof campaign !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(campaign)) fail("Invalid campaign name.");
  if (!Number.isInteger(maxFunctions) || maxFunctions < 1 || maxFunctions > 512 ||
      !Number.isInteger(timeBudgetS) || timeBudgetS < 10 || timeBudgetS > 86400) fail("Campaign budgets require maxFunctions 1–512 and timeBudgetS 10–86400.");
  const dir = path.join(project.ws, "batch-campaigns");
  const file = path.join(dir, campaign + ".json");
  await mkdir(dir, { recursive: true });
  // Same exclusive writer convention as experiments. Never race a second
  // process or steal a lock from an expensive compile.
  const lock = await open(file + ".lock", "wx").catch(e => {
    if (e.code !== "EEXIST") throw e;
    fail(`Campaign locked. Check ${file}.lock and remove only after confirming its writer has exited.`, "CAMPAIGN_LOCKED");
  });
  try {
    await lock.writeFile(JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
    let state;
    try { state = JSON.parse(await readFile(file, "utf8")); }
    catch (e) { if (e.code !== "ENOENT") throw e; }
    const entries = symbols === undefined ? state?.queue : symbols;
    if (!Array.isArray(entries) || !entries.length || entries.length > 512) fail("Start a campaign with 1–512 symbols, then resume by name.");
    const queue = entries.map(entry => {
      const target = normalize(entry);
      if (typeof target.symbol !== "string" || !target.symbol.trim() || target.symbol.length > 512 ||
          (target.segment !== undefined && (typeof target.segment !== "string" || target.segment.length > 512)) ||
          (entry.va != null && ((typeof entry.va === "string" && !/^(?:0x)?[0-9a-f]+$/i.test(entry.va)) ||
            !Number.isInteger(target.va) || target.va < 0 || target.va > 0xffffffff))) fail("Invalid campaign target.");
      return Object.fromEntries(Object.entries(target).filter(([, value]) => value !== undefined));
    });
    if (new Set(queue.map(hashRecord)).size !== queue.length) fail("Duplicate campaign target. Disambiguate overlays with segment.");
    const fingerprint = await baseline(project);
    const binding = hashRecord({ schema: 1, campaign, fingerprint, queue });
    async function save() {
      await atomicJson(file, { ...state, checksum: hashRecord({ binding, rows: state.rows }) });
    }
    if (state === undefined) {
      state = { binding, queue, rows: [] };
      await save();
    } else if (state?.binding !== binding || hashRecord(state.queue) !== hashRecord(queue) ||
        !Array.isArray(state.rows) || state.rows.length > queue.length || state.checksum !== hashRecord({ binding, rows: state.rows })) {
      fail("Campaign references, target order or checkpoint changed. Restore the original inputs or choose another campaign name.", "CAMPAIGN_STALE");
    }
    const end = Math.min(queue.length, state.rows.length + maxFunctions);
    while (state.rows.length < end && Date.now() - started < timeBudgetS * 1000) {
      const target = queue[state.rows.length];
      const row = await measure(target);
      if (await baseline(project) !== fingerprint) fail("Campaign references changed mid-run. Last attempt discarded.", "CAMPAIGN_STALE");
      state.rows.push(observation(target, row));
      await save();
    }
    return progress(project, campaign, state, maxFunctions, timeBudgetS);
  } finally {
    await lock.close();
    await unlink(file + ".lock");
  }
}

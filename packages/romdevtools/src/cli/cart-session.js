import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import { divergence, branch, parallel, minimize } from "./replay.js";

export function save(path, value) {
  writeFileSync(path, JSON.stringify(value) + "\n");
}

export function httpSession(key) {
  const endpoint = process.env.ROMDEV_URL ?? "http://127.0.0.1:7331";
  return async (tool, args) => {
    const res = await fetch(endpoint + "/tool/" + tool, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-romdev-session": key },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(180000),
    });
    const data = await res.json();
    if (!res.ok || data.error) throw Error(data.error?.message ?? data.error ?? JSON.stringify(data));
    return data;
  };
}

// Every attempt has its own session, output directory and SRAM lifetime.
// Rebase scheduled shots as well, so clients never race on shared filenames.
function sequence(plan, dir) {
  let id = 0;
  const shot = (value) =>
    value && { ...(typeof value === "string" ? {} : value), path: join(dir, "shot-" + ++id + ".png") };
  const looks = plan.looks?.map((l) => ({
    ...l,
    shot: shot(l.shot),
    commands: l.commands?.map((c) => (c.shot ? { shot: shot(c.shot) } : c)),
  }));
  return {
    op: "sequence",
    steps: plan.steps,
    looks,
    trace: { events: true, syncGpu: !!plan.profile, ...plan.trace },
    review: plan.review && { ...plan.review, inline: false, path: join(dir, "review.png") },
  };
}

export async function record(
  plan,
  dir,
  { connect = httpSession, keep = false, reference, through, finalShot = false, reuse } = {},
) {
  if (!plan.cart || !plan.steps?.length || !plan.trace?.fields?.length)
    throw Error("Replay needs cart, steps and trace.fields");
  dir = resolve(dir);
  const session = reuse ?? "replay-" + randomUUID();
  const call = connect(session);
  const report = { plan: { ...plan, cart: resolve(plan.cart) }, passed: false };
  try {
    mkdirSync(dir, { recursive: true });
    save(join(dir, "plan.json"), report.plan);
    const load = await call("loadMedia", {
      platform: "wasmcart",
      path: report.plan.cart,
      isolatedSave: true,
      deferFirstFrame: plan.deferFirstFrame,
      firstCommand: plan.profile ? "profile on" : undefined,
      deterministicSeed: plan.seed ?? 1,
      deterministicStepMs: plan.stepMs,
      wgpu: plan.backend === "gl" ? false : undefined,
    });
    if (plan.deferFirstFrame && !load.deferFirstFrame)
      throw Error("Keyboard replay requires a server with deferFirstFrame support to drive tick 1.");
    if (!load.isolatedSave) throw Error("Replay needs a server with isolatedSave support.");
    if (plan.profile && load.firstCommandReply?.error) throw Error(load.firstCommandReply.error);
    report.backend = load.gpu ?? "2d";
    report.seeded = !!load.capabilities?.hasDeterministic;
    if (!report.seeded && !plan.allowUnseeded)
      throw Error("Cart lacks deterministic ABI. For exploratory tests set allowUnseeded:true.");
    if (plan.backend && plan.backend !== report.backend)
      throw Error("Expected " + plan.backend + ", got " + report.backend);
    const t = performance.now();
    const result = await call("input", sequence(plan, dir));
    const elapsed = performance.now() - t;
    if (!result.trace) throw Error("Server lacks sequence trace support.");
    report.trace = result.trace;
    report.trace.timing.transportAndQueueMs = Math.max(0, elapsed - result.trace.serverMs);
    report.looks = result.lookResults;
    report.review = result.review;
    if (result.keyboard === false) throw Error(result.note || "Cart does not accept keyboard input");
    if (reference) report.difference = divergence(reference.trace.history, result.trace.history, through);
    report.passed = result.trace.passed && !result.short && !report.difference && result.review?.passed !== false;
    if (finalShot) await call("frame", { op: "screenshot", path: join(dir, "final.png") });
    if (plan.profile && !keep && report.passed && result.framesRun) {
      // This query uses the next cart frame. Never advance a retained reload.
      const { reply } = await call("wasm", { op: "command", text: "profile top " + result.framesRun + " 64" });
      if (!reply?.top) throw Error(reply?.error ?? "Missing Cartwheel profile");
      const avg = (name) => reply.top.find((row) => row.name === name)?.incl_ms ?? null;
      report.trace.timing.cartwheel = {
        frames: reply.frames,
        simulationAvgMs: avg("update"),
        renderAvgMs: avg("render"),
      };
    }
    if (keep && report.passed) report.session = session;
  } catch (error) {
    report.passed = false;
    report.error = error.message;
  } finally {
    if (!report.passed) {
      try {
        await call("frame", { op: "screenshot", path: join(dir, "failure.png") });
      } catch (e) {
        report.captureError = e.message;
      }
      try {
        report.events = await call("wasm", { op: "events" });
      } catch {
        /* host unavailable */
      }
      try {
        if (reference) save(join(dir, "reference.json"), reference);
        writeFileSync(
          join(dir, "repro.txt"),
          "romdevtools replay run plan.json retry\n" +
            (reference ? "romdevtools replay diff reference.json retry/report.json\n" : ""),
        );
      } catch (e) {
        report.bundleError = e.message;
      }
    }
    if (!report.session) {
      try {
        await call("host", { op: "shutdown" });
      } catch (error) {
        report.cleanupError = error.message;
        report.passed = false;
      }
    }
  }
  try {
    save(join(dir, "report.json"), report);
  } catch (error) {
    if (report.session) await call("host", { op: "shutdown" });
    throw error;
  }
  return report;
}

export function summary(r) {
  return {
    passed: r.passed,
    backend: r.backend,
    seeded: r.seeded,
    session: r.session,
    error: r.error,
    cleanupError: r.cleanupError,
    frames: r.trace?.history.at(-1)?.frame,
    failure: r.trace?.failure,
    difference: r.difference,
    timing: r.trace?.timing,
    visualFailures: r.review?.failures,
  };
}

// Clients first run their own predicted inputs. On a correction they rebuild
// the verified common prefix and replay authoritative inputs to the present.
export async function rollback(plan, dir, connect) {
  if (!plan.clients?.length || plan.clients.length > 16)
    throw Error("Provide 1..16 clients with frame and predicted steps");
  const truth = await record(plan, join(dir, "authority"), { connect });
  if (!truth.passed) throw Error("Authority failed. See authority/report.json");
  const clients = await parallel(plan.clients, plan.jobs, async (client, i) => {
    const prefix = join(dir, "client-" + i);
    const prediction = branch(plan, client.frame, client.steps);
    prediction.trace.assertions = [];
    const p = await record(prediction, join(prefix, "prediction"), {
      connect,
      reference: truth,
      through: client.frame,
      keep: true,
    });
    if (!p.passed) return { passed: false, prediction: summary(p) };
    if (p.trace.history.length !== truth.trace.history.length) {
      await (connect ?? httpSession)(p.session)("host", { op: "shutdown" });
      throw Error("Prediction must reach the same final frame");
    }
    const mismatch = divergence(truth.trace.history, p.trace.history);
    // Same isolated client. Reloading clears its speculative memory and
    // pending input before replaying the verified prefix and corrections.
    const corrected = await record(plan, join(prefix, "corrected"), {
      connect,
      reference: truth,
      reuse: p.session,
    });
    return { passed: corrected.passed, firstPredictionDifference: mismatch, corrected: summary(corrected) };
  });
  return { passed: clients.every((c) => c.passed), clients };
}

export async function shrink(plan, dir, connect) {
  const first = await record(plan, join(dir, "original"), { connect });
  const fail = first.trace?.failure;
  if (!fail || !fail.field) throw Error("Minimization needs a reproducible failing field assertion");
  let i = 0;
  const matches = (r) => {
    const f = r.trace?.failure;
    return f && ["field", "index", "test", "target", "frame"].every((k) => f[k] === fail[k]);
  };
  const { plan: reduced, trials } = await minimize(
    plan,
    async (p) => {
      const r = await record(p, join(dir, "trial-" + ++i), { connect });
      if (r.error || r.cleanupError) throw Error(r.error ?? r.cleanupError);
      return matches(r);
    },
    plan.trials,
  );
  const last = await record(reduced, join(dir, "minimal"), { connect });
  return { passed: !!matches(last), trials, original: summary(first), minimal: summary(last) };
}

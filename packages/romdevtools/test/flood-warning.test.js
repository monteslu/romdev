// A session looping per-item calls is told so, in the response it reads, with
// the bulk form of the tool it is flooding (feedback 2026-09-22: 38,763 disasm
// calls at 49-72 req/s against a shared server, and nothing said a word).
import { test } from "node:test";
import assert from "node:assert/strict";
import { RequestStats, floodWarning, FLOOD_RPS, FLOOD_WINDOW_S, VOLUME_CALLS, VOLUME_WINDOW_S } from "../src/observer/request-stats.js";

test("floodWarning: silent at normal rates, names the bulk form once a session floods", () => {
  let now = 1_000_000;
  const stats = new RequestStats({ now: () => now });
  const call = () => stats.record({ type: "call", sessionKey: "s1", tool: "disasm", ok: true });
  // 5 req/s for 10 s: an agent working normally
  for (let t = 0; t < FLOOD_WINDOW_S * 5; t++) { call(); now += 200; }
  assert.equal(floodWarning("s1", "disasm", stats), null);
  // 50 req/s: the loop
  for (let t = 0; t < FLOOD_WINDOW_S * 50; t++) { call(); now += 20; }
  const w = floodWarning("s1", "disasm", stats);
  assert.ok(w && /emit:'blockMap'/.test(w) && /req\/s/.test(w), w);
  assert.ok(stats.recentRate("s1").rps > FLOOD_RPS);
  // another session is not blamed for it
  assert.equal(floodWarning("s2", "disasm", stats), null);
  // the rate warning stops once the loop does; the 550 calls still count toward the 10-minute volume
  now += (FLOOD_WINDOW_S + 1) * 1000;
  const after = floodWarning("s1", "disasm", stats);
  assert.ok(after && !/req\/s/.test(after) && /calls in the last 10 min/.test(after), after);
  now += VOLUME_WINDOW_S * 1000;
  assert.equal(floodWarning("s1", "disasm", stats), null);
});

test("floodWarning: a slow loop that makes hundreds of calls is told to use ranges and the policy op", () => {
  let now = 5_000_000;
  const stats = new RequestStats({ now: () => now });
  const call = (tool) => stats.record({ type: "call", sessionKey: "gate", tool, ok: true });
  // a look loop at 2 req/s (a frame step, then a field read): never trips the rate check
  for (let i = 0; i < VOLUME_CALLS - 2; i++) { call(i % 2 ? "wasm" : "frame"); now += 500; }
  assert.equal(floodWarning("gate", "frame", stats), null, "under the volume threshold: silent");
  call("frame"); now += 500; call("wasm");
  const w = floodWarning("gate", "wasm", stats);
  assert.ok(w && /calls in the last 10 min/.test(w) && /input\(\{op:'policy'/.test(w) && /frame\(\{op:'step', frames:N/.test(w), w);
  assert.ok(stats.recentRate("gate").rps <= FLOOD_RPS, "the rate check alone would have said nothing");
  // the control: the same number of calls spread past the window never warns
  const slow = new RequestStats({ now: () => now });
  for (let i = 0; i < VOLUME_CALLS + 50; i++) { slow.record({ type: "call", sessionKey: "agent", tool: "frame", ok: true }); now += Math.ceil((VOLUME_WINDOW_S * 1000 * 1.2) / VOLUME_CALLS); }
  assert.equal(floodWarning("agent", "frame", slow), null);
  // and the warning ends once the loop has been quiet for the window
  now += (VOLUME_WINDOW_S + 10) * 1000;
  assert.equal(floodWarning("gate", "wasm", stats), null);
});

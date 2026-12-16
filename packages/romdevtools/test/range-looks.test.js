// Looks inside one range (looks.js): debug commands, shots and field reads at
// chosen frames of frame({op:'step'}), input({op:'sequence'}) and
// input({op:'policy'}), every reply in the one response; wasm({op:'command',
// texts}); and the cart's wasm memory report (wasm({op:'info'}).memory, the
// `wasm.memory` field, a trap that names the memory it had).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { WasmcartHost } from "../src/host/WasmcartHost.js";
import { registerInputTools } from "../src/mcp/tools/input.js";
import { registerFrameTools } from "../src/mcp/tools/frame.js";
import { registerWasmInspectTools } from "../src/mcp/tools/wasm-inspect.js";
import { _setHostForTest, clearHost } from "../src/mcp/state.js";
import { parseLooks } from "../src/mcp/tools/looks.js";
import { parseWasmMemoryLimits, memoryReport } from "../src/host/wasm-memory.js";

const TESTCART = path.join(path.dirname(fileURLToPath(import.meta.resolve("wasmcart"))), "testcart", "testcart.wasc");
const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function tools(sessionKey) {
  const got = {};
  const server = { tool(name, _d, s, h) { got[name] = { handler: h, schema: z.object(s) }; } };
  registerInputTools(server, z, sessionKey);
  registerFrameTools(server, z, sessionKey);
  registerWasmInspectTools(server, z, sessionKey);
  return async (name, args) => {
    const t = got[name];
    const parsed = t.schema.safeParse(args);
    if (!parsed.success) throw new Error(`${name} schema: ${parsed.error.message}`);
    const r = await t.handler(parsed.data);
    if (r.isError) throw new Error(r.content?.[0]?.text || "tool error");
    return JSON.parse(r.content.find((c) => c.type === "text").text);
  };
}

/**
 * A cart with a debug channel. It answers a pending request at the start of
 * its frame, describing the state the last frame left: `frame` -> {frame},
 * `notes` -> a list as long as frame % 5 + 1, `hide N` sets a flag the next
 * screenshot shows, `boom` -> an error. g.frame is a debug field; the pad's
 * right button moves g.x.
 */
function fakeCart() {
  const mem = new Uint8Array(8192);
  const fields = { "dbg.cmd": { name: "dbg.cmd", valuePtr: 0, len: 256 }, "dbg.reply": { name: "dbg.reply", valuePtr: 256, len: 4096 } };
  const vals = { "dbg.cmd_seq": 0, "dbg.reply_seq": 0, "dbg.reply_len": 0, "g.frame": 0, "g.x": 0 };
  let pad = {}, hidden = 0;
  const h = {
    kind: "wasmcart",
    status: { platform: "wasmcart", loaded: true, frameCount: 0, fbWidth: 1, fbHeight: 1 },
    getCapabilities: () => ({ kind: "wasmcart", hasWasmIntrospection: true }),
    readDebugState: () => [...Object.values(fields), ...Object.keys(vals).map((name) => ({ name }))],
    readDebugValue: (n) => (n in vals ? { value: vals[n] } : null),
    writeDebugValue: (n, v) => { vals[n] = v; },
    readMemory: (o, l) => mem.slice(o, o + l),
    writeMemory: (o, b) => { mem.set(b, o); return b.length; },
    setInput(a) { if (a.ports) pad = a.ports[0] ?? {}; },
    shots: [],
    screenshot() { h.shots.push({ frame: vals["g.frame"], hidden }); return { pngBase64: PNG_1X1, width: 1, height: 1 }; },
    wasmMemoryInfo: () => memoryReport(1 << 20, { initial: 16, maximum: 32, shared: false, imported: false }, 1 << 20),
    stepFrames(n) {
      for (let i = 0; i < n; i++) {
        if (vals["dbg.cmd_seq"] !== vals["dbg.reply_seq"]) {
          const text = Buffer.from(mem.slice(0, 256)).toString("utf8").split("\0")[0];
          const f = vals["g.frame"];
          let reply;
          if (text === "frame") reply = { frame: f };
          else if (text === "notes") reply = { notes: Array.from({ length: f % 5 + 1 }, (_, k) => ({ lane: k, frame: f })) };
          else if (text.startsWith("hide ")) { hidden = Number(text.slice(5)); reply = { ok: true, hidden }; }
          else reply = { error: `unknown command '${text}'` };
          const b = Buffer.from(JSON.stringify(reply));
          mem.set(b, 256);
          vals["dbg.reply_len"] = b.length;
          vals["dbg.reply_seq"] = vals["dbg.cmd_seq"];
        }
        vals["g.frame"]++; h.status.frameCount++;
        if (pad.right) vals["g.x"]++;
      }
      return n;
    },
  };
  return h;
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "romdev-looks-"));

test("frame step: a look schedule in ONE call, each reply describing the frame its shot shows, the schedule absolute", async () => {
  const sk = "looks-step";
  const h = fakeCart();
  _setHostForTest(sk, h);
  const dir = tmp();
  try {
    const call = tools(sk);
    // eight looks 15 frames apart, each a shot and `notes` (beatsync-styles' readability look), one frame each
    const looks = Array.from({ length: 8 }, (_, m) => ({ frame: 10 + 15 * m, shot: path.join(dir, `s${m}.png`), commands: ["notes"] }));
    const r = await call("frame", { op: "step", frames: 130, looks, fields: ["g.frame"] });
    assert.equal(r.framesRun, 130, "the commands' frames are frames of the range: the call ends at frame 130");
    assert.equal(r.fields["g.frame"], 130);
    assert.equal(r.lookResults.length, 8);
    for (const [m, l] of r.lookResults.entries()) {
      const want = 10 + 15 * m;
      assert.equal(l.frame, want);
      assert.equal(l.frameCount, want, "the look ran at its frame (absolute, not shifted by the earlier looks' command frames)");
      assert.equal(l.replies[0].text, "notes");
      assert.equal(l.replies[0].reply.notes[0].frame, want, "the reply describes the frame the shot shows");
      assert.equal(l.replies[0].reply.notes.length, want % 5 + 1);
      assert.ok(fs.existsSync(l.shots[0].path));
      assert.equal(h.shots[m].frame, want);
    }
    // the control that must fail: the same check against a schedule one frame later sees other frames
    const h2 = fakeCart();
    _setHostForTest(sk, h2);
    const shifted = await call("frame", { op: "step", frames: 130, looks: looks.map((l) => ({ ...l, frame: l.frame + 1 })) });
    assert.notDeepEqual(shifted.lookResults.map((l) => l.replies[0].reply.notes[0].frame), r.lookResults.map((l) => l.replies[0].reply.notes[0].frame));
  } finally { clearHost(sk); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a look's items run in order: a command, a shot, another command (labels off, shot, labels on), and fields where they sit", async () => {
  const sk = "looks-order";
  const h = fakeCart();
  _setHostForTest(sk, h);
  const dir = tmp();
  try {
    const call = tools(sk);
    const r = await call("frame", { op: "step", frames: 20, looks: [{ frame: 5, shot: path.join(dir, "a.png"), fields: ["g.frame"], commands: ["hide 1", { shot: { path: path.join(dir, "b.png"), crop: { x: 0, y: 0, w: 1, h: 1 } } }, { fields: ["g.frame"] }, "hide 0", "frame"] }] });
    const l = r.lookResults[0];
    assert.deepEqual(h.shots.map((s) => s.hidden), [0, 1], "the second shot comes after `hide 1` was answered");
    assert.deepEqual(l.replies.map((x) => x.text), ["hide 1", "hide 0", "frame"]);
    assert.equal(l.fields["g.frame"], 5);
    assert.deepEqual(l.reads, [{ afterReplies: 1, fields: { "g.frame": 6 } }]);
    assert.equal(l.framesRun, 3);
    assert.equal(r.framesRun, 20);
  } finally { clearHost(sk); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("fail fast: an error reply names the look and text; a look the earlier commands passed; bad shapes", async () => {
  const sk = "looks-errors";
  _setHostForTest(sk, fakeCart());
  try {
    const call = tools(sk);
    await assert.rejects(call("frame", { op: "step", frames: 30, looks: [{ frame: 3, commands: ["frame"] }, { frame: 9, commands: ["boom"] }] }), /looks\[1\] \(frame 9\): 'boom' answered an error: \{"error":"unknown command 'boom'"\}/);
    await assert.rejects(call("frame", { op: "step", frames: 30, looks: [{ frame: 3, commands: ["frame", "frame"] }, { frame: 4, commands: ["frame"] }] }), /looks\[1\] is at frame 4, but the call is already at frame 5/);
    assert.throws(() => parseLooks([{ frame: 40, commands: ["x"] }], "t", { maxFrame: 30 }), /past the range's 30 frames/);
    assert.throws(() => parseLooks([{ frame: 9, commands: ["x"] }, { frame: 3, commands: ["x"] }], "t"), /frame order/);
    assert.throws(() => parseLooks([{ frame: 1 }], "t"), /does nothing/);
    assert.throws(() => parseLooks([{ frame: 1, shot: "rel.png" }], "t"), /absolute PNG path/);
  } finally { clearHost(sk); }
});

test("stopWhen ends the range before later looks: they are reported as not reached", async () => {
  const sk = "looks-stop";
  _setHostForTest(sk, fakeCart());
  try {
    const call = tools(sk);
    const r = await call("frame", { op: "step", frames: 100, stopWhen: { field: "g.frame", atLeast: 25 }, looks: [{ frame: 10, commands: ["frame"] }, { frame: 50, commands: ["frame"] }] });
    assert.equal(r.framesRun, 25);
    assert.equal(r.lookResults.length, 1);
    assert.equal(r.looksNotReached, 1);
  } finally { clearHost(sk); }
});

test("input sequence: looks over the steps, each step's ports held through a look's command frames, step ends absolute", async () => {
  const sk = "looks-seq";
  const h = fakeCart();
  _setHostForTest(sk, h);
  try {
    const call = tools(sk);
    const r = await call("input", { op: "sequence", steps: [{ input: { ports: [{ right: true }] }, frames: 10 }, { input: { ports: [{}] }, frames: 10 }], looks: [{ frame: 4, commands: ["frame", "frame"], fields: ["g.x"] }, { frame: 20, commands: ["frame"] }], fields: ["g.x", "g.frame"] });
    assert.equal(r.lookResults[0].fields["g.x"], 4);
    assert.deepEqual(r.lookResults[0].replies.map((x) => x.reply.frame), [4, 5]);
    assert.equal(r.fields["g.x"], 10, "the first step still held right for exactly its 10 frames (two of them the look's)");
    assert.equal(r.lookResults[1].replies[0].reply.frame, 20, "a look at the last frame runs after the last step");
    assert.equal(r.framesRun, 21);
  } finally { clearHost(sk); }
});

test("policy: looks at fixed frames, and a script's commands answered into the next look's t.replies", async () => {
  const sk = "looks-policy";
  _setHostForTest(sk, fakeCart());
  try {
    const call = tools(sk);
    const script = "(f, h, t) => ({ ports: [{ right: true }], commands: t.look < 2 ? ['frame'] : [], log: t.replies ? t.replies.map((x) => x.reply.frame) : null })";
    const r = await call("input", { op: "policy", script, fields: ["g.frame"], every: 6, maxFrames: 24, looks: [{ frame: 12, commands: ["notes"] }] });
    assert.deepEqual(r.logs.map((l) => l.log), [null, [0], [6], null]);
    assert.equal(r.lookResults[0].frame, 12);
    assert.equal(r.lookResults[0].replies[0].reply.notes[0].frame, 12);
    assert.equal(r.framesRun, 24, "the script's and the looks' command frames are frames of the run");
    assert.equal(r.commandFrames, 2);
  } finally { clearHost(sk); }
});

test("wasm command texts: several in one call, in order; the first error stops it naming its text", async () => {
  const sk = "looks-texts";
  _setHostForTest(sk, fakeCart());
  try {
    const call = tools(sk);
    const r = await call("wasm", { op: "command", texts: ["frame", "hide 1", "frame"] });
    assert.deepEqual(r.replies.map((x) => x.text), ["frame", "hide 1", "frame"]);
    assert.deepEqual([r.replies[0].reply.frame, r.replies[2].reply.frame], [0, 2]);
    assert.equal(r.framesRun, 3);
    await assert.rejects(call("wasm", { op: "command", texts: ["frame", "boom", "frame"] }), /texts\[1\] 'boom' answered an error/);
    await assert.rejects(call("wasm", { op: "command", text: "frame", texts: ["frame"] }), /not both/);
  } finally { clearHost(sk); }
});

/** a module whose memory is imported with a maximum, or defined with one */
function moduleBytes({ imported, initial, max }) {
  const leb = (n) => { const o = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; o.push(b); } while (n); return o; };
  const lim = [max == null ? 0 : 1, ...leb(initial), ...(max == null ? [] : leb(max))];
  const str = (s) => [s.length, ...Buffer.from(s)];
  const sec = (id, body) => [id, ...leb(body.length), ...body];
  const body = imported ? sec(2, [1, ...str("env"), ...str("memory"), 2, ...lim]) : sec(5, [1, ...lim]);
  return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...body]);
}

test("memory limits read from the module: imported and defined, with and without a maximum; the report and the near-ceiling flag", () => {
  for (const m of [{ imported: true, initial: 17, max: 16384 }, { imported: false, initial: 2, max: 10 }, { imported: false, initial: 3 }]) {
    const b = moduleBytes(m);
    assert.ok(WebAssembly.validate(b), "a real module");
    const l = parseWasmMemoryLimits(b);
    assert.equal(l.initial, m.initial);
    assert.equal(l.maximum, m.max ?? null);
    assert.equal(l.imported, m.imported);
  }
  const lim = parseWasmMemoryLimits(moduleBytes({ imported: true, initial: 17, max: 16384 }));
  // Ember Throne's case: 1015 MB of a 1024 MB ceiling is near it; the control at 500 MB must not be
  const near = memoryReport(1015 * 1048576, lim);
  assert.equal(near.maxPages, 16384);
  assert.equal(near.maxBytes, 1024 * 1048576);
  assert.equal(near.peakBytes, near.bytes);
  assert.equal(near.nearCeiling, true);
  assert.match(near.note, /NEAR THE CEILING/);
  const far = memoryReport(500 * 1048576, lim);
  assert.equal(far.nearCeiling, false);
  assert.doesNotMatch(far.note, /CEILING/);
  // no maximum declared: wasm32's ceiling, said so
  const none = memoryReport(1 << 20, parseWasmMemoryLimits(moduleBytes({ imported: false, initial: 16 })));
  assert.equal(none.maxDeclared, false);
  assert.equal(none.maxPages, 65536);
  assert.equal(parseWasmMemoryLimits(new Uint8Array([1, 2, 3])), null);
});

test("a trap in a step names the memory the cart had, and says when it was at the ceiling", () => {
  const lim = { initial: 17, maximum: 16384, shared: false, imported: true };
  const self = { status: { frameCount: 812 }, wasmMemoryInfo: () => memoryReport(1015 * 1048576, lim) };
  const e = WasmcartHost.prototype._annotateTrap.call(self, new WebAssembly.RuntimeError("unreachable"));
  assert.match(e.message, /^unreachable \(wasm trap in the cart's frame at frame 812; its memory then: 1015\.0 MB, 16240 pages of 16384 max \(1024\.0 MB\), 9\.0 MB left; AT THE CEILING/);
  // the control: far from the ceiling the same trap says nothing about the ceiling; other errors are untouched
  const self2 = { status: { frameCount: 1 }, wasmMemoryInfo: () => memoryReport(100 * 1048576, lim) };
  assert.doesNotMatch(WasmcartHost.prototype._annotateTrap.call(self2, new WebAssembly.RuntimeError("unreachable")).message, /CEILING/);
  assert.equal(WasmcartHost.prototype._annotateTrap.call(self, new Error("other")).message, "other");
});

test("on wasmcart's test cart: wasm info memory, the wasm.memory field on a step, catalog-free", async () => {
  const sk = "looks-mem-cart";
  const host = new WasmcartHost();
  await host.loadMedia({ platform: "wasmcart", path: TESTCART });
  _setHostForTest(sk, host);
  try {
    const call = tools(sk);
    const info = await call("wasm", { op: "info" });
    assert.equal(info.memory.bytes, host.wasmMemorySize());
    assert.equal(info.memory.pages * 65536, info.memory.bytes);
    assert.equal(info.memory.initialPages, 17, "read from the module's memory section");
    assert.equal(info.memory.maxDeclared, false);
    const r = await call("frame", { op: "step", frames: 3, fields: ["wasm.memory", "wasm.memory.bytes"] });
    assert.equal(r.fields["wasm.memory.bytes"], host.wasmMemorySize());
    assert.equal(r.fields["wasm.memory"].bytes, host.wasmMemorySize());
  } finally { clearHost(sk); host.destroy(); }
});

test("a bytes field reads the same in the debugState listing, a read by name and `fields`: its text, '' when empty", async () => {
  const sk = "looks-bytes";
  const h = fakeCart();
  const empty = new Uint8Array(32), named = new Uint8Array(32);
  named.set(Buffer.from("shadow_skin"));
  const st = h.readDebugState, rv = h.readDebugValue;
  h.readDebugState = () => [...st(), { name: "three.missing", type: 8, len: 32 }, { name: "three.named", type: 8, len: 32 }];
  h.readDebugValue = (n) => (n === "three.missing" ? { name: n, type: 8, bytes: empty } : n === "three.named" ? { name: n, type: 8, bytes: named } : rv(n));
  _setHostForTest(sk, h);
  try {
    const call = tools(sk);
    const list = await call("wasm", { op: "debugState" });
    const by = Object.fromEntries(list.fields.map((f) => [f.name, f]));
    const step = await call("frame", { op: "step", frames: 1, fields: ["three.missing", "three.named"] });
    const read = await call("wasm", { op: "read", name: "three.missing" });
    assert.equal(by["three.missing"].value, "");
    assert.equal(step.fields["three.missing"], "");
    assert.equal(read.value, "");
    assert.equal(by["three.named"].value, "shadow_skin");
    assert.equal(step.fields["three.named"], "shadow_skin");
    // the client's check `(value || 0) === 0` passes empty and fails a named list, on both reads
    assert.equal((by["three.missing"].value || 0) === 0 && (step.fields["three.missing"] || 0) === 0, true);
    assert.equal((by["three.named"].value || 0) === 0, false);
  } finally { clearHost(sk); }
});

test("policy commands: posted at every look before the script runs, the replies its fields 'cmd:<text>' at the SAME look, the frames taken from the hold", async () => {
  const sk = "looks-policy-cmds";
  _setHostForTest(sk, fakeCart());
  try {
    const call = tools(sk);
    const script = "(f, h, t) => ({ ports: [{}], log: [t.frame, f['cmd:frame'].frame, f['g.frame']] })";
    const r = await call("input", { op: "policy", script, fields: ["g.frame"], commands: ["frame"], every: 6, maxFrames: 24 });
    assert.deepEqual(r.logs.map((l) => l.log), [[1, 0, 1], [7, 6, 7], [13, 12, 13], [19, 18, 19]], "each look's reply describes the frame the look began on; looks stay 6 apart");
    assert.equal(r.commandFrames, 4);
    assert.equal(r.framesRun, 24);
    // the control: without the commands the script has no reply to read and the run fails naming the look
    await assert.rejects(call("input", { op: "policy", script, fields: ["g.frame"], every: 6, maxFrames: 24 }), /threw at look 0.*the run stopped at look 0, frame 0 of 24/);
    await assert.rejects(call("input", { op: "policy", script, commands: ["boom"], maxFrames: 6 }), /look 0 \(frame 0\) commands: texts\[0\] 'boom' answered an error/);
  } finally { clearHost(sk); }
});

test("never an empty error: a thrown Error('') still names what it was", async () => {
  const { errorContent } = await import("../src/mcp/util.js");
  const t = errorContent(new Error("")).content[0].text;
  assert.match(t, /^Error with no message/);
  assert.match(errorContent(undefined).content[0].text, /undefined with no message/);
  assert.equal(errorContent(new Error("real cause")).content[0].text, "real cause");
});

test("save bytes as a range field: 'save' (hex) and 'save[a:b]' (numbers) on the test cart", async () => {
  const sk = "looks-save";
  const host = new WasmcartHost();
  await host.loadMedia({ platform: "wasmcart", path: TESTCART });
  _setHostForTest(sk, host);
  try {
    const call = tools(sk);
    const save = Buffer.from(host.getSaveData());
    assert.ok(save.length >= 12, "the test cart declares a save");
    const r = await call("frame", { op: "step", frames: 1, fields: ["save", "save[8:12]"] });
    const now = Buffer.from(host.getSaveData());
    assert.equal(r.fields.save, now.toString("hex"));
    assert.deepEqual(r.fields["save[8:12]"], Array.from(now.subarray(8, 12)));
    await assert.rejects(call("frame", { op: "step", frames: 1, fields: [`save[0:${now.length + 1}]`] }), /inside the \d+-byte save/);
  } finally { clearHost(sk); host.destroy(); }
});

test("compact snapshots expand only selected fields, detect deltas and reset per cart", async () => {
  const sk="trace-fields", h=fakeCart(), call=tools(sk);
  _setHostForTest(sk,h);
  try {
    const args={op:"debugState",fields:["g.*"],changedOnly:true};
    const read=h.readDebugValue;
    h.readDebugValue=n=>{assert.ok(n.startsWith("g.")); return read(n);};
    assert.deepEqual((await call("wasm",args)).values,{"g.frame":0,"g.x":0});
    assert.deepEqual((await call("wasm",args)).values,{});
    h.stepFrames(1);
    assert.deepEqual((await call("wasm",args)).values,{"g.frame":1});
    h.cart={};
    assert.equal((await call("wasm",args)).baseline,true);
    await assert.rejects(call("wasm",{...args,fields:["unknown*"]}),/No debug/);
  } finally { clearHost(sk); }
});

test("trace includes debug command frames, stops on first assertion or event", async () => {
  const sk="trace-commands", h=fakeCart(), call=tools(sk);
  _setHostForTest(sk,h);
  try {
    const args={op:"sequence",steps:[{frames:9,input:{ports:[{right:true}]}}],looks:[{frame:2,commands:["frame"]}]};
    const r=await call("input",{...args,trace:{fields:["g.*"],assertions:[{field:"g.x",atMost:2}]}});
    assert.equal(r.framesRun,3);
    assert.equal(r.trace.failure.frame,3);
    assert.equal(r.trace.failure.actual,3);
    assert.equal(r.trace.history[3].fields["g.x"],3);
    h.drainDebugEvents=()=>({marks:[{id:h.status.frameCount}],log:[]});
    h.getCapabilities=()=>({hasDebugEvents:true});
    const t=await call("input",{...args,trace:{fields:["g.x"],until:{mark:8}}});
    assert.equal(t.trace.hit.frame,5);
    assert.equal(t.framesRun,5);
    assert.equal(t.lookResults[0].replies[0].reply.frame,5);
    const u=await call("input",{...args,trace:{until:{field:"g.frame",equals:8}}});
    assert.equal(u.framesRun,0);
    const missing=await call("input",{...args,trace:{until:{log:"never"}}});
    assert.equal(missing.trace.passed,false);
  } finally { clearHost(sk); }
});

// Register MCP tools on the server.
//
// The surface is 38 consolidated domain tools (memory({op}), build({output}),
// breakpoint({on}), ...) and EVERY one registers at session init. There is no
// dynamic registration. Compact listings retain all tools. The loadCategory dance
// never propagated reliably to clients (they don't re-read tools/list after a
// list_changed notification). `catalog({op:'categories'})` still
// exposes the category map for orientation - it's a guide, not a gate.
//
// The CATEGORIES array below still groups tools by purpose (used by catalog and
// by the internal one-shot "build succeeded → consider playtest" hint), and
// `disclosure.loadCategory("all")` is the internal "register every category"
// helper - NOT a user-facing tool.
//
// Design principle "narrow at entry, deep once in": categories don't
// gate access; they organize discoverability. Once loaded, primitives
// are fully usable.

import { searchTasks, toolHelp, supportedSystems } from "../discovery.js";
import { randomUUID } from "node:crypto";
import { playStatus } from "../autoplay.js";
import { autoSnapshotStatus } from "../auto-snapshot.js";
import { activeBezelStatus } from "../active-bezel.js";
import { registerLifecycleTools } from "./lifecycle.js";
import { registerFrameTools } from "./frame.js";
import { registerInputTools } from "./input.js";
import { registerStateTools } from "./state.js";
import { registerMemoryTools } from "./memory.js";
import { registerToolchainTools } from "./toolchain.js";
import { registerPlaytestTools, getPlaytestHumanStatus } from "./playtest.js";
import { registerPlatformTools as registerPlatformSpecificTools } from "./platform-tools.js";
import { registerPlatformTools } from "./platforms.js";
import { registerSymbolTools } from "./symbols.js";
import { registerRomIdTools } from "./rom-id.js";
import { registerDiffRomsTools } from "./diff-roms.js";
import { registerFreeSpaceTools } from "./free-space.js";
import { requestStats } from "../../observer/request-stats.js";
import { gpuPinInfo, drmUsage } from "../../host/gpu-pin.js";
import { exclusiveStatus } from "../exclusive-gate.js";
import { registerReinjectTools } from "./reinject.js";
import { registerSpliceChrTools } from "./splice-chr.js";
import { registerCartPartsTools } from "./cart-parts.js";
import { registerNativePackTools } from "./native-pack.js";
import { registerWasmInspectTools } from "./wasm-inspect.js";
import { registerRegressionTools } from "./regression.js";
import { registerFontMapTools } from "./font-map.js";
import { registerDisasmTools } from "./disasm.js";
import { registerFindReferencesTools } from "./find-references.js";
import { registerRenderingContextTools } from "./rendering-context.js";
import { registerTraceVramSourceTools } from "./trace-vram-source.js";
import { registerRunUntilTools } from "./run-until.js";
import { registerWatchMemoryTools } from "./watch-memory.js";
import { registerAddressToSymbolTools } from "./address-to-symbol.js";
import { registerRecordTools } from "./record.js";
import { registerFeedbackTools } from "./feedback.js";
import { registerDecompTools } from "./decomp.js";
import { registerTileInspectTools } from "./tile-inspect.js";
import { registerAssetTools } from "./assets.js";
import { registerArtLoaderTools } from "./art-loaders.js";
import { registerSpritePipelineTools } from "./sprite-pipeline.js";
import { registerLospecTools } from "./lospec.js";
import { registerMetaSpriteTools } from "./metasprite-tools.js";
import { registerProjectTools } from "./project.js";
import { registerInputLayoutTools } from "./input-layout.js";
import { registerSnippetTools } from "./snippets.js";
import { registerPlatformDocsTools } from "./platform-docs.js";
import { registerAudioTools } from "./audio.js";
import { registerCheatTools } from "./cheats.js";
import { createDisclosure } from "../disclosure.js";
import { jsonContent, safeTool, withClearToolErrors } from "../util.js";
import { getHostOrNull, setDisclosure, hostLifetimeStats } from "../state.js";
import { recentCartLog } from "../cart-log.js";
import { gpuMemory, gpuMemoryWarning } from "../gpu-memory.js";
import { _liveHttpSessions, _httpSessionsByAgent } from "../../http/routes.js";
import { da65Available } from "../../toolchains/cc65/da65.js";
import { cc65Available } from "../../toolchains/cc65/cc65.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/**
 * The debug capabilities the LOADED core (and the installed toolchain) actually
 * implement - so an agent picks a working trace strategy UP FRONT instead of
 * discovering the gaps through a string of `notSupported` returns (each a wasted
 * round trip). Capability varies by platform/core build and by whether the
 * cc65/da65 toolchain is installed, so it can't be assumed. Surfaced in
 * catalog({op:'status'}). Names are agent-facing (what you'd reach for), mapped
 * to the host's existing *Supported() probes.
 * @param {import("romdev-core-host/index.js").LibretroHost|null} host
 */
/**
 * Upstream version/commit of each bundled toolchain, from scripts/versions.json
 * (the single source of truth the build scripts compile from).
 *
 * Memoized: the file is small but this is read on every status call. Failure is
 * non-fatal - a missing file just omits the field rather than breaking status.
 * @returns {Record<string, string>|undefined}
 */
let _tcVersions;
function toolchainVersions() {
  if (_tcVersions !== undefined) return _tcVersions || undefined;
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    const raw = JSON.parse(readFileSync(join(here, "..", "..", "..", "scripts", "versions.json"), "utf8"));
    /** @type {Record<string,string>} */
    const out = {};
    for (const [name, pin] of Object.entries(raw.toolchains ?? {})) {
      // `ref` is the human label ("4.4.0", "master"); `commit` is the exact
      // pin. A tag alone is ambiguous for the git-tracked ones, so show both
      // when the ref is not itself a version number.
      const ref = pin?.ref ?? "";
      const commit = typeof pin?.commit === "string" ? pin.commit.slice(0, 8) : "";
      out[name] = /^v?\d/.test(ref) ? ref : (commit ? `${ref}@${commit}` : ref);
    }
    if (raw.emsdk) out.emsdk = String(raw.emsdk);
    _tcVersions = out;
    return out;
  } catch {
    _tcVersions = null;
    return undefined;
  }
}

function hostCapabilities(host) {
  const da65 = da65Available();
  const cc65 = cc65Available();
  // Toolchain caps don't need a loaded host - report them either way so an agent
  // can check build/disasm availability before loading a ROM.
  const toolchains = {
    da65Disasm: da65,    // disasm({target:'rom'/'references'/'cfg'/'xrefs'/'functions'/'decompile'}) - all da65-backed
    cc65Build: cc65,     // build({platform:'nes'/'c64'/'atari7800'/'lynx'}) - cc65/ca65
    ld65Link: cc65,      // the ld65 linker (ships with cc65 in the same package)
    da65Toolchain: da65, // legacy alias for da65Disasm (kept for back-compat)
    // WHICH UPSTREAM each bundled assembler/compiler actually is.
    //
    // A project targets a specific toolchain version (a GB disassembly's README
    // may pin RGBDS 0.3.5, whose `NAME: MACRO` syntax modern rgbasm rejects),
    // and status reported `romdevVersion` but nothing per-toolchain - so there
    // was no way to check the bundled version except by triggering a parse
    // error and inferring it. Read from scripts/versions.json, the same pin the
    // build scripts compile from, so it cannot drift from what actually ships.
    versions: toolchainVersions(),
  };
  // Server-wide toolchain facts are NOT platform capabilities. They used to
  // ride inside `capabilities` and a sync32 (Cortex-M33) status therefore
  // reported cc65/da65 (6502) as things the loaded platform could do. They
  // are returned under `toolchains` now; `capabilities` is host-scoped only.
  if (!host) return { capabilities: {}, toolchains };
  const has = (m) => { try { return !!host[m]?.(); } catch { return false; } };
  // Native-runtime hosts (wasmcart/jsgame) expose a getCapabilities() descriptor
  // instead of the per-supported() methods. When present, surface its facts so an
  // agent picks the wasm/audio tools without probing by failure - the same reason
  // the emulator caps below exist. Guarded so libretro hosts are untouched.
  const nativeCaps = (() => {
    try { return host.getCapabilities?.() ?? null; } catch { return null; }
  })();
  const wasm = nativeCaps?.hasWasmIntrospection
    ? {
        kind: nativeCaps.kind,                     // 'wasmcart'
        wasmIntrospection: true,                   // wasm({op}) tool applies
        wasmMemoryBytes: (() => { try { return host.wasmMemorySize(); } catch { return 0; } })(),
        // size now (= peak: wasm memory never shrinks), declared maxPages, headroom; wasm({op:'info'}) has the same
        wasmMemory: (() => { try { return host.wasmMemoryInfo?.() ?? null; } catch { return null; } })(),
        wasmExportCount: (() => { try { return host.wasmExports().length; } catch { return 0; } })(),
        audioCapture: !!nativeCaps.hasAudio,       // audioDebug({op:'record'})
      }
    : {};
  return {
    capabilities: {
      pcBreakpoint: has("pcBreakSupported"),       // breakpoint({on:'pc'})
      watchpointExact: has("watchpointSupported"), // breakpoint({on:'write', precision:'exact'}) + condition filter
      readWatch: has("readWatchSupported"),        // breakpoint({on:'read'})
      rangeWatch: has("vramWatchSupported"),       // watch({on:'range'}) (VRAM-port trace)
      registerWrite: has("setRegSupported"),       // register write + callSubroutine
      registerSnapshot: has("regSnapSupported"),   // registersAtHit on a break
      cheats: has("cheatsSupported"),              // cheats({op:'apply'}) via retro_cheat_set
      diskImage: has("diskImageSupported"),        // C64 .d64 loadMedia
      keyboard: has("keyboardSupported"),          // keyboard input (C64/MSX)
      ...wasm,
    },
    toolchains,
  };
}

// Package version - surfaced by catalog({op:'status'}) so an agent can
// check the running romdev version with a plain TOOL CALL (works over MCP AND the
// HTTP/skill surface), e.g. to detect a saved skill is stale. (GET /healthz also
// reports it for non-tool HTTP clients.)
const PKG_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "package.json"), "utf8")).version;
  } catch {
    return "0.0.0";
  }
})();

/**
 * Categories for progressive disclosure. Each entry's `register` is the
 * existing per-module registration function - we don't rewrite the
 * tools themselves, just defer when they're added to the server.
 *
 * `sessionKey` is threaded into every register fn so handlers can scope
 * `getHost(sessionKey)` etc. per MCP session. Toolchain/asset registers
 * that don't touch host accept the extra arg harmlessly.
 */
const CATEGORIES = [
  {
    name: "platforms",
    description: "Discover supported platforms, their cores, toolchains, and language matrices.",
    useWhen: ["before forking an example for a new game", "checking which platforms are available", "looking up a platform's default language"],
    register: (s, z, k, opts) => registerPlatformTools(s, z, k, opts), // platform({op})
  },
  {
    name: "run",
    description: "Load ROMs (loadMedia), control the host (host), step frames and take screenshots (frame; PNG or ANSI/chafa for text-only agents), query status (catalog).",
    useWhen: ["just built a ROM and want to run it", "stepping frames to verify behavior", "capturing screenshots", "text-only LLM that needs to 'see' the frame - use frame({op:'screenshot', format:'ascii'})"],
    register: (s, z, k) => { registerLifecycleTools(s, z, k); registerFrameTools(s, z, k); },
  },
  {
    name: "input",
    description: "Drive controllers, press buttons, learn each platform's hardware bit layout: input({op}).",
    useWhen: ["scripting button presses to reach a game state", "writing input-reading asm and need the register format"],
    register: (s, z, k) => { registerInputTools(s, z, k); registerInputLayoutTools(s, z, k); },
  },
  {
    name: "state",
    description: "Save/load emulator snapshots, dump raw savestates for forensic inspection: state({op}).",
    useWhen: ["want to repro a bug from a specific frame", "comparing two emulator moments", "investigating an opaque core"],
    register: (s, z, k) => registerStateTools(s, z, k),
  },
  {
    name: "memory",
    description: "Read/write platform memory regions with memory({op}): system_ram, save_ram, VRAM, plus platform extras (NES OAM, SNES CGRAM/ARAM/FillRAM).",
    useWhen: ["inspecting variable values during play", "verifying that an upload landed in VRAM/ARAM", "patching memory live"],
    register: (s, z, k) => registerMemoryTools(s, z, k),
  },
  {
    name: "debug",
    description: "Cross-platform debugging + reverse-engineering: sprites({op:'inspect'}), palette({source:'live'}), background({view}), cpu({op:'read'}) (main/spc700/z80, plus the 3D CPUs: MIPS R3000/R4300, SH-4), audioDebug({op:'inspect'}) (dsp/psg/ym2612/... + spu/ai/aica for PS1/N64/Dreamcast), videoDebug, tiles, cheats, wasm, and the disasm/RE engine - disasm({target:'bytes'|'rom'|'project'}) (raw/ROM/rebuildable-project), plus the Rizin/Ghidra targets disasm({target:'cfg'|'xrefs'|'functions'|'decompile'}) (control-flow graphs, deep xrefs, auto-detected functions, and C pseudocode), static recompilation disasm({target:'recompile'}), and symbols({op:'analyze'}) (one-shot structural map).",
    useWhen: ["sprites rendering wrong", "audio silent or distorted", "CPU stuck in unknown state", "need to read what existing ROM bytes do", "reverse-engineering an unknown ROM - carve its functions/structure before labeling them live", "want C-like pseudocode to understand a routine"],
    register: (s, z, k) => {
      registerPlatformSpecificTools(s, z, k); // platform-specific inspection helpers
      registerSymbolTools(s, z, k);            // symbols({op})
      registerDisasmTools(s, z, k);            // disasm({target})
      registerFindReferencesTools(s, z, k);    // disasm({target:'references'})
      registerRenderingContextTools(s, z, k);  // background{view} (map/renderState/rendered)
      registerTraceVramSourceTools(s, z, k);   // Genesis VRAM-DMA source tracing
      registerTileInspectTools(s, z, k);       // tiles{op} (png/pixels/fingerprints/ascii/preview)
      registerAddressToSymbolTools(s, z, k);   // symbols({op:'addr'}) - PC to C function name
      registerCheatTools(s, z, k);             // cheats({op}) - lookup/apply/remove/clear/make/discover
      registerWasmInspectTools(s, z, k);       // wasm{op} - WASM-runtime cart introspection (wasmcart)
    },
  },
  {
    name: "assets",
    description: "Convert art to platform tile formats (encodeArt, importArt, sprites), encode audio for each platform's driver (encodeAudio), identify and patch ROMs (cart, romPatch), pack carts (pack).",
    useWhen: ["importing graphics or audio assets", "checking what a ROM file is"],
    register: (s, z, k) => { registerAssetTools(s, z, k); registerAudioTools(s, z, k); registerRomIdTools(s, z, k); registerDiffRomsTools(s, z, k); registerFreeSpaceTools(s, z, k); registerReinjectTools(s, z, k); registerSpliceChrTools(s, z, k); registerCartPartsTools(s, z, k); registerNativePackTools(s, z, k); registerFontMapTools(s, z, k); registerArtLoaderTools(s, z, k); registerSpritePipelineTools(s, z, k); registerLospecTools(s, z, k); registerMetaSpriteTools(s, z, k); },
  },
  {
    name: "project",
    description: "The example-game library (examples({op:'fork'|'list'|'show'})) + starter snippets per platform + platform docs.",
    useWhen: ["starting a new game (ALWAYS fork the nearest example - never a blank file)", "looking up canonical patterns like NMI handler, OAM DMA, joypad read"],
    register: (s, z, k, opts) => { registerProjectTools(s, z, k, opts); registerSnippetTools(s, z, k); registerPlatformDocsTools(s, z); },
  },
  {
    name: "show",
    description: "Show the game to a human: playtest opens a native SDL window where your user can watch and play. The emulator stays live - every other tool (frame, memory, state, host, ...) keeps working against the SAME running ROM. Open it early so your human can see progress instead of waiting for build logs.",
    useWhen: ["agent just got a build working and wants the user to see it", "showing the user a feature mid-development", "letting the user play-test what was built", "any time the user would benefit from watching the game live"],
    register: (s, z, k) => { registerPlaytestTools(s, z, k); },
  },
  {
    name: "advanced",
    description: "Less common automation + MOTION/TELEMETRY tracing, and matching decompilation: decomp({op}) - the generate→compile→compare→refine loop for a splat project on its OWN compiler (import once, then plan/resolve/generate/compare/search/integrate/progress; trace/coverage/overlays/smoke on a live session); runUntil (drive a ROM headlessly until a condition), watch({on:'mem', format:'series'}) (a compact value-vs-frame CURVE per byte - the primitive for velocity/scroll/sprite-position over time), breakpoint({on:'write'}) (step until target byte is written, return the PC), recordSession (hold/script input over N frames while sampling memory + screenshots into an analyzable timeline - use it to diagnose game-FEEL issues: choppy movement, scroll jumps, camera-vs-sprite desync, NOT just input macros).",
    useWhen: ["recovering matching C for a decompilation project (decomp)", "want to automate reaching a specific game state", "tracking down which code writes a specific RAM byte (gameplay variable hunting)", "diagnosing why movement/scrolling feels choppy or wrong - sample sprite X + scroll regs over frames with recordSession or watch series", "recording an input macro for regression testing"],
    register: (s, z, k) => { registerRunUntilTools(s, z, k); registerWatchMemoryTools(s, z, k); registerRecordTools(s, z, k); registerRegressionTools(s, z, k); registerFeedbackTools(s, z, k); registerDecompTools(s, z, k); },
  },
];

/**
 * The host-scoped half of catalog({op:'status'}): everything that reads this
 * session's own host, window, autoplay, bezel, snapshots and cart log. Plain
 * data. With host runners it is computed in the session's runner process
 * (host-runner-child.js) and the server merges it with the server-wide half.
 * @param {string} sessionKey
 */
export function sessionStatusPart(sessionKey) {
  const host = getHostOrNull(sessionKey);
  return {
    base: host
      ? { ...host.getStatus() }
      : { loaded: false, hint: "no host yet; call loadMedia (in category 'run') to load a ROM" },
    caps: hostCapabilities(host),
    // Human co-drive signals: an agent re-grounding mid-session needs to
    // know a human is playing in a playtest window BEFORE it fights them
    // for input/stepping (pause, or use a second session).
    human: getPlaytestHumanStatus(sessionKey),
    autoSnap: autoSnapshotStatus(sessionKey),
    activeBezel: activeBezelStatus(sessionKey),
    play: playStatus(sessionKey),
    cartLog: recentCartLog().slice(-40),
  };
}

/** @type {null | ((sessionKey: string) => Promise<object|null>)} */
let sessionStatusSource = null;
/**
 * Where the server gets a session's host-scoped status from when its hosts
 * run in runner processes (null: compute it here). The source returns null
 * for a session with no runner, which is then computed here (no host).
 */
export function setSessionStatusSource(fn) { sessionStatusSource = typeof fn === "function" ? fn : null; }

/** @type {null | (() => {pids: number[], extra: object})} */
let serverHealthSource = null;
/** Runner pids (their GPU work and memory count as the server's) and extra health rows. */
export function setServerHealthSource(fn) { serverHealthSource = typeof fn === "function" ? fn : null; }

function rssMbOfPid(pid) {
  try {
    const m = /^VmRSS:\s*(\d+)\s*kB/m.exec(readFileSync(`/proc/${pid}/status`, "utf8"));
    return m ? Number(m[1]) / 1024 : 0;
  } catch { return 0; }
}

/** GPU time per device summed over this process and its host runners. */
function gpuWorkAll(pids) {
  const out = {};
  for (const pid of ["self", ...pids]) {
    const u = drmUsage(pid);
    if (!u) continue;
    for (const [k, v] of Object.entries(u)) out[k] = (out[k] ?? 0) + v.gfxNs;
  }
  return Object.keys(out).length ? Object.fromEntries(Object.entries(out).map(([k, ns]) => [k, Math.round(ns / 1e6)])) : null;
}

/** GPU memory over this process and its host runners (each process's peak, summed). */
function gpuMemoryAll(pids) {
  const mine = gpuMemory();
  if (!pids.length) return mine;
  let out = mine ? { ...mine } : null;
  for (const pid of pids) {
    const g = gpuMemory(pid);
    if (!g) continue;
    out ??= { driver: g.driver };
    for (const k of ["gttMb", "vramMb"]) if (g[k] !== undefined) out[k] = (out[k] ?? 0) + g[k];
  }
  return out;
}

/**
 * @param {import("@modelcontextprotocol/sdk/server/mcp.js").McpServer} server
 * @param {any} z zod (passed in to avoid duplicate-package issues)
 * @param {string} sessionKey opaque per-McpServer identifier used to scope
 *   host state - each MCP session gets its own LibretroHost so two agents
 *   pointed at the same server can't clobber each other's loaded ROM /
 *   screenshots / memory reads.
 */
export function registerTools(server, z, sessionKey, options = {}) {
  // Tests and other in-process callers may omit sessionKey - mint one so
  // host state is still isolated per registerTools() call.
  if (!sessionKey) sessionKey = randomUUID();
  // Clear validation errors for EVERY tool registered below: turns the SDK's
  // raw JSON validation dump into a plain sentence and catches unknown/misspelled
  // params (which the SDK otherwise drops silently). One wrap, every tool.
  // This is what lets the param descriptions stay terse - the guidance lives in
  // the error (paid only on a bad call), not in every agent's initial context.
  server = withClearToolErrors(server, z);
  // ---- entry-tier disclosure manager ----
  const disclosure = createDisclosure(server, z, CATEGORIES, sessionKey, options);
  // Share with tool handlers outside this module (toolchain.js etc.) so
  // they can emit one-shot session hints (e.g. nudge to playtest after
  // the first successful build).
  setDisclosure(disclosure);

  // ---- ALWAYS-LOADED ENTRY TIER ----
  // catalog: what categories exist + the live session snapshot.
  server.tool(
    "catalog",
    "Search before writing helpers. Never install an external compiler, emulator or debugger for game development. " +
    "Use build, loadMedia, cpu and memory. Use frame op=screenshot for PNG and op=video for MP4 with sound. " +
    "search finds tools by task, help shows one tool’s examples and options, categories groups tools, status reports the current session. " + supportedSystems(),
    {
      op: z.enum(["categories", "status", "search", "help"]).default("categories"),
      query: z.string().trim().min(1).max(256).optional().describe("Task, e.g. take a screenshot"),
      platform: z.string().optional().describe("Optional system ID for search and help examples"),
      tool: z.string().optional().describe("Tool name for help"),
      fields: z.array(z.string()).max(8).optional().describe("Only explain these parameters"),
      detail: z.boolean().optional().describe("Full tool manual and schema, or full server diagnostics for status"),
    },
    safeTool(async ({ op = "categories", query, platform, tool, fields, detail }) => {
      // Prefer a named system, then the current session. Never let another
      // client or a previous build in an unloaded host bias discovery.
      let active;
      if (!platform && (op==="search" || op==="help")) {
        const status = sessionStatusSource ? (await sessionStatusSource(sessionKey))?.base : getHostOrNull(sessionKey)?.status;
        if (status?.loaded) active=status.platform;
      }
      if (op === "search") {
        if (!query?.trim()) throw new Error("Provide a task in query, e.g. 'save a PNG'.");
        return jsonContent(searchTasks(query,platform,active));
      }
      if (op === "help") return jsonContent(toolHelp(server,z,tool,fields,detail,platform ?? active));
      if (op === "status") {
        const brief = options.small && !detail;
        const cats = disclosure.listCategories();
        // The host-scoped half comes from wherever the session's host runs.
        const part = (sessionStatusSource ? await sessionStatusSource(sessionKey) : null) ?? sessionStatusPart(sessionKey);
        const { base, human } = part;
        const health = serverHealthSource ? serverHealthSource() : null;
        const pids = health?.pids ?? [];
        // Process identity + age, so a session can DETECT a server restart.
        //
        // A restart between two consecutive calls seconds apart silently
        // discarded all emulator state; the error text on the next call was good
        // (it names the three causes and the recovery), but nothing let the
        // session notice the event itself, log it, or tell "the server restarted"
        // apart from "I never loaded a ROM". A pid that changed or an uptime
        // that went backwards is proof, and costs nothing to report.
        const autoSnap = part.autoSnap ?? null;
        const activeBezel = part.activeBezel ?? null;
        const uptimeSeconds = Math.round(process.uptime());
        const startedAt = new Date(Date.now() - uptimeSeconds * 1000).toISOString();
        return jsonContent({
          romdevVersion: PKG_VERSION,
          serverPid: process.pid,
          serverStartedAt: startedAt,
          serverUptimeSeconds: uptimeSeconds,
          // Server health. A one-call answer to "is the server about to die?",
          // so an agent seeing weird failures can check instead of inferring
          // from a connection error. `liveHosts` is emulator cores held in
          // memory; each is tens to hundreds of MB, capped at maxHosts and
          // reaped after hostIdleMs of disuse. (This server was OOM-killed
          // twice on 2026-08-19 with no such visibility.)
          serverHealth: {
            // Avoid copying every other client's telemetry into a small context.
            ...(!brief ? {requestTelemetry:requestStats.snapshot()} : {}),
            // The whole server: this process plus every host runner process.
            rssMb: Math.round(process.memoryUsage().rss / 1048576 + pids.reduce((a, p) => a + rssMbOfPid(p), 0)),
            ...(health ? { frontRssMb: Math.round(process.memoryUsage().rss / 1048576) } : {}),
            ...hostLifetimeStats(),
            // Which GPU the server is pinned to, and the GPU engine time this
            // process has used on each device so far (the kernel's count, from
            // its DRM file descriptors): proof the work stays on the pin.
            gpuPin: (() => { const p = gpuPinInfo(); return p.pinned ? { pci: p.pci, vendorId: p.vendorId, deviceId: p.deviceId, power: p.power, source: p.source } : { pinned: false, reason: p.reason }; })(),
            gpuWorkByDeviceMs: gpuWorkAll(pids),
            // A frame({op:'timing'}) run holding the server (other sessions' calls wait).
            timingRun: exclusiveStatus(),
            // HTTP sessions each hold a ~20 MB tool registry until shutdown,
            // eviction at the cap, or 30 idle minutes -- this is the count
            // the livestream session list shows.
            liveHttpSessions: _liveHttpSessions(),
            // Which AGENT owns them, when callers declare it (x-romdev-agent
            // header / dev.romdev/agentHandle in _meta). Sessions from
            // callers that do not declare pool under "(unattributed)". This
            // is how "is it one agent going parallel or ten agents?" becomes
            // answerable -- there is no transport signal for it any more.
            ...(() => {
              const byAgent = _httpSessionsByAgent();
              return Object.keys(byAgent).length ? { sessionsByAgent: byAgent } : {};
            })(),
            // Host runner processes (one per session): what each holds and is
            // doing, so a busy server can be told apart from a hung host.
            ...(health?.extra ?? {}),
            // GPU memory this process holds. Reported because NOTHING ELSE
            // SHOWS IT: GTT is system RAM mapped for the GPU, so ps/top/rssMb
            // all attribute it to the GPU rather than to us. A 26.69 GB leak
            // (2026-08-20) was invisible in every ordinary tool and only
            // surfaced in DRM fdinfo.
            ...(() => {
              const gpu = gpuMemoryAll(pids);
              if (!gpu) return {};
              const warn = gpuMemoryWarning(gpu);
              return { gpu, ...(warn ? { gpuMemoryWarning: warn } : {}) };
            })(),
          },
          // Cart stdout/stderr is kept OUT of the server log by default (it
          // was 58 MB/day of per-frame telemetry) but a cart being debugged
          // still needs it, so the last lines live in a ring buffer and
          // surface here. ROMDEV_LOG_CART=1 restores the full echo.
          ...(part.cartLog?.length ? { recentCartLog: brief ? part.cartLog.slice(-3) : part.cartLog } : {}),
          // A session re-grounding after a restart needs to know a recovery point
          // exists BEFORE it decides to re-drive from scratch.
          ...(autoSnap ? { autoSnapshot: autoSnap } : {}),
          // An Active Bezel changes what every capture returns (the composite,
          // not the raw core picture), so a re-grounding session has to know one
          // is running before it interprets a screenshot.
          ...(activeBezel ? { activeBezel } : {}),
          ...(uptimeSeconds < 120
            ? { serverRecentlyStarted: `This server process is only ${uptimeSeconds}s old. If your session is older than that, it RESTARTED under you and every host/ROM/state is gone - re-run loadMedia${autoSnap?.lastSnapshotPath ? `, then state({op:'recoverSnapshot'}) to get back to the auto-snapshot taken ${autoSnap.lastSnapshotAgeSeconds}s ago` : "; a fresh boot is the recovery point (state({op:'autoSnapshot', enabled:true}) would bound this to the last minute next time)"}. Compare serverPid across calls to detect this without guessing.` }
            : {}),
          ...base,
          ...(brief ? {nextStep:base.loaded ?
            "Use frame for screenshots, input for play and cpu or memory to debug. For full diagnostics use status with detail:true." :
            "Use the built-in tools directly. New game? Call examples with op=list, platform and query, then fork. Existing source? Call build with output=run, path and outputPath. For a binary use loadMedia. Use detail:true for diagnostics."} : {}),
          // Which debug ops the loaded core + installed toolchain implement, so
          // an agent picks a working trace strategy up front instead of probing
          // by failure (~4 dead calls/session).
          ...(part.caps ?? hostCapabilities(null)),
          playtestWindowOpen: human.windowOpen,
          ...(part.play ? { play: part.play } : {}),
          ...(part.hostBusy ? { hostBusy: part.hostBusy } : {}),
          ...(human.windowOpen
            ? {
                humanInputActive: human.humanInputActive,
                ...(human.framesSinceHumanInput != null ? { framesSinceHumanInput: human.framesSinceHumanInput } : {}),
                ...(human.humanInputActive
                  ? { humanInputNote: "A human is ACTIVELY playing in the playtest window - their input overwrites yours each tick and real-time stepping races yours. host({op:'pause'}) to inspect, or use a second session (different x-romdev-session) for deterministic work." }
                  : {}),
              }
            : {}),
          loadedCategories: cats.filter((c) => c.loaded).map((c) => c.name),
          unloadedCategories: cats.filter((c) => !c.loaded).map((c) => c.name),
        });
      }
      const categories = disclosure.listCategories();
      return jsonContent({
        romdevVersion: PKG_VERSION,
        categories,
        ...(options.small ? {start:"Call the tools directly. Skip shell setup. New game? Use examples with op=list, platform and query. Edit the returned fork and call build with output=run, path and outputPath. Compiler, emulator, debugger and screenshots are built in."} : {}),
        note: "Every tool registers at session init - this catalog is just a map grouped by purpose, NOT a gate. Call any tool by name directly.",
        humanInTheLoopHint: "Iterate INTERNALLY on screenshots first (build({output:'run'}) returns one inline; frame({op:'screenshot'/'stepAndShot'}) re-shoots the live host) - don't open a window to debug. Once the game actually boots and shows the feature you're working on, call playtest({}) so your human can watch and play it live. Opening a window on a black screen or a crash just wastes the human's attention - show them something that works.",
      });
    }),
  );

  // There is no loadCategory/describeTool: every tool registers at session
  // init, and `catalog` exposes the category map for orientation only.

  // getStatus is now catalog({op:'status'}).

  // build is the universal build verb; registered first.
  registerToolchainTools(server, z, sessionKey);

  // playtest is registered here as well as listed under 'show', so it is
  // live from session start. (registerCategorySafely skips the duplicate
  // when 'show' loads.)
  registerPlaytestTools(server, z, sessionKey);

  // ---- REGISTER THE FULL TOOL SURFACE ----
  // Every category registers at session init; there is no deferred mode.
  // Clients do not reliably re-read tools/list after list_changed.
  // `disclosure.loadCategory("all")` is the internal "register all
  // categories" helper, not a user-facing tool.
  try {
    disclosure.loadCategory("all");
  } catch (e) {
    console.error("[mcp] category registration failed:", e?.message ?? e);
  }
}

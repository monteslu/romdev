// LibretroHost - the host for a single Emscripten libretro core.
//
// One instance = one platform's core loaded + (optionally) one ROM. The host
// exposes a small public API the MCP layer wraps:
//
//   loadCore(jsPath, wasmPath?)  or  loadCore({ factory, wasmBinary })
//   loadMedia({ platform, path | bytes, mediaKind? })
//   unloadMedia()
//   stepFrames(n)
//   getFramebuffer() / screenshot()
//   setInput(frameInput)
//   saveState(name) / loadState(name) / listStates()
//   readMemory(region, offset, length) / writeMemory(region, offset, bytes)
//   reset() / pause() / resume() / getStatus()
//
// ISOMORPHIC (ROMDEV_CORE_RUNNER_PLAN §6b): this module has NO top-level
// `node:` imports - enforced by romdevtools/test/browser-surface-imports.
// The path-based code paths lazy-import the Node adapter (io-node.js); a
// bytes-based session ({factory, wasmBinary} + loadMedia({bytes})) never
// touches it, so the same host runs in a browser/worker bundle.
//
// Patterns drawn from retroemu/LibretroHost.js + wasmcart-libretro/libretro.c.
// See memory `libretro-wasm-patterns`.

import { cartImageFromBytes } from "./cart-image.js";
import { getCPUState } from "./cpu-state.js";
import { loadLibretroCore } from "./coreLoader.js";
import { newCallbackState, registerCallbacks } from "./callbacks.js";
import { framebufferToRgba } from "./framebuffer.js";
import { extnameOf, isNodeEnv, encodeCString, writeFsTree } from "./pure-util.js";
import {
  MemoryRegionToRetro,
  defaultMediaKind,
  portInputToMask,
} from "./types.js";

/**
 * Per-platform core-option overrides applied before retro_load_game.
 * Most cores work with their menu-defaults; a few need explicit values
 * to function headlessly (no menu = no user pick). Empty today - all
 * shipped cores load with their defaults.
 */
// Core filename stem → platform, for the cores whose renderer (or other boot-time
// behavior) is chosen from an option at retro_init. loadCore uses this to pre-seed
// PLATFORM_CORE_OPTIONS before the core registers its variables, so the override
// wins over the core's default (e.g. glide64-GL over angrylion-software for N64).
const CORE_STEM_TO_PLATFORM = {
  parallel_n64: "n64",
  pcsx_rearmed: "ps1",
  flycast: "dreamcast",
  beetle_psx_hw: "ps1",
};

const PLATFORM_CORE_OPTIONS = {
  // blueMSX defaults its machine to "SEGA - SC-3000" (an SG-1000 clone, wrong for
  // MSX carts). Force the open MSX2+ C-BIOS machine - a superset that also runs
  // MSX1 carts - so homebrew boots with no proprietary BIOS. The matching
  // `... - C-BIOS` machine tree ships in romdev-core-bluemsx/bios and is mirrored
  // into the wasm FS as the system dir (see loadMedia + resolveSystemDir).
  msx: { bluemsx_msxtype: "MSX2+ - C-BIOS" },
  // fceumm paints a Zapper CROSSHAIR straight into the framebuffer after
  // rendering (video.c: `if (show_crosshair) FCEU_DrawInput(XBuf)`). It is a
  // host overlay, not PPU output - no reconstruction from PPU state can or
  // should reproduce it, and leaving it on makes light-gun games look like
  // renderer bugs (one light-gun title differed by exactly its 13 crosshair pixels).
  nes: { fceumm_show_crosshair: "disabled" },
  // gambatte's GBC colour correction defaults to ON in its "gold standard"
  // mode, which is float std::pow gamma math (video_libretro.cpp:250-284).
  // Anything reconstructing the picture in Lua carries 64-bit doubles where
  // the core carries 32-bit floats, so the two round differently at the
  // final `(x * 31) + 0.5` and disagree by a shade - an unfixable exact-match
  // failure. Pinned OFF, which makes the transform a passthrough (`rFinal =
  // r`) that any host can reproduce exactly. `mode: fast` is belt-and-braces
  // (the integer path) in case correction is ever re-enabled, and the dark
  // filter is float in both branches so it stays at 0.
  //
  // This also makes output deterministic run-to-run, which the redraw sweeps
  // depend on. See active-bezel-games/gb-redraw-generic/RESULTS-GB.md M0.5e.
  gb: {
    gambatte_gbc_color_correction: "disabled",
    gambatte_gbc_color_correction_mode: "fast",
    gambatte_dark_filter_level: "0",
  },
  gbc: {
    gambatte_gbc_color_correction: "disabled",
    gambatte_gbc_color_correction_mode: "fast",
    gambatte_dark_filter_level: "0",
  },
  // geargrafx ships with the TurboTap disabled, which makes port-1 input
  // unreachable in-game (every pad scan slot mirrors pad 0). Enabling it
  // costs nothing for 1P games (slot 0 still reads pad 0) and routes the
  // host's port-1 input to pad slot 2 - PCE 2P works (probed 2026-06-10
  // during the ZENITH BARRAGE gold round).
  pce: { geargrafx_turbotap: "Enabled" },
  // parallel_n64 defaults to a software gfx plugin that never presents to our GL
  // FBO. Force glide64 (the GL renderer) so HW render actually produces frames.
  n64: { "parallel-n64-gfxplugin": "glide64" },
  // beetle_psx_hw defaults to the software renderer; force hardware_gl so it
  // renders through the GL context the host set up (otherwise no FBO frames).
  ps1: { beetle_psx_hw_renderer: "hardware_gl" },
  // Flycast defaults to THREADED rendering - the render thread + the main thread's
  // wait on it makes retro_run unwind under emscripten pthreads (yields to the event
  // loop, incompatible with our synchronous frame-step). Disable it so render() runs
  // synchronously on the calling thread (Emulator::render → run(), no cross-thread
  // wait). Also keep per-frame sync (no auto frame-skip) so one retro_run = one frame.
  // hle_bios (reios) MUST be on: it's flycast's HLE BIOS, and only the reios boot
  // path loads a raw homebrew .elf (reios_loadElf copies PT_LOAD segments to their
  // vaddr + jumps). With it off (the default), flycast wants a real dc_boot.bin we
  // don't ship → the .elf never loads (RAM stays empty, CPU never runs our code).
  // emulate_framebuffer scans out the DC framebuffer directly on every VBlank (the 2D
  // path, no TA list) - so simple homebrew that writes RGB565 pixels to VRAM presents
  // reliably without building a full PowerVR2 tile list. (Threaded rendering is also
  // force-disabled in the core itself; the option here is belt-and-suspenders.)
  dreamcast: {
    flycast_threaded_rendering: "disabled",
    flycast_hle_bios: "enabled",
    flycast_emulate_framebuffer: "enabled",
  },
  // VICE mounts a .d64/.tap/.crt but, with autostart off, just sits at the BASIC
  // `READY.` prompt - the agent would see a blue boot screen, not the game. Force
  // autostart so a disk/tape image runs the first program automatically (same as
  // typing LOAD"*",8,1 : RUN). warp-during-autostart skips the slow 1541 load so
  // the game is up in a fraction of the wall-clock. A bare .prg is injected and
  // run directly by the core regardless of this; it matters for disk/tape/cart.
  c64: {
    vice_autostart: "enabled",
    vice_autoloadwarp: "enabled",
    vice_warp_boost: "enabled",
    // Leave the mounted disk WRITABLE so a save-capable game can write its save
    // files back into the .d64 (VICE updates the in-FS image in place). Without
    // this a game's SAVE silently fails / errors - defeating disk-save support.
    vice_floppy_write_protection: "disabled",
    // TWO live C64 control ports so 2P games see player 2. The VICE core drives
    // ONE control port per RetroPad by default (every retro port → cur_port);
    // the per-port split only happens with the userport adapter, where the
    // mapper does vice_port = cur_port + retro_port. With joyport=1 + a userport
    // adapter that gives retro0→control-port-1, retro1→control-port-2 - BOTH
    // standard ports live. Our games read P1 on control port 2 ($DC00) and P2
    // on port 1 ($DC01); the host swaps the two retro ports below
    // (portInputToMask C64 path) so host port 0 = P1 (control port 2) and host
    // port 1 = P2 (control port 1), matching the universal "port 0 = player 1"
    // convention. Verified: drives both paddles independently in 2P, 1P-vs-CPU
    // still reachable. (Both options ship in the wasm - no core rebuild.)
    vice_joyport: "1",
    vice_userport_joytype: "HIT",
  },
};

/**
 * Platforms whose core fopen()s a BIOS / machine-config tree from the system
 * directory, mapped to the @romdev package + subdir that ships it. When the
 * caller passes no systemDir, the host resolves the bundled tree from here so
 * the platform boots with zero setup.
 */
const PLATFORM_SYSTEM_DIR = {
  msx: { pkg: "romdev-core-bluemsx", export: "biosDir" },
};

/**
 * Platforms whose core fopen()s ROM images as BARE FILENAMES at the emscripten
 * FS ROOT rather than under the system directory.
 *
 * VICE is the case: it opens "/kernal-901227-03.bin", not
 * "/system/C64/kernal-...", so PLATFORM_SYSTEM_DIR above cannot satisfy it.
 * romdev builds VICE without USE_EMBEDDED (Commodore's ROMs are not
 * redistributable), so without this the C64 traps with "memory access out of
 * bounds" on the first load. The bundled set is MEGA65 Open ROMs, GPL/LGPL.
 *
 * `envOverride` lets a user point at genuine ROMs they own instead.
 */
const PLATFORM_ROOT_ROMS = {
  c64: { pkg: "romdev-core-vice", subdir: "roms", envOverride: "ROMDEV_C64_ROM_DIR" },
};

// resolvePlatformSystemDir / mirrorDirToFS / mirrorDirToAppFS moved to
// io-node.js (they read the host disk); the call sites go through this._io.

/**
 * When loadMedia is called with `bytes:` and no `virtualName`, this is
 * the extension we tack onto "/rom" so the core knows which platform
 * it's looking at. Critical for shared cores - genesis_plus_gx looks
 * at the path extension to pick SMS vs GG vs Genesis vs Master System.
 * Round 26 fix: pre-r26, in-memory GG loads landed as SMS because the
 * default virtualName was "/rom" with no extension.
 */
export const PLATFORM_VIRTUAL_EXT = {
  nes:        ".nes",
  snes:       ".sfc",
  genesis:    ".md",
  megadrive:  ".md",
  md:         ".md",
  sms:        ".sms",
  gg:         ".gg",
  gb:         ".gb",
  gbc:        ".gbc",
  gba:        ".gba",
  c64:        ".prg",
  dos:        ".com",
  lynx:       ".lnx",
  atari2600:  ".a26",
  atari7800:  ".a78",
  pce:        ".pce",
  msx:        ".rom",
  gametank:   ".gtr",
  pico8:      ".p8",
  dreamcast:  ".elf",  // Flycast selects the homebrew loader by extension.
  // sync32: the NODERAWFS core derives the cart's data directory from the
  // path with its extension stripped, so an in-memory load's temp file must
  // be `*.s32` for `<name>/` resources to resolve.
  sync32:     ".s32",
};
import { RETRO_DEVICE_JOYPAD, ROMDEV_PIXEL_FORMAT_RGBA8888 } from "./retroConstants.js";
import { decodeCode as decodeCheatCode } from "./gamegenie.js";

// Platforms whose core stubs retro_cheat_set but ships romdev's value-override cheat
// device (romdev_cheat_set) - cheats route through that read-substitution instead.
const CHEAT_PREFER_ROMDEV_DEVICE = new Set(["gametank"]);

// C64 controller→keyboard map (the Batocera/RetroDeck model: a CONTROLLER alone
// plays C64 - no physical keyboard needed - by mapping spare buttons/stick to
// the C64 keyboard keys games need at setup screens). Keyed by the button NAME
// setInput receives (libretro + spatial names + the playtest right-stick virtual
// buttons c64_f1..f7). The joystick itself (d-pad + Fire) is NOT here - those
// stay a real joypad. Everything here is routed to the key matrix instead.
//   B / south = Fire        → joystick (handled as joypad, not a key)
//   X / west  = Space        L2 = Run/Stop   R2 / start = Return
//   R-stick   = F1/F3/F5/F7  (playtest emits c64_f1..f7 from the right stick)
const C64_BUTTON_KEYS = {
  west: "space", y: "space",
  l2: "run/stop",
  r2: "return", start: "return",
  c64_f1: "f1", c64_f3: "f3", c64_f5: "f5", c64_f7: "f7",
  north: "f1", x: "f1",   // also expose F1 on the top face (1-player select is the #1 need)
};
// The buttons that ARE the C64 joystick (pass through to the joypad mask):
const C64_JOY_BUTTONS = new Set(["up", "down", "left", "right", "b", "south", "a", "east"]);

// C64 keyboard matrix: key name (lowercase) → [row, col] in the 8×8 matrix the
// KERNAL scans via CIA1. Drives romdev_key_matrix() in the VICE core. Values
// taken from VICE's own C64 positional keymap (data/C64/sdl_pos_uk.vkm).
// Covers the keys RE/startup flows need; extend as needed.
const C64_KEY_MATRIX = {
  // function keys (the common "1 player / start" selectors)
  f1: [0, 4], f3: [0, 5], f5: [0, 6], f7: [0, 3],
  // editing / control
  return: [0, 1], enter: [0, 1], space: [7, 4], del: [0, 0], backspace: [0, 0],
  "run/stop": [7, 7], runstop: [7, 7], stop: [7, 7],
  ctrl: [7, 2], cbm: [7, 5], commodore: [7, 5],
  lshift: [1, 7], rshift: [6, 4], home: [6, 3], clr: [6, 3],
  // cursor keys (C64 has DOWN + RIGHT; UP/LEFT are the shifted forms - use
  // shift+down / shift+right for those)
  "crsr-down": [0, 7], "crsr-right": [0, 2], down: [0, 7], right: [0, 2],
  // digits
  "0": [4, 3], "1": [7, 0], "2": [7, 3], "3": [1, 0], "4": [1, 3],
  "5": [2, 0], "6": [2, 3], "7": [3, 0], "8": [3, 3], "9": [4, 0],
  // letters
  a: [1, 2], b: [3, 4], c: [2, 4], d: [2, 2], e: [1, 6], f: [2, 5],
  g: [3, 2], h: [3, 5], i: [4, 1], j: [4, 2], k: [4, 5], l: [5, 2],
  m: [4, 4], n: [4, 7], o: [4, 6], p: [5, 1], q: [7, 6], r: [2, 1],
  s: [1, 5], t: [2, 6], u: [3, 6], v: [3, 7], w: [1, 1], x: [2, 7],
  y: [3, 1], z: [1, 4],
};

export class LibretroHost {
  /**
   * @param {Object} [opts]
   * @param {string} [opts.systemDir] absolute path the core can ask about
   * @param {string} [opts.saveDir] absolute path the core can ask about
   * @param {(level: number, msg: string) => void} [opts.log]
   */
  constructor(opts = {}) {
    /** @type {any | null} */
    this.mod = null;
    // The host-disk system dir (BIOS / machine configs). Mirrored into the wasm
    // FS on first loadMedia for cores that fopen() from it (blueMSX C-BIOS).
    this.systemDir = opts.systemDir ?? null;
    this._systemDirMounted = false;
    // Default system/save dirs start as VIRTUAL placeholders. MEMFS cores only
    // ever see these strings inside the wasm FS, so any string works; only
    // NODERAWFS cores dereference them on the real disk. loadCore upgrades the
    // placeholders to a real temp dir when the Node adapter is available -
    // lazily, because a browser has no tmpdir (and never runs NODERAWFS cores).
    this._defaultDirs = !opts.systemDir || !opts.saveDir;
    this.state = newCallbackState({
      systemDir: opts.systemDir ?? "/romdev-system",
      saveDir: opts.saveDir ?? "/romdev-save",
    });
    // The core's error-level log lines (RETRO_LOG_ERROR) are also kept, so a
    // load the core refuses can say why in the core's own words (a missing
    // firmware file, named by the core).
    const userLog = opts.log;
    this._coreErrors = [];
    this.log = (level, msg) => {
      if (level >= 3 && typeof msg === "string" && msg.trim()) {
        this._coreErrors.push(msg.trim());
        if (this._coreErrors.length > 8) this._coreErrors.shift();
      }
      if (userLog) userLog(level, msg);
    };
    this.status = {
      platform: null,
      corePath: null,
      mediaPath: null,
      mediaKind: null,
      loaded: false,
      paused: false,
      frameCount: 0,
      fbWidth: 0,
      fbHeight: 0,
    };
    /** @type {Map<string, Uint8Array>} */
    this.namedStates = new Map();
  }

  /**
   * Load a libretro core module. Registers callbacks then runs retro_init.
   * @param {string} jsPath
   * @param {string} [wasmPath]
   * @param {Object} [opts]
   * @param {boolean} [opts.hwRender] this core HW-renders (GL) - n64/ps1. Loads the
   *   native GL stack and creates a headless context BEFORE the core boots
   *   (GL calls happen during init/load). The 14 software cores omit this.
   */
  /** Infer the platform from a core's js filename stem (e.g.
   *  ".../parallel_n64_libretro.js" → "n64"), so loadCore can pre-seed that
   *  platform's option overrides without the caller threading the platform
   *  through. Covers the cores whose boot-time renderer choice depends on an
   *  option; returns null otherwise (the overrides are then a no-op anyway). */
  _platformForCore(jsPath) {
    const stem = (jsPath.split("/").pop() || "").replace(/_libretro\.js$/, "");
    return CORE_STEM_TO_PLATFORM[stem] ?? null;
  }

  /**
   * Load a libretro core module. Registers callbacks then runs retro_init.
   * Two call shapes:
   *   loadCore(jsPath, wasmPath?, opts?)          - Node: glue + wasm off disk
   *   loadCore({ factory, wasmBinary, ...opts })  - isomorphic: the caller
   *     supplies the glue's default export + wasm bytes; no disk touched.
   * opts.io: false disables the Node adapter even under Node (forces the
   * pure bytes-only contract - what a browser bundle gets).
   *
   * Same contract as loadMedia: resolves `undefined` on success and THROWS on
   * failure, so `if (!await host.loadCore(...))` treats every success as a
   * failure. Use try/catch.
   *
   * @returns {Promise<void>} resolves (undefined) on success; THROWS on failure
   */
  async loadCore(jsPath, wasmPath, opts = {}) {
    if (this.mod) throw new Error("core already loaded; create a new host");
    let factory = null, wasmBinary = null;
    if (jsPath && typeof jsPath === "object") {
      const a = jsPath;
      factory = a.factory ?? null;
      wasmBinary = a.wasmBinary ?? null;
      wasmPath = a.wasmPath;
      opts = a;
      jsPath = a.jsPath;
    }

    // The Node I/O adapter, loaded lazily and exactly once. Absent (browser
    // bundle, or opts.io === false), every path-based branch below refuses
    // with a pointer to its bytes-based equivalent instead of crashing.
    if (this._io === undefined) {
      this._io = (opts.io !== false && opts.io !== null && isNodeEnv())
        ? await import("./io-node.js")
        : null;
    }
    // screenshot() is sync, so the PNG encoder must be preloaded. Best-effort:
    // where framebuffer-png can't load (a browser bundle without a pngjs
    // shim), screenshot() explains itself and the typed-array surface
    // (getFramebuffer / screenshotRgba) still works.
    if (this._png === undefined) {
      this._png = await import("./framebuffer-png.js").then((m) => m, () => null);
    }
    // Upgrade the constructor's virtual dir placeholders to a real temp dir
    // under Node (NODERAWFS cores hand these strings to the real fs).
    if (this._defaultDirs && this._io) {
      const tmp = this._io.makeTmpDir();
      if (this.state.systemDir === "/romdev-system") this.state.systemDir = tmp;
      if (this.state.saveDir === "/romdev-save") this.state.saveDir = tmp;
      this._defaultDirs = false;
    }

    // Proxied (multi-threaded) cores - e.g. PPSSPP/PSP - run on a dedicated "app thread" so the
    // JS main thread never blocks while the core's worker threads proxy back to it (which would
    // deadlock the synchronous frame-stepping). They own the ENTIRE GL stack on the app thread
    // (native-gles + webgl-node loaded + context created + readback all there). The registry
    // marks them; the single-threaded GL cores keep the main-thread GL path below.
    this._proxied = !!opts.proxied;
    this.state.proxied = this._proxied;
    // NODERAWFS cores (flycast): the WASM FS is Node's real fs, so the core fopens the
    // disc image straight off disk - loadMedia must pass the REAL path and NOT slurp
    // the (up to ~1GB) file into the WASM heap. See loadMedia.
    this._noderawfs = !!opts.noderawfs;

    let glCanvas = null;
    if (opts.hwRender && !this._proxied) {
      // Set up the HW-render path: LibretroGL owns the FBO/readback; a webgl-node
      // mock canvas backs the minified core's GLctx. Both pull the OPTIONAL native
      // GL deps lazily (clear install hint if absent).
      const { LibretroGL } = await import("./LibretroGL.js");
      const { loadWebGl2Context } = await import("./glOptionalDep.js");
      this.hwRender = new LibretroGL();
      await this.hwRender.ensureGl();
      const createWebGL2Context = await loadWebGl2Context();
      const { canvas, ctxId } = createWebGL2Context(640, 480);
      // Pin the core to the context webgl-node just created: every
      // makeCurrent/resize/destroy in LibretroGL binds this handle.
      this.hwRender.ctxId = typeof ctxId === 'number' ? ctxId : 0;
      // Skip Emscripten's Safari WebGL2 workaround (breaks instanceof) by
      // pre-setting the flag it checks.
      canvas.getContextSafariWebGL2Fixed = canvas.getContext;
      glCanvas = canvas;
      this._glContextCreated = true;
      // The env callback routes SET_HW_RENDER to this handler.
      this.state.hwRender = this.hwRender;
    }

    if (this._proxied && opts.hwRender) this._io?.prepareProxiedGL?.();
    const mod = await loadLibretroCore({ jsPath, wasmPath, factory, wasmBinary, glCanvas });
    this.mod = mod;

    // AUTO-DETECT NODERAWFS regardless of the caller's opt. A NODERAWFS build replaces
    // the in-RAM MEMFS with Node's real fs, so `FS.writeFile("/rom.elf", ...)` would target
    // the REAL root path (EACCES → WASM abort). loadMedia must know this even when a
    // caller (a test, runSource) didn't pass the flag - and the build STILL registers
    // FS.filesystems, so that's not a tell. The reliable probe: write to a real temp path
    // via FS and check whether it actually lands on the host disk. (NODERAWFS builds
    // only exist under Node - without the adapter the probe is definitionally false.)
    if (!this._noderawfs && mod.FS && this._io) {
      this._noderawfs = this._io.probeNoderawfs(mod.FS);
    }

    if (this._proxied) {
      // Spawn the app thread, then build the whole GL stack on it (native-gles + webgl-node +
      // the Emscripten GL context). 480x272 is PSP native; the readback crops per-frame.
      if (typeof mod._romdev_proxy_init !== "function") {
        this.dispose();
        throw new Error("core marked proxied but missing _romdev_proxy_init export");
      }
      mod._romdev_proxy_init();
      // Confirm the app thread's event loop is actually SERVICING its proxy queue before driving
      // it - app_ready is set by a proxied ping (ping_on_app), which only runs once the queue is
      // live. Setting it eagerly would race: a proxied call issued before the loop pumps would sit
      // unprocessed and a proxy_sync would hang main. Pump + yield so the async ping is delivered.
      mod._romdev_app_ping();
      await this._waitForProxy("app startup", () => mod._romdev_app_ready() === 1);
      if (opts.hwRender) {
        // Async GL setup: the app thread imports native-gles/webgl-node + creates the context,
        // which needs the main JS event loop. So kick it async + poll while yielding (a blocking
        // proxy_sync would freeze the event loop the import() depends on → deadlock).
        mod._romdev_proxied_gl_setup_start(480, 272);
        await this._waitForProxy("GL initialization", () => mod._romdev_gl_setup_phase() === 2, false);
        if (mod._romdev_gl_setup_result() !== 1) {
          this.dispose();
          throw new Error("proxied GL setup failed on the app thread");
        }
      }
    }

    // Canvas HW-render cores (non-proxied): initialize the Emscripten GL context so `GLctx` is
    // set BEFORE any GL call (the core's context_reset / first getParameter). Must
    // run before _retro_init.
    if (glCanvas && mod.GL) {
      {
        const handle = mod.GL.createContext(glCanvas, { majorVersion: 2 });
        if (handle > 0) mod.GL.makeContextCurrent(handle);
      }
    }

    if (this._proxied) {
      // Proxied cores: install the JS callback impls on Module (the C trampolines proxy each
      // callback from the app thread back to main to run these). Register the trampolines on
      // MAIN - they're plain C function pointers the app thread can call, and retro_init/
      // pthread_create must run on main (Worker allocation proxies to main; it'd deadlock if
      // main were blocked proxying init to the app thread). Only load_game/run proxy to app.
      const { registerProxiedCallbacks } = await import("./callbacks.js");
      registerProxiedCallbacks({ mod, state: this.state, log: this.log });
      mod._romdev_register_callbacks();
    } else {
      registerCallbacks({ mod, state: this.state, log: this.log });
    }

    // Pre-seed per-platform core-option overrides BEFORE _retro_init. The core
    // registers its variables (SET_VARIABLES) during retro_init and decides its
    // renderer THEN - e.g. parallel_n64 reads `parallel-n64-gfxplugin` to pick
    // glide64 (GL/HW-render) vs angrylion (software). Seeding the override here
    // (not in loadMedia, which is too late) makes the SET_VARIABLES handler keep
    // our value instead of the core's default, so HW render engages from boot.
    const platform = opts.platform ?? this._platformForCore(jsPath ?? "");
    if (platform) {
      const overrides = PLATFORM_CORE_OPTIONS[platform];
      if (overrides) {
        for (const [key, value] of Object.entries(overrides)) {
          this.state.coreVariables.set(key, { value });
        }
        this.state.variablesUpdated = true;
      }
    }

    // retro_init runs on MAIN even for proxied cores (it spawns the threadManager workers via
    // pthread_create, which needs the main thread free - not blocked proxying init to app).
    // EXCEPT proxied cores defer it to loadMedia: PPSSPP's retro_init touches the system dir
    // (fonts/flash0), which for proxied cores is only mirrored into the virtual FS during
    // loadMedia - calling retro_init before the mount makes the loader hang on missing assets.
    if (!this._proxied) mod._retro_init();
    else this._retroInitPending = true;
    this.status.corePath = jsPath ?? "<factory>";
  }

  /**
   * Load media (ROM, disk, tape, program). Reads the file from disk,
   * writes a copy into Emscripten's virtual FS so cores that `fopen` the path
   * can find it, and calls `retro_load_game` with a populated `retro_game_info`.
   *
   * `retro_game_info` layout on wasm32:
   *   offset 0:  const char *path  (4 bytes)
   *   offset 4:  const void *data  (4 bytes)
   *   offset 8:  size_t size       (4 bytes)
   *   offset 12: const char *meta  (4 bytes)
   *
   * FAILURE IS A THROW, NOT A FALSY RETURN. This resolves `undefined` on
   * success, so the natural-looking
   *
   *     const ok = await host.loadMedia(path);
   *     if (!ok) { ... treat as a boot failure ... }
   *
   * reports EVERY successfully loaded ROM as a failure. In a corpus sweep that
   * reads as "0 ROMs booted" with no error anywhere -- it looks like a broken
   * environment rather than an API-shape mismatch (cost: one 816-ROM MSX run).
   * Wrap the call in try/catch, or check `host.status.mediaPath` after it.
   *
   * The return shape is deliberate and NOT changed here: callers already rely
   * on it, and a load that half-worked should raise, not return a boolean
   * nobody checks.
   *
   * @param {import("./types.js").LoadMediaArgs} args
   * @returns {Promise<void>} resolves (undefined) on success; THROWS on failure
   */
  async loadMedia(args) {
    const mod = this._needMod();
    const { platform } = args;
    // Allow the systemDir to be supplied per-load (not just via the constructor) - proxied cores
    // (PSP) need it to mirror BIOS/font assets into the virtual FS, and callers commonly pass
    // it to loadMedia rather than at construction.
    if (args.systemDir && !this.systemDir) this.systemDir = args.systemDir;
    // Derive the kind from the file/virtual extension when the caller didn't say
    // - so a C64 .d64 reports mediaKind:"disk" (writable save target) vs a .prg
    // "program". For an in-memory load, the virtualName carries the ext.
    const kindExt = extnameOf(args.path || args.virtualName || "");
    const mediaKind = args.mediaKind ?? defaultMediaKind(platform, kindExt);

    // Apply per-platform core option defaults BEFORE retro_load_game.
    // Most cores work with their option defaults; a few need explicit
    // overrides for headless use (none today, but the hook stays wired).
    const overrides = PLATFORM_CORE_OPTIONS[platform];
    if (overrides) {
      for (const [key, value] of Object.entries(overrides)) {
        this.state.coreVariables.set(key, { value });
      }
      // Cores poll GET_VARIABLE_UPDATE to know when to re-read options.
      this.state.variablesUpdated = true;
    }

    // Caller-supplied core options override the platform defaults. This is
    // how a session asks for core-specific rendering behaviour (e.g.
    // snes9x's snes9x_layer_3=disabled so an Active Bezel can own a layer).
    // Applied after PLATFORM_CORE_OPTIONS so an explicit caller wins.
    if (args.coreOptions) {
      for (const [key, value] of Object.entries(args.coreOptions)) {
        this.state.coreVariables.set(key, { value: String(value) });
      }
      this.state.variablesUpdated = true;
    }

    // Some cores fopen() BIOS / machine-config files from the system directory
    // (e.g. blueMSX reads `<systemDir>/Machines/<name>/cbios_*.rom`). When the
    // caller didn't pass a systemDir, resolve the platform's bundled BIOS tree
    // (romdev-core-bluemsx ships the open C-BIOS machines) so MSX "just works".
    if (!this.systemDir && this._io) {
      const entry = PLATFORM_SYSTEM_DIR[platform];
      const bundled = entry ? this._io.resolveBundledDir(entry.pkg, "bios") : null;
      if (bundled) this.systemDir = bundled;
    }

    // Root-level ROM images (VICE/C64). These land at "/" rather than /system,
    // and they are REQUIRED - the core traps on a raw wasm memory fault rather
    // than reporting a missing file, so a clear error here is the difference
    // between "supply your ROMs" and an unexplained crash.
    const romEntry = PLATFORM_ROOT_ROMS[platform];
    if (romEntry && mod.FS && this._io) {
      const override = romEntry.envOverride ? process.env[romEntry.envOverride] : null;
      const dir = override || this._io.resolveBundledDir(romEntry.pkg, romEntry.subdir);
      if (!dir) {
        throw new Error(
          `${platform}: no ROM images found. romdev ships this core without the machine's original ROMs; `
          + `the ${romEntry.pkg} package normally provides a free replacement set. Reinstall it, or set `
          + `${romEntry.envOverride} to a directory holding your own ROM files.`,
        );
      }
      try {
        // Only the ROM images: the dir also holds a README and licence files,
        // which have no business in the emulated machine's filesystem.
        this._io.mirrorDirToFS(mod.FS, dir, "", (name) => name.endsWith(".bin"));
      } catch (e) {
        throw new Error(`${platform}: failed to install ROM images from ${dir}: ${e.message}`);
      }
    }

    // In-memory system tree - the isomorphic alternative to a host-disk
    // systemDir: { "Machines/x/y.rom": bytes } written into the wasm FS at
    // /system. A browser consumer fetches its BIOS tree and passes it here.
    if (args.systemFiles && !this._systemDirMounted && mod.FS && !this._proxied) {
      const FS_SYS = "/system";
      writeFsTree(mod.FS, FS_SYS, args.systemFiles);
      if (this.state) this.state.systemDir = FS_SYS;
      this._systemDirMounted = true;
    }

    // The emscripten FS is virtual, so the host-disk systemDir isn't visible to
    // the core's fopen unless we mirror it INTO the wasm FS. Do that once per
    // host, and point the core's GET_SYSTEM_DIRECTORY at the in-FS path.
    if (this.systemDir && !this._systemDirMounted && mod.FS) {
      try {
        const FS_SYS = "/system";
        if (!this._io) {
          throw new Error("systemDir is a host-disk path but this host has no Node I/O - pass systemFiles ({relPath: bytes}) instead");
        }
        if (this._proxied) {
          this._io.mirrorDirToAppFS(mod, this.systemDir, FS_SYS);
        } else {
          this._io.mirrorDirToFS(mod.FS, this.systemDir, FS_SYS);
        }
        // Redirect the core's reported system dir to the in-FS copy.
        if (this.state) this.state.systemDir = FS_SYS;
        this._systemDirMounted = true;
      } catch (e) {
        if (this.log) this.log(3, `system dir mirror failed: ${e.message}`);
      }
    }

    let data, mediaPath, ext;
    if (args.bytes) {
      // In-memory load - no disk involved.
      data = args.bytes instanceof Uint8Array ? args.bytes : new Uint8Array(args.bytes);
      // Round 26 fix: when the caller doesn't pass a virtualName, default
      // the virtual filename's EXTENSION to one the core uses to
      // distinguish platforms it multiplexes. genesis_plus_gx shares one
      // .wasm across SMS/GG/Genesis and dispatches off the extension -
      // without `.gg` the core treats a GG ROM as SMS, silently. Same
      // shape for any shared-core platform.
      const defaultExt = PLATFORM_VIRTUAL_EXT[platform] ?? "";
      mediaPath = args.virtualName ?? ("/rom" + defaultExt);
      ext = extnameOf(mediaPath);
      // Synthesize a stable status path that still encodes the platform
      // when the user didn't supply a name (helpful in logs).
      if (!args.virtualName) mediaPath = "<memory" + defaultExt + ">";
    } else if (args.path) {
      mediaPath = args.path;
      ext = extnameOf(mediaPath);
      // NODERAWFS cores (flycast) fopen the disc straight off Node's real fs - DON'T
      // read the (up-to-~1GB) image into a JS buffer; libchdr seeks the sectors it
      // needs on demand. `data` stays null; the real path is passed below. This ONLY
      // applies to a real disk PATH - an in-memory `bytes` load (a freshly-built ELF in
      // the tests/runSource) has no file to fopen, so it still mirrors into the FS below.
      if (!this._noderawfs) {
        if (!this._io) {
          throw new Error("loadMedia({path}) needs the Node I/O adapter - in a browser, read the file yourself and pass loadMedia({bytes})");
        }
        data = await this._io.readFileBytes(mediaPath);
      }
    } else {
      throw new Error("loadMedia requires either `path` or `bytes`");
    }
    // NODERAWFS: the WASM FS IS Node's real fs, so a `mod.FS.writeFile("/rom.elf", ...)`
    // would try to write the REAL root path `/rom.elf` (EACCES → WASM abort). For an
    // in-memory `bytes` load on a NODERAWFS core (a freshly-built ELF in the tests /
    // runSource), spill the bytes to a REAL temp file and load THAT path - the core
    // fopens it off disk like any other media.
    if (this._noderawfs && data != null) {
      // NODERAWFS implies Node (the probe requires this._io), so the adapter is here.
      const tmpFile = this._io.writeNoderawfsTmp(data, ext);
      this._noderawfsTmp = tmpFile; // remembered so unloadMedia can clean it up
      mediaPath = tmpFile;
      data = null; // now streamed from the temp path, not the heap
    }
    // Stream-from-disk is valid for a NODERAWFS core once data is null (a real path OR
    // the temp file we just wrote). A non-NODERAWFS core always mirrors into the FS.
    const streamFromDisk = this._noderawfs && data == null;
    const vfsPath = "/rom" + ext;
    // Mirror the bytes into the (in-RAM) MEMFS for normal cores. NODERAWFS skips this -
    // it streams from the real path (mediaPath) instead.
    // A proxied full-path core opens files through the main thread's MEMFS.
    // Keeping a second disc-sized allocation in wasm can exhaust wasm32 before boot.
    let pathOnly = false;
    if (this._proxied && !streamFromDisk && mod.FS && mod._retro_get_system_info) {
      const sys = mod._malloc(16);
      try {
        mod._retro_get_system_info(sys);
        pathOnly = !!mod.HEAPU8[sys + 12]; // retro_system_info.need_fullpath
      } finally {
        mod._free(sys);
      }
    }
    if (pathOnly) {
      mod.FS.writeFile(vfsPath, data);
    } else if (mod.FS && !this._proxied && !streamFromDisk) {
      try {
        mod.FS.writeFile(vfsPath, data);
      } catch (e) {
        if (this.log) this.log(3, `FS.writeFile failed: ${e.message}`);
      }
    }

    // ROM data → WASM heap (the core may keep this pointer). When streaming off disk
    // there's no buffer - dataPtr stays 0 and dataLen 0; the core reads from the path.
    let dataPtr = 0;
    const dataLen = streamFromDisk || pathOnly ? 0 : data.length;
    if (!streamFromDisk && !pathOnly) {
      dataPtr = mod._malloc(data.length);
      if (!dataPtr && data.length) throw new Error("Insufficient WASM memory for media");
      mod.HEAPU8.set(data, dataPtr);
    }

    // Path string. Streaming → the REAL host path (the core fopens it). Otherwise the
    // in-FS vfs path (or the real path if the core has no FS).
    const pathStr = streamFromDisk ? mediaPath : (mod.FS ? vfsPath : mediaPath);
    const pathBytes = encodeCString(pathStr);
    const pathPtr = mod._malloc(pathBytes.length);
    mod.HEAPU8.set(pathBytes, pathPtr);

    // Use the same virtual filesystem as the system assets.
    if (this._proxied && !streamFromDisk && !pathOnly) {
      mod._romdev_app_fs_write(pathPtr, dataPtr, dataLen);
    }

    // retro_game_info struct (16 bytes on wasm32).
    const infoPtr = mod._malloc(16);
    mod.setValue(infoPtr + 0, pathPtr, "i32");
    mod.setValue(infoPtr + 4, dataPtr, "i32");      // 0 for NODERAWFS (core reads the path)
    mod.setValue(infoPtr + 8, dataLen, "i32");      // 0 for NODERAWFS
    mod.setValue(infoPtr + 12, 0, "i32"); // meta = null

    // Proxied cores: run retro_load_game on the app thread ASYNCHRONOUSLY (it creates the GL
    // context + spawns the core's worker threads there). We kick it async then poll the done
    // flag while YIELDING to the JS event loop - the event loop must keep turning so emscripten
    // can service the app-thread's pooled-Worker grabs / postMessage wakeups. A blocking call
    // would freeze the event loop → the core's threads can't be scheduled → deadlock.
    this._coreErrors.length = 0;
    let ok;
    if (this._proxied) {
      // Deferred retro_init (see loadCore): now that the system dir is mirrored into the virtual
      // FS, the core can init (fonts/flash0 present) without hanging.
      if (this._retroInitPending) {
        mod._retro_init();
        this._retroInitPending = false;
      }
      mod._romdev_proxied_load_game_start(infoPtr);
      await this._waitForProxy("game load", () => mod._romdev_proxied_load_state() !== 0);
      ok = mod._romdev_proxied_load_state() === 1;
      // Create PPSSPP's draw context on its GL thread only after a successful boot.
      if (ok && this.state.proxiedContextResetPtr) {
        mod._romdev_proxied_fire_context_reset(this.state.proxiedContextResetPtr);
      }
    } else {
      ok = this._withClock(() => mod._retro_load_game(infoPtr));
    }

    // Free the struct itself. Don't free pathPtr or dataPtr - the core may
    // retain pointers into them for the life of the loaded game.
    mod._free(infoPtr);

    if (!ok) {
      if (this._proxied) {
        const error = mod._romdev_boot_error?.();
        if (error) this._coreErrors.push("romdev: " + mod.UTF8ToString(error));
        this.dispose();
      }
      // This is the failure path for EVERY bad/wrong-platform/corrupt/
      // unsupported-mapper image - the most common loadMedia failure. The core
      // returns a bare false, so name the likely causes + the exact checks
      // rather than leaving the agent with "failed".
      throw new Error(
        `The '${platform}' core REFUSED this ${mediaKind || "media"} ` +
        `(${data ? data.length + " bytes" : "streamed from disk"}${ext ? `, ${ext}` : ""}, path ${mediaPath}). ` +
        `retro_load_game returned false - the bytes reached the core but it would not accept them. ` +
        // the core's own reason, when it logged one (e.g. a firmware file it needs, by name)
        (this._coreErrors.some((m) => m.startsWith("romdev:"))
          ? `The core said: ${this._coreErrors.filter((m) => m.startsWith("romdev:")).join(" ")} `
          : "") +
        `Common causes: (1) wrong platform for this file (a GB ROM loaded as 'nes', etc.) - ` +
        `confirm the platform matches the file; (2) a corrupt or TRUNCATED image - re-check the byte length; ` +
        `(3) an unsupported mapper/board or a missing/!bad header. ` +
        `Inspect the file with cart({op:'identify'}) to see what platform/mapper it really is, ` +
        `then load with the matching platform.`,
      );
    }

    this.status.platform = platform;
    this.status.mediaPath = mediaPath;
    this.status.mediaKind = mediaKind;
    this.status.loaded = true;
    this.status.frameCount = 0;

    // Cache enough to re-load this exact media for a true power-cycle
    // (reset({hard:true})). `retro_reset` is only a console RESET-button reset -
    // it does NOT clear work RAM on most cores, so boot-seeded state persists.
    // Stash the raw bytes (a copy, so a later free of the caller's buffer can't
    // corrupt it) + the load descriptor; hardReset() replays loadMedia with it.
    // NODERAWFS streamed from disk - there's no buffer to stash; replay from the path.
    this._loadArgs = {
      ...(data ? { bytes: data instanceof Uint8Array ? data.slice() : new Uint8Array(data) }
               : { path: mediaPath }),
      platform,
      mediaKind,
      virtualName: args.virtualName,
    };

    // Read system_av_info to seed framebuffer dimensions.
    // struct retro_system_av_info {
    //   struct retro_game_geometry {
    //     unsigned base_width;    // +0
    //     unsigned base_height;   // +4
    //     unsigned max_width;     // +8
    //     unsigned max_height;    // +12
    //     float aspect_ratio;     // +16
    //   };                        // 20 bytes
    //   /* 4 bytes pad to align double */
    //   struct retro_system_timing {
    //     double fps;             // +24
    //     double sample_rate;     // +32
    //   };
    // };
    const avInfoPtr = mod._malloc(64);
    // Proxied cores keep core state on the app thread; retro_get_system_av_info reads it, so it
    // must run there (a direct main-thread call reads garbage / can wedge). Proxy it.
    if (this._proxied) mod._romdev_proxied_av_info(avInfoPtr);
    else mod._retro_get_system_av_info(avInfoPtr);
    this.status.fbWidth = mod.getValue(avInfoPtr + 0, "i32");
    this.status.fbHeight = mod.getValue(avInfoPtr + 4, "i32");
    // aspect_ratio (+16) is the intended DISPLAY aspect (what a CRT would
    // show). Cores often report a non-square value here because the
    // framebuffer doesn't have square pixels - e.g. Atari 2600 ships a
    // 160×210 buffer but the TV showed it ~4:3, SNES ships 256×224 but
    // the CRT stretched it to ~8:7. Falls back to fb shape for cores that
    // report 0 (meaning "pixels are square, just use base_width/height").
    const reportedAspect = mod.getValue(avInfoPtr + 16, "float");
    this.status.displayAspect = reportedAspect > 0
      ? reportedAspect
      : this.status.fbWidth / this.status.fbHeight;
    // timing.fps is at offset +24 (double) - the core's NATIVE refresh rate. Most
    // are ~60, but some games/cores run 50 (PAL) or ~30 (e.g. some DC discs on
    // flycast). The playtest window paces its tick to THIS, not a hardcoded 60, so a
    // 30fps title isn't double-ticked (which wasted half the budget + glitched on the
    // heavy interpreter-only DC core). 0/garbage → fall back to 60.
    const reportedFps = mod.getValue(avInfoPtr + 24, "double");
    this.status.coreFps = (reportedFps >= 1 && reportedFps <= 120) ? reportedFps : 60;
    // timing.sample_rate is at offset +32 (double).
    this.status.audioSampleRate = mod.getValue(avInfoPtr + 32, "double");
    // max_width/max_height (+8/+12) bound the FBO for HW-render cores (the core may
    // render larger than base, e.g. N64 hi-res or PS1 internal upscale).
    const maxW = mod.getValue(avInfoPtr + 8, "i32") || this.status.fbWidth;
    const maxH = mod.getValue(avInfoPtr + 12, "i32") || this.status.fbHeight;
    mod._free(avInfoPtr);

    // HW render: now that AV info is known, create the FBO the core renders into.
    // createContext() also fires the core's context_reset (via dynCall) so it
    // (re)builds its GL resources. The EGL context was already created in loadCore.
    if (this.hwRender?.active) {
      this.hwRender.createContext(maxW, maxH, this._glContextCreated);
    }

    // Configure controller port 0 as joypad (some cores default to NONE). Proxied cores touch
    // core state on the app thread, so proxy it there.
    if (this._proxied) {
      mod._romdev_proxied_set_controller(0, RETRO_DEVICE_JOYPAD);
      mod._romdev_proxied_set_controller(1, RETRO_DEVICE_JOYPAD);
    } else {
      mod._retro_set_controller_port_device(0, RETRO_DEVICE_JOYPAD);
      // Port 1 too - needed for 2P. The C64/VICE 2P path (two live control ports)
      // only reads RetroPad port 1 when it's registered as a joypad device.
      mod._retro_set_controller_port_device(1, RETRO_DEVICE_JOYPAD);
    }

    // ---- Settle the framebuffer to the ROM's chosen geometry ----
    //
    // av_info above gives the core's GEOMETRIC DEFAULT for the
    // platform, NOT the dimensions the ROM ends up rendering. Most
    // cores ship a power-on default that the ROM overrides during
    // its own VDP/PPU init in the first few frames. Examples:
    //   - genesis_plus_gx defaults to 256×192 (H32, no border) but
    //     most Genesis games switch to 320×224 (H40) in their first
    //     init frame.
    //   - snes9x defaults to 256×224 but games select 256×239 or
    //     512×448 (interlaced) based on PPU regs the ROM sets up.
    //
    // Callers expect fbWidth/Height after loadMedia to reflect "what
    // screenshot will show me". Step a small number of frames here so
    // the caller sees the ROM-chosen
    // geometry, not the pre-init default.
    //
    // 8 frames is generous - Genesis games typically settle their
    // VDP in 1-3 frames; SNES in 1; NES in 1-2. The cost is ~5-30 ms
    // on loadMedia, paid once. Skip when loaded paused (caller is
    // already in control).
    // Proxied cores (PSP) drive frames through the async run path (run_start + poll); the
    // synchronous settle loop below uses the blocking sync run, so skip it. PSP geometry is the
    // fixed 480×272 av_info already read, so there's no pre-init default to settle past.
    // A caller that must observe the settle frames themselves (the
    // instruction differ traces power-on) arms its hooks here.
    if (typeof args.beforeSettle === "function") args.beforeSettle(this);
    if (!this.status.paused && !this._proxied) {
      // Settle frames are core warm-up, not agent-visible gameplay
      // frames - don't increment frameCount. From the agent's POV the
      // first stepFrames(N) should advance the count by exactly N.
      //
      // Strategy: step until the core emits its FIRST video_refresh
      // (proven ROM-rendered geometry - pre-init av_info values are
      // useless), THEN step a few more to let any same-frame mode-switch
      // settle (e.g. Genesis ROMs that fire video_refresh in 256×192
      // mode then immediately switch to 320×224 on the next frame).
      //
      // Cap aggressively - 64 frames is just over 1 second on a 60Hz
      // platform and we don't want a pathological ROM blocking
      // loadMedia indefinitely.
      const MAX_SETTLE = 64;
      const FRAMES_AFTER_FIRST_REFRESH = 4;
      const beforeRefreshSnapshot = this.state.lastFrame;
      let stepped = 0;
      let firstRefreshAt = -1;
      while (stepped < MAX_SETTLE) {
        this._runCore();
        this._afterRun();
        stepped++;
        if (firstRefreshAt < 0 && this.state.lastFrame && this.state.lastFrame !== beforeRefreshSnapshot) {
          firstRefreshAt = stepped;
        }
        if (firstRefreshAt > 0 && stepped >= firstRefreshAt + FRAMES_AFTER_FIRST_REFRESH) break;
      }
      if (this.state.lastFrame) {
        this.status.fbWidth = this.state.lastFrame.width;
        this.status.fbHeight = this.state.lastFrame.height;
      }
      // Diagnostic: surface what happened in case agents want to know
      // why loadMedia took longer than expected.
      this.status.settleFramesUsed = stepped;
      this.status.settleFirstRefreshAt = firstRefreshAt;
    }
  }

  // A failed pthread import may never publish a completion flag. Yield to
  // Node between polls, and release the worker pool on timeout or failure.
  async _waitForProxy(stage, ready, pump = true, timeoutMs = 30000) {
    const mod = this.mod;
    const deadline = performance.now() + timeoutMs;
    try {
      while (!ready()) {
        if (this.mod !== mod) throw new Error("Proxied core disposed during " + stage);
        if (performance.now() >= deadline) throw new Error("Proxied core timed out during " + stage);
        if (pump) mod._romdev_pump_main_queue();
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    } catch (error) {
      if (this.mod === mod) this.dispose();
      throw error;
    }
  }

  unloadMedia() {
    const mod = this._needMod();
    if (this.status.loaded) {
      if (this._proxied) mod._romdev_proxied_unload();
      else mod._retro_unload_game();
      this.status.loaded = false;
      this.status.platform = null;
      this.status.mediaPath = null;
      this.status.mediaKind = null;
      this.status.frameCount = 0;
    }
  }

  /**
   * Release the CORE, not just the game. `unloadMedia()` frees the ROM but
   * leaves the Emscripten module - and therefore its entire WASM linear
   * memory - resident, because a host is normally reused for the next load.
   * A host that is being thrown away must drop the module too, or the memory
   * never returns to the OS: WASM memory is only reclaimed when the instance
   * itself becomes garbage.
   *
   * This is what makes host eviction actually reclaim anything. Without it a
   * long-lived server accumulates one full core heap per host it has ever
   * created, which reached about 5.4 GB RSS (300-500 GB of mapped address
   * space) under one client running a test suite that loads 20+ carts.
   *
   * Ordering matters: unload the game, then `retro_deinit` so the core frees
   * its own allocations while its heap is still valid, then drop every
   * reference we hold into that heap (callback state closes over typed-array
   * views; a retained view pins the whole ArrayBuffer). Safe to call twice and
   * on a host that never loaded. Never throws - teardown runs on paths that
   * are already unwinding.
   */
  dispose() {
    const mod = this.mod;
    if (mod) {
      if (this._proxied) {
        // A dead app thread cannot answer synchronous unload requests. Stop
        // the entire pool on eviction to release its shared heap even then.
        try { mod.PThread?.terminateAllThreads?.(); } catch { /* best effort */ }
      } else {
        try { if (this.status.loaded) mod._retro_unload_game(); } catch { /* ignore */ }
        try { mod._retro_deinit?.(); } catch { /* ignore */ }
      }
    }
    this.status.loaded = false;
    this.status.platform = null;
    this.status.corePath = null;
    this.status.mediaPath = null;
    this.status.mediaKind = null;
    this.status.frameCount = 0;
    // Drop everything that can hold a view into the core's memory. `state` is
    // the big one: the callback layer keeps lastFrame/audio buffers that are
    // subarrays of the module heap.
    if (this.state) {
      this.state.lastFrame = null;
      // audioRing holds Int16Array views pushed per frame; a single retained
      // entry pins the module's whole ArrayBuffer.
      if (Array.isArray(this.state.audioRing)) this.state.audioRing.length = 0;
    }
    this.beforeFrame = null;
    // DESTROY the HW-render context, not just the reference. An EGL context
    // is a native resource: nulling the JS handle leaks the whole context --
    // its FBO, and every texture/buffer the core ever allocated in it. This
    // was never called anywhere, so every discarded 3D-core host (N64 / PS1 /
    // Dreamcast) leaked its full context for as long as those cores have
    // existed. Same class as the wasmcart GL-object leak, one layer down:
    // there, objects leaked into a shared context; here, whole owned contexts
    // leaked because ownership was dropped without teardown.
    if (this.hwRender) { try { this.hwRender.destroy(); } catch { /* ignore */ } }
    this.hwRender = null;
    this._glContextCreated = false;
    this.mod = null;
    this._noderawfsTmp = null;
  }

  /**
   * Run N frames as fast as possible (no pacing - agent loop, not playback).
   * @param {number} n
   * @returns {number} frames actually run
   */
  stepFrames(n) {
    this._needMod();
    this._needMedia();
    if (this.status.paused) return 0;
    for (let i = 0; i < n; i++) {
      this._runCore();
      this._afterRun();
      this.status.frameCount++;
    }
    if (this.state.lastFrame) {
      this.status.fbWidth = this.state.lastFrame.width;
      this.status.fbHeight = this.state.lastFrame.height;
    }
    return n;
  }

  /** Run one frame. Proxied cores route retro_run onto the app thread (so the JS main thread
   *  stays free to service the core's worker-thread proxy calls); others call directly.
   *
   *  This is THE per-frame choke point - stepFrames, _runFramesExclusive
   *  (watch/breakpoint/runUntil), and the playtest loop all funnel here - so
   *  the pre-frame contract lives here and cannot be skipped by any driver:
   *  1. One-frame input overrides from the PREVIOUS frame are cleared.
   *  2. `beforeFrame(n)` runs (the Active Bezel pre_frame path): it may
   *     write core memory and re-assert overrides for THIS frame. `n` is
   *     frameCount+1 so it names the same frame the post-step bezel tick
   *     observes (frameCount is incremented after the frame runs).
   *  A hook failure never breaks emulation: it is caught and remembered on
   *  `beforeFrameError`; the callback owner surfaces it. */
  /**
   * Pin the wall clock the core reads (Date.now, which emscripten's time()
   * and clock_gettime call: gambatte's MBC3 RTC, mGBA's GPIO RTC) to a
   * frame clock, so a verifier can give a recompiled cart the same one:
   *   baseMs + max(0, runs - startRun) * stepMs
   * where runs counts retro_run calls since the pin was set (0 while the
   * game loads), in UTC (localtime = gmtime while the core runs). baseMs
   * should be a whole second. null restores the host
   * clock. Set it before loadMedia so the load (gambatte's RTC base time)
   * sees it too.
   * @param {{baseMs: number, stepMs: number, startRun?: number|(() => number)}|null} pin
   */
  setPinnedClock(pin) {
    this._clockPin = pin ? { baseMs: pin.baseMs, stepMs: pin.stepMs, startRun: pin.startRun ?? 0, runs: 0 } : null;
  }

  /** @param {() => any} fn run with Date.now pinned (see setPinnedClock) */
  _withClock(fn) {
    const pin = this._clockPin;
    if (!pin) return fn();
    const start = typeof pin.startRun === "function" ? pin.startRun() : pin.startRun;
    const t = pin.baseMs + Math.max(0, pin.runs - start) * pin.stepMs;
    const real = Date.now;
    Date.now = () => t;
    // localtime() is emscripten's JS Date getters in the host's zone; a
    // pinned clock is UTC so the calendar a core computes (mGBA's RTC date
    // and hour) does not depend on the machine running the verification
    const env = globalThis.process?.env;
    const tz = env?.TZ;
    if (env) env.TZ = "UTC";
    try { return fn(); } finally {
      Date.now = real;
      if (env) { if (tz === undefined) delete env.TZ; else env.TZ = tz; }
    }
  }

  _runCore() {
    if (this._clockPin) this._clockPin.runs++;
    if (this.state.inputOverrides) this.state.inputOverrides.fill(null);
    if (this.beforeFrame) {
      try {
        this.beforeFrame(this.status.frameCount + 1);
      } catch (e) {
        this.beforeFrameError = e;
      }
    }
    this._withClock(() => {
      if (this._proxied) {
        this.mod._romdev_proxied_run();
        const error = this.mod._romdev_boot_error?.();
        if (error) throw new Error("Core boot failed: " + this.mod.UTF8ToString(error));
      } else this.mod._retro_run();
    });
  }

  /**
   * Override what the CORE sees for a joypad button (or the whole mask,
   * id 256) on the frame currently being shaped. Meaningful only from a
   * beforeFrame hook: _runCore clears all overrides at the top of every
   * frame, so an override set anywhere else evaporates before a core poll.
   * The physical inputPorts word is never touched - input displays and
   * humanPressing checks keep seeing the real pad.
   * @returns {boolean} accepted
   */
  setInputOverride(port, device, index, id, value) {
    void index;
    if (device !== 1) return false; // joypad only; ANALOG override is a follow-up
    const overrides = this.state.inputOverrides;
    if (!overrides || port < 0 || port >= overrides.length) return false;
    const ov = overrides[port] ?? (overrides[port] = { full: null, set: 0, clear: 0 });
    if (id === 256) {
      ov.full = value & 0xffff;
      ov.set = 0;
      ov.clear = 0;
      return true;
    }
    if (id < 0 || id > 15) return false;
    const bit = 1 << id;
    if (ov.full !== null) {
      ov.full = value ? (ov.full | bit) : (ov.full & ~bit);
      return true;
    }
    if (value) { ov.set |= bit; ov.clear &= ~bit; } else { ov.clear |= bit; ov.set &= ~bit; }
    return true;
  }

  /** Drop all pending input overrides (also done automatically per frame). */
  clearInputOverrides() {
    if (this.state.inputOverrides) this.state.inputOverrides.fill(null);
  }

  /** Post-_retro_run hook: HW-render readback. The video callback set
   *  state.hwFramePending during run; now (GL state stable) read back the FBO into
   *  state.lastFrame as an RGBA frame. No-op for the 14 software cores. */
  _afterRun() {
    if (this._proxied) {
      // Proxied cores own GL on the app thread; read the frame back THERE into a WASM buffer,
      // then copy it out here. The core reports its size via video_refresh (hwFrameW/H).
      if (this.state.hwFramePending) {
        this.state.hwFramePending = false;
        const w = this.state.hwFrameW || 480, h = this.state.hwFrameH || 272;
        const mod = this.mod;
        const n = w * h * 4;
        if (!this._pxBuf || this._pxBufN !== n) {
          if (this._pxBuf) mod._free(this._pxBuf);
          this._pxBuf = mod._malloc(n); this._pxBufN = n;
        }
        mod._romdev_proxied_readback(w, h, this._pxBuf);
        // native-gles is bottom-left origin → flip vertically into lastFrame.
        const src = mod.HEAPU8.subarray(this._pxBuf, this._pxBuf + n);
        const pixels = new Uint8Array(n);
        const rowBytes = w * 4;
        for (let y = 0; y < h; y++) {
          pixels.set(src.subarray((h - 1 - y) * rowBytes, (h - y) * rowBytes), y * rowBytes);
        }
        this.state.lastFrame = {
          width: w, height: h, pitch: rowBytes,
          format: ROMDEV_PIXEL_FORMAT_RGBA8888, pixels, rgba: true,
        };
      }
      return;
    }
    if (this.state.hwFramePending && this.hwRender?.active) {
      this.state.hwFramePending = false;
      // Crop the GL FBO to the core's reported active resolution (e.g. DC 640x480 in an
      // 853x853 FBO) so screenshots don't carry the dead viewport border.
      const frame = this.hwRender.readbackFrame(this.state.hwFrameW, this.state.hwFrameH);
      if (frame) {
        this.state.lastFrame = {
          width: frame.width, height: frame.height,
          pitch: frame.width * 4, format: ROMDEV_PIXEL_FORMAT_RGBA8888,
          pixels: frame.pixels, rgba: true,
        };
      }
    }
  }

  /** Run exactly ONE frame to refresh the framebuffer, even while paused - for a
   *  deterministic "restore → screenshot" without un-pausing (so the real-time
   *  playtest loop can't race). Advances the (monotonic) frame counter by 1.
   *  Returns the frame count after. */
  renderOneFrame() {
    this._needMod();
    this._needMedia();
    this._runCore();
    this._afterRun();
    this.status.frameCount++;
    if (this.state.lastFrame) {
      this.status.fbWidth = this.state.lastFrame.width;
      this.status.fbHeight = this.state.lastFrame.height;
    }
    return this.status.frameCount;
  }

  /** @returns {{ width: number, height: number, pitch: number, format: number, pixels: Uint8Array }} */
  getFramebuffer() {
    if (!this.state.lastFrame) throw new Error("no frame produced yet - step frames first");
    return this.state.lastFrame;
  }

  /**
   * The loaded cartridge ROM as the CPU's program space starts from, derived
   * from the bytes handed to retro_load_game (the file image, header-stripped
   * per platform). This is NOT a live core memory region - it's the loaded image
   * - but for un-banked platforms (Genesis/GB/SMS/GG: file base == CPU $000000 /
   * $0000) reading offset N here IS "what the CPU fetches at ROM address N", which
   * is exactly what you need to confirm a patch is actually running. For banked
   * platforms (NES PRG, SNES LoROM/HiROM) the file image is correct bytes but the
   * CPU sees them through a mapper, so a file offset is not a flat CPU address.
   *
   * @returns {{ bytes: Uint8Array, base: number, headerSkipped: number, mapped: boolean, platform: string, note: string }}
   */
  getCartRom() {
    if (!this._loadArgs || !this._loadArgs.bytes) {
      throw new Error("no ROM loaded - call loadMedia first");
    }
    // Shared with memory({op:'readCart', path}) so a host-backed read and a
    // file-backed read of the same cart can never disagree about header size.
    return cartImageFromBytes(this._loadArgs.bytes, this._loadArgs.platform);
  }

  /**
   * Cheap fingerprint of the current frame (FNV-1a over the pixel bytes), for
   * "did the screen change?" checks without retaining a full base64 copy. 0 if
   * no frame yet. Two identical frames hash identically; any pixel diff changes it.
   * @returns {number}
   */
  framebufferHash() {
    if (!this.state.lastFrame) return 0;
    const px = this.state.lastFrame.pixels;
    let h = 0x811c9dc5;
    // Sample stride 1 (every byte) - frames are small (≤256x240x4); the whole
    // buffer hashes in well under a frame's worth of time.
    for (let i = 0; i < px.length; i++) {
      h ^= px[i];
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; // h * 16777619 mod 2^32
    }
    return h >>> 0;
  }

  /** Returns the latest frame as a base64 PNG. Needs the PNG encoder
   *  (framebuffer-png.js, preloaded at loadCore) - where a browser bundle
   *  omits it, use getFramebuffer()/screenshotRgba() typed arrays instead. */
  screenshot() {
    if (!this._png) {
      throw new Error(
        "screenshot(): PNG encoder unavailable in this bundle (framebuffer-png.js / pngjs did not load) - " +
        "use getFramebuffer() or screenshotRgba() for raw typed-array pixels, or ship romdev-core-host/framebuffer-png.js with a pngjs shim.",
      );
    }
    const f = this.getFramebuffer();
    return this._png.framebufferToScreenshot(f.width, f.height, f.pixels, f.pitch, f.format);
  }

  /** Returns the latest frame as flat RGBA8888 bytes - for piping into
   * chafa-wasm or other pixel-consuming tools without the PNG round trip.
   *
   * The bytes are on `.rgba` - NOT `.pixels` (that is getFramebuffer's field
   * name, in the core's own format) and not `.data`. Reaching for either gets
   * `undefined`, and feeding that to a scorer produces confidently wrong
   * numbers instead of an exception, which is why the shape is spelled out.
   *
   * @returns {{width: number, height: number, rgba: Uint8Array}} RGBA8888,
   *   top row first, tightly packed (no pitch padding)
   */
  screenshotRgba() {
    const f = this.getFramebuffer();
    return {
      width: f.width,
      height: f.height,
      rgba: framebufferToRgba(f.width, f.height, f.pixels, f.pitch, f.format),
    };
  }

  /** @param {import("./types.js").FrameInput} input */
  setInput(input) {
    if (input.pointer && this.status.platform === "nds") {
      const { x, y, id = 0, active = true, left = true } = input.pointer;
      if (id !== 0 || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= 256 || y < 0 || y >= 192) {
        throw Error("DS stylus expects slot 0 and bottom-screen coordinates (0..255, 0..191)");
      }
      // Libretro absolute pointer uses signed coordinates over both stacked screens.
      this.state.stylus = [x * 256 + 128 - 32768, Math.floor((y + 0.5) * 65536 / 384), Number(active && left)];
      if (!input.ports) return;
    }
    const platform = this.status.platform ?? undefined;
    if (platform === "dos" && this.mod?._romdev_dos_keyboard) {
      if (input.pointer) {
        const { id = 0, x, y, left, right, active = true } = input.pointer;
        if (id !== 0 || !Number.isFinite(x) || !Number.isFinite(y)) throw new Error("DOS requires mouse id 0 and numeric framebuffer coordinates");
        const unit = (v, length) => Math.max(0, Math.min(1, v / Math.max(length - 1, 1)));
        this.mod._romdev_dos_pointer(unit(x, this.status.fbWidth), unit(y, this.status.fbHeight),
          active ? ((left ? 1 : 0) | (right ? 2 : 0)) : 0);
        if (!input.ports && !input.keys) return;
      }
      const codes = input.keys ?? [];
      for (const code of codes) {
        if (!Number.isInteger(code) || !((code >= 4 && code <= 100) || [224,225,226,228,229,230].includes(code))) {
          throw new Error(`DOS keyboard does not support HID scancode ${code}`);
        }
      }
      const ptr = this.mod._romdev_dos_keyboard();
      const keys = this.mod.HEAPU8.subarray(ptr,ptr+256);
      keys.fill(0);
      for (const code of codes) keys[code] = 1;
      if (!input.ports) input = {...input,ports:[]};
    }
    // C64: route the keyboard-mapped controller buttons (Space/Run-Stop/Return/
    // F1-F7) to the key matrix so a CONTROLLER alone can play - the
    // Batocera/RetroDeck model. The joystick bits (d-pad + Fire) still flow to
    // the joypad mask below. Applies to BOTH playtest and the agent's setInput.
    if (platform === "c64" && this.mod && typeof this.mod._romdev_key_matrix === "function") {
      this._applyC64ButtonKeys(input.ports[0] || {});
    }
    for (let port = 0; port < this.state.inputPorts.length; port++) {
      // C64 2P port swap: with joyport=1 + userport the VICE mapper binds
      // RetroPad 0 → C64 control port 1 and RetroPad 1 → control port 2. But
      // our games read player 1 on control port 2 ($DC00) and player 2 on
      // control port 1 ($DC01). So feed host port 0's input to RetroPad slot 1
      // (→ control port 2 = P1) and host port 1's to slot 0 (→ port 1 = P2),
      // restoring the universal "host port 0 = player 1" convention.
      const srcPort = platform === "c64" ? (port ^ 1) : port;
      const portInput = this._c64StripKeyButtons(input.ports[srcPort], platform);
      this.state.inputPorts[port][0] = portInputToMask(portInput, platform);
      // Raw analog passthrough (additive; the mask above stays the digital
      // contract). `axes` = { lx, ly, rx, ry, lt, rt }: sticks -1..1,
      // triggers 0..1. Read by the ANALOG device callback (real stick beats
      // d-pad synthesis per axis) and by an Active Bezel's ab.input reads.
      // Ports with no axes field keep their previous analog state, matching
      // how the digital mask persists between setInput calls.
      const axes = input.ports[srcPort]?.axes;
      if (axes && this.state.analogPorts) {
        this.state.analogPorts[port] = {
          lx: +axes.lx || 0, ly: +axes.ly || 0,
          rx: +axes.rx || 0, ry: +axes.ry || 0,
          lt: +axes.lt || 0, rt: +axes.rt || 0,
        };
      }
    }
  }

  /** C64: press/release matrix keys for the held keyboard-mapped buttons on a
   *  port, edge-tracked so a key releases when its button is no longer held. */
  _applyC64ButtonKeys(portInput) {
    const held = this._c64HeldKeys || (this._c64HeldKeys = new Set());
    const want = new Set();
    for (const [btn, key] of Object.entries(C64_BUTTON_KEYS)) {
      if (portInput[btn] === true) want.add(key);
    }
    // press newly-wanted, release no-longer-wanted
    for (const key of want) {
      if (!held.has(key)) {
        const pos = C64_KEY_MATRIX[key];
        if (pos) this.mod._romdev_key_matrix(pos[0], pos[1], 1);
        held.add(key);
      }
    }
    for (const key of [...held]) {
      if (!want.has(key)) {
        const pos = C64_KEY_MATRIX[key];
        if (pos) this.mod._romdev_key_matrix(pos[0], pos[1], 0);
        held.delete(key);
      }
    }
  }

  /** Strip the C64 keyboard-mapped buttons out of a port so they don't ALSO
   *  press a joystick direction/fire (only the real joystick bits remain). */
  _c64StripKeyButtons(portInput, platform) {
    if (platform !== "c64" || !portInput) return portInput;
    const out = {};
    for (const k of Object.keys(portInput)) {
      if (C64_JOY_BUTTONS.has(k)) out[k] = portInput[k];
    }
    return out;
  }

  /** @param {string} name */
  saveState(name) {
    const snapshot = this.serializeState();
    this.namedStates.set(name, snapshot);
  }

  /**
   * Return the raw save-state blob - every libretro core implements this,
   * so it's the one cross-platform way to peek at internal state the
   * standard memory-region API doesn't expose (e.g. SNES SPC700 + ARAM,
   * Genesis Z80 RAM, GB hardware regs). The blob's layout is core-specific;
   * callers typically grep for known byte patterns to locate regions.
   * @returns {Uint8Array}
   */
  serializeState() {
    const mod = this._needMod();
    const size = mod._retro_serialize_size();
    if (!size) throw new Error("core reports zero serialize size");
    const ptr = mod._malloc(size);
    try {
      const ok = mod._retro_serialize(ptr, size);
      if (!ok) throw new Error("retro_serialize failed");
      return new Uint8Array(mod.HEAPU8.buffer, ptr, size).slice();
    } finally {
      mod._free(ptr);
    }
  }

  /** @param {string} name */
  loadState(name) {
    const snapshot = this.namedStates.get(name);
    if (!snapshot) throw new Error(this._noStateError(name));
    return this.unserializeState(snapshot); // returns # cheats cleared
  }

  /**
   * Restore the emulator from a raw save-state blob (the inverse of
   * serializeState). Used by both the in-memory loadState and the
   * load-from-disk path so they share one code path. The blob must come from
   * the SAME core/platform that produced it - retro_unserialize rejects a
   * size/format mismatch and we surface that as a clear error.
   * @param {Uint8Array} blob
   */
  unserializeState(blob) {
    const mod = this._needMod();
    if (!blob || !blob.byteLength) throw new Error("unserializeState: empty blob");
    const expected = mod._retro_serialize_size();
    if (expected && blob.byteLength !== expected) {
      throw new Error(
        `save-state size mismatch: blob is ${blob.byteLength} bytes but this core expects ${expected}. ` +
        "The state was almost certainly saved from a different platform/ROM - load the matching ROM first.",
      );
    }
    const ptr = mod._malloc(blob.byteLength);
    try {
      mod.HEAPU8.set(blob, ptr);
      const ok = mod._retro_unserialize(ptr, blob.byteLength);
      if (!ok) throw new Error("retro_unserialize failed (core rejected the blob)");
    } finally {
      mod._free(ptr);
    }
    // A save-state restore replaces RAM/CPU/PPU but does NOT carry frontend cheat
    // state - and our active cheats were applied for the PRE-restore run. Clear
    // them so loadState honors its documented "cheats are removed" contract
    // (matches reset()). Returns how many were cleared so callers can report it.
    const cleared = this._activeCheats ? this._activeCheats.size : 0;
    if (cleared) this.clearCheats();
    return cleared;
  }

  listStates() {
    return Array.from(this.namedStates.keys());
  }

  /** Return a named in-memory slot's raw blob (for exporting to disk WITHOUT
   *  disturbing the live host). Throws if the slot doesn't exist. */
  getStateBlob(name) {
    const blob = this.namedStates.get(name);
    if (!blob) throw new Error(this._noStateError(name));
    return blob;
  }

  /** Build a "no save state named X" error that lists the slots that DO exist
   *  (or says there are none) and names the op to create one. */
  _noStateError(name) {
    const names = [...this.namedStates.keys()];
    return names.length
      ? `No save state named '${name}'. Existing in-memory slots: ${names.map((n) => `'${n}'`).join(", ")}. ` +
        `(List them with state({op:'list'}); create one with state({op:'save', name}).)`
      : `No save state named '${name}' - this session has NO in-memory save slots yet. ` +
        `Create one with state({op:'save', name:'${name}'}) first (or load from disk with state({op:'load', path})).`;
  }

  /**
   * @param {import("./types.js").MemoryRegion} region
   * @param {number} offset
   * @param {number} length
   * @returns {Uint8Array}
   */
  /**
   * Byte size of a memory region (0 if the core doesn't expose it). Lets tools
   * read "the whole region from offset" without guessing a length.
   * @param {import("./types.js").MemoryRegion} region
   * @returns {number}
   */
  regionSize(region) {
    const mod = this._needMod();
    const id = MemoryRegionToRetro[region];
    if (id === undefined) return 0;
    return mod._retro_get_memory_size(id) || 0;
  }

  /** gpgx stores 68k work RAM as 16-bit words in host-LE order - the CPU's
   *  byte at $FF0000+A physically lives at work_ram[A^1] (core/macros.h
   *  READ_BYTE/WRITE_BYTE on little-endian builds). Normalize the system_ram
   *  region to CPU byte order here so offset X IS the byte the 68k sees at
   *  $FF0000+X - otherwise every byte-granular tool (search, diff, write,
   *  classify) is off-by-XOR-1 vs disassembly addresses and cheat-DB maps
   *  (self-consistent within raw-only loops, which is why it hid; poisonous
   *  the moment an address crosses to/from the CPU view). */
  _byteSwapRegion(region) {
    return region === "system_ram" && this.status.platform === "genesis";
  }

  readMemory(region, offset, length) {
    const mod = this._needMod();
    // PS1 GPU VRAM (1024×512×16bpp = 1MB) isn't on the RETRO_MEMORY interface; the
    // rebuilt pcsx core exposes it via romdev_vram_get. Serve video_ram from there.
    if (region === "video_ram" && typeof mod._romdev_vram_get === "function") {
      const SIZE = 1024 * 512 * 2;
      if (offset < 0 || offset + length > SIZE) {
        throw new RangeError(`read out of bounds: offset=${offset} len=${length} size=${SIZE}`);
      }
      const p = mod._malloc(SIZE);
      try {
        mod._romdev_vram_get(p, SIZE / 2);
        return new Uint8Array(mod.HEAPU8.buffer, p + offset, length).slice();
      } finally { mod._free(p); }
    }
    const id = MemoryRegionToRetro[region];
    if (id === undefined) throw new Error(this._unknownRegionError(region));
    const ptr = mod._retro_get_memory_data(id);
    const size = mod._retro_get_memory_size(id);
    if (!ptr || !size) throw new Error(this._emptyRegionError(region));
    if (offset < 0 || offset + length > size) {
      throw new RangeError(`read out of bounds: offset=${offset} len=${length} size=${size}`);
    }
    if (this._byteSwapRegion(region)) {
      const heap = mod.HEAPU8;
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i++) out[i] = heap[ptr + ((offset + i) ^ 1)];
      return out;
    }
    return new Uint8Array(mod.HEAPU8.buffer, ptr + offset, length).slice();
  }

  /**
   * @param {import("./types.js").MemoryRegion} region
   * @param {number} offset
   * @param {Uint8Array} bytes
   */
  writeMemory(region, offset, bytes) {
    const mod = this._needMod();
    const id = MemoryRegionToRetro[region];
    if (id === undefined) throw new Error(this._unknownRegionError(region));
    const ptr = mod._retro_get_memory_data(id);
    const size = mod._retro_get_memory_size(id);
    if (!ptr || !size) throw new Error(this._emptyRegionError(region));
    if (offset < 0 || offset + bytes.length > size) {
      throw new RangeError(`write out of bounds: offset=${offset} len=${bytes.length} size=${size}`);
    }
    if (this._byteSwapRegion(region)) {
      const heap = mod.HEAPU8;
      for (let i = 0; i < bytes.length; i++) heap[ptr + ((offset + i) ^ 1)] = bytes[i];
      return;
    }
    mod.HEAPU8.set(bytes, ptr + offset);
  }

  // ── C64 disk image read/write (VICE) ───────────────────────────────────────
  // The VICE WASM core takes content in-memory and exposes no disk memory region,
  // so these go through dedicated core exports that read/write the LIVE mounted
  // 1541 disk_image_t directly (see scripts/patches/vice-romdev-memory-regions.patch).
  // Only the standard 35-track 1541 .d64 (174848 bytes) is supported. unit 8.

  /** True if the loaded core exposes the romdev disk read/write exports. */
  diskImageSupported() {
    const mod = this.mod;
    return !!(mod && typeof mod._romdev_disk_export === "function"
                  && typeof mod._romdev_disk_import === "function");
  }

  /**
   * Read the LIVE mounted disk image out as a flat .d64.
   * @param {number} [unit] drive unit (default 8)
   * @returns {Uint8Array} the .d64 bytes (copied out of WASM memory)
   */
  exportDiskImage(unit = 8) {
    const mod = this._needMod();
    if (typeof mod._romdev_disk_export !== "function") {
      throw new Error("this core build does not expose disk export (C64/VICE only).");
    }
    const len = mod._romdev_disk_export(unit >>> 0, 0) >>> 0;
    if (!len) {
      throw new Error("no disk image mounted on this unit, or it is not a 35-track .d64. " +
        "Load a .d64 with loadMedia({platform:'c64', path}) first.");
    }
    const ptr = mod._romdev_disk_ptr();
    // copy out - the core buffer is reused on the next export
    return mod.HEAPU8.slice(ptr, ptr + len);
  }

  /**
   * Write a flat .d64 back into the LIVE mounted disk image (sector by sector).
   * @param {Uint8Array} bytes a 174848-byte .d64
   * @param {number} [unit] drive unit (default 8)
   * @returns {number} bytes written
   */
  importDiskImage(bytes, unit = 8) {
    const mod = this._needMod();
    if (typeof mod._romdev_disk_import !== "function") {
      throw new Error("this core build does not expose disk import (C64/VICE only).");
    }
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const ptr = mod._malloc(data.length);
    try {
      mod.HEAPU8.set(data, ptr);
      const n = mod._romdev_disk_import(ptr, data.length >>> 0, unit >>> 0, 0) >>> 0;
      if (!n) throw new Error("disk import failed - no writable .d64 mounted on this unit.");
      return n;
    } finally {
      mod._free(ptr);
    }
  }

  /**
   * Write ONE PRG file (name + bytes incl. its 2-byte load address) straight into
   * the LIVE mounted disk via the vdrive - the "inject a save" primitive.
   * @param {string} name file name (PETSCII, ≤16 chars)
   * @param {Uint8Array} bytes the PRG file bytes (load address + body)
   * @param {number} [unit] drive unit (default 8)
   */
  putDiskFile(name, bytes, unit = 8) {
    const mod = this._needMod();
    if (typeof mod._romdev_disk_putfile !== "function") {
      throw new Error("this core build does not expose disk putfile (C64/VICE only).");
    }
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const nameBytes = encodeCString(String(name), "latin1");
    const namePtr = mod._malloc(nameBytes.length);
    const dataPtr = mod._malloc(data.length || 1);
    try {
      mod.HEAPU8.set(nameBytes, namePtr);
      mod.HEAPU8.set(data, dataPtr);
      const rc = mod._romdev_disk_putfile(unit >>> 0, namePtr, dataPtr, data.length >>> 0);
      if (rc !== 0) throw new Error(`disk putfile failed (rc=${rc}) - no writable .d64 mounted, or the disk is full.`);
    } finally {
      mod._free(namePtr);
      mod._free(dataPtr);
    }
  }

  // ── C64 keyboard + joyport (VICE core only) ──────────────────────────
  // C64 games need KEYBOARD input (F1 = 1 player, RUN/STOP, SPACE/RETURN at
  // setup screens) before joystick gameplay - joystick alone can't pass them.
  // The VICE core exports romdev_key_matrix / romdev_kbdbuf_feed /
  // romdev_joyport_* (see scripts/patches/vice-romdev-memory-regions.patch).

  /** True if the loaded core exposes C64 keyboard injection (VICE only). */
  keyboardSupported() {
    const mod = this.mod;
    return !!(mod && typeof mod._romdev_key_matrix === "function");
  }

  /**
   * Press (and optionally auto-release) a single C64 key by name. Drives the
   * C64 8×8 key matrix directly via the core. Held for `frames` then released.
   * @param {string} key  a name from C64_KEY_MATRIX (case-insensitive)
   * @param {number} [frames] frames to hold before release (default 4)
   * @returns {{key:string, row:number, col:number, frames:number}}
   */
  pressC64Key(key, frames = 4) {
    const mod = this._needMod();
    if (typeof mod._romdev_key_matrix !== "function") {
      throw new Error("this core build does not expose C64 keyboard input (C64/VICE only).");
    }
    const pos = C64_KEY_MATRIX[String(key).toLowerCase()];
    if (!pos) {
      throw new Error(
        `unknown C64 key '${key}'. Known: ${Object.keys(C64_KEY_MATRIX).join(", ")}.`,
      );
    }
    const [row, col] = pos;
    mod._romdev_key_matrix(row, col, 1);    // press
    this.stepFrames(Math.max(1, frames | 0));
    mod._romdev_key_matrix(row, col, 0);    // release
    this.stepFrames(1);
    return { key: String(key).toLowerCase(), row, col, frames: Math.max(1, frames | 0) };
  }

  /**
   * Press a C64 key like pressC64Key, but sample the machine-visible input
   * state (CIA1 $DC00/$DC01 - the keyboard/joystick scan ports) BEFORE,
   * DURING (key held), and AFTER (released). Lets an RE agent tell apart
   * "my key never reached VICE" from "VICE saw it but the game didn't scan
   * it this frame". No core change - reads the already-exposed c64_cia1_regs
   * region ($DC00..$DC0F).
   * @param {string} key
   * @param {number} frames  frames to hold (sampled at the midpoint)
   * @returns {object} matrix coords + held flag + per-phase CIA snapshots
   */
  pressC64KeyVerify(key, frames = 4) {
    const mod = this._needMod();
    if (typeof mod._romdev_key_matrix !== "function") {
      throw new Error("this core build does not expose C64 keyboard input (C64/VICE only).");
    }
    const pos = C64_KEY_MATRIX[String(key).toLowerCase()];
    if (!pos) {
      throw new Error(`unknown C64 key '${key}'. Known: ${Object.keys(C64_KEY_MATRIX).join(", ")}.`);
    }
    const [row, col] = pos;
    const held = Math.max(1, frames | 0);
    // $DC00 = CIA1 PRA (port A - joystick 2 + keyboard col select),
    // $DC01 = CIA1 PRB (port B - joystick 1 + keyboard row read).
    const cia = () => {
      try {
        const r = this.readMemory("c64_cia1_regs", 0, 2);
        return { DC00: r[0], DC01: r[1] };
      } catch { return null; }
    };
    const before = cia();
    mod._romdev_key_matrix(row, col, 1);          // press
    this.stepFrames(Math.ceil(held / 2));
    const during = cia();                          // key still held
    this.stepFrames(Math.max(1, held - Math.ceil(held / 2)));
    mod._romdev_key_matrix(row, col, 0);          // release
    this.stepFrames(1);
    const after = cia();
    return {
      key: String(key).toLowerCase(),
      row, col,
      frames: held,
      joyport: this.getC64JoyPort?.() ?? null,
      autoReleased: true,
      cia1: { before, during, after },
      note: "CIA1 $DC00 (port A) / $DC01 (port B) are the keyboard/joystick scan ports the KERNAL reads. `during` is sampled with the key held; if before==during the key never moved the matrix line (didn't reach VICE); if they differ but the game didn't react, it scanned a different key/port or that screen ignores it.",
    };
  }

  /**
   * Set the SET of C64 keyboard keys held down (for scripted timelines like
   * recordSession). Diffs against the currently-held set: presses newly-added
   * keys' matrix lines, releases removed ones. Pass [] to release all. Does NOT
   * step frames - the caller's loop owns stepping. Unknown keys throw.
   * @param {string[]} keys
   * @returns {{held: string[], matrix: Array<[number,number]>}}
   */
  setC64HeldKeys(keys) {
    const mod = this._needMod();
    if (typeof mod._romdev_key_matrix !== "function") {
      throw new Error("this core build does not expose C64 keyboard input (C64/VICE only).");
    }
    const want = new Set((keys ?? []).map((k) => String(k).toLowerCase()));
    for (const k of want) {
      if (!C64_KEY_MATRIX[k]) {
        throw new Error(`unknown C64 key '${k}'. Known: ${Object.keys(C64_KEY_MATRIX).join(", ")}.`);
      }
    }
    const have = this._c64HeldKeys ?? (this._c64HeldKeys = new Set());
    // release keys no longer wanted
    for (const k of have) {
      if (!want.has(k)) { const [r, c] = C64_KEY_MATRIX[k]; mod._romdev_key_matrix(r, c, 0); have.delete(k); }
    }
    // press newly-added keys
    for (const k of want) {
      if (!have.has(k)) { const [r, c] = C64_KEY_MATRIX[k]; mod._romdev_key_matrix(r, c, 1); have.add(k); }
    }
    return { held: [...have], matrix: [...have].map((k) => C64_KEY_MATRIX[k]) };
  }

  /**
   * Feed a PETSCII string into the C64 kernal keyboard buffer (for typing
   * LOAD/RUN/filenames). `\r` (or `\n`) becomes RETURN. Non-blocking - the
   * kernal drains it as the screen editor runs, so step frames after.
   * @param {string} text
   * @returns {number} kbdbuf_feed's result (>=0 ok)
   */
  typeC64Text(text) {
    const mod = this._needMod();
    if (typeof mod._romdev_kbdbuf_feed !== "function") {
      throw new Error("this core build does not expose C64 text input (C64/VICE only).");
    }
    const s = String(text).replace(/\n/g, "\r");
    const bytes = encodeCString(s, "latin1");
    const ptr = mod._malloc(bytes.length);
    try {
      mod.HEAPU8.set(bytes, ptr);
      return mod._romdev_kbdbuf_feed(ptr) | 0;
    } finally {
      mod._free(ptr);
    }
  }

  /** Get the active C64 joystick port (1 or 2) the RetroPad drives. */
  getC64JoyPort() {
    const mod = this._needMod();
    if (typeof mod._romdev_joyport_get !== "function") {
      throw new Error("this core build does not expose C64 joyport (C64/VICE only).");
    }
    return mod._romdev_joyport_get() | 0;
  }

  /** Set the active C64 joystick port (1 or 2). Default is 2 (most games). */
  setC64JoyPort(port) {
    const mod = this._needMod();
    if (typeof mod._romdev_joyport_set !== "function") {
      throw new Error("this core build does not expose C64 joyport (C64/VICE only).");
    }
    if (port !== 1 && port !== 2) throw new Error("C64 joyport must be 1 or 2.");
    mod._romdev_joyport_set(port | 0);
    return port | 0;
  }

  reset() {
    const mod = this._needMod();
    mod._retro_reset();
    this.status.frameCount = 0;
    // A reset clears the core's active cheats (they live in volatile core
    // state, never in the ROM) - keep our mirror in sync.
    this._activeCheats = new Map();
  }

  /**
   * True power-cycle: re-load the ROM from scratch so work RAM is cleared and
   * all boot-seeded state is fresh - what `retro_reset` does NOT do (it's only
   * the RESET button; RAM persists on most cores). Falls back to a soft reset
   * if the load args weren't cached (shouldn't happen after a normal load).
   * @returns {Promise<boolean>} true if a full reload happened
   */
  async hardReset() {
    if (!this._loadArgs) {
      this.reset();
      return false;
    }
    // Battery semantics: SAVE_RAM survives a power-cycle on a battery cart.
    // Carry it across the reload (the reload itself zeroes it).
    let sram = null;
    try {
      const size = this.regionSize("save_ram");
      if (size > 0) sram = Uint8Array.from(this.readMemory("save_ram", 0, size));
    } catch { /* no save_ram region on this core/cart - nothing to carry */ }
    await this.loadMedia(this._loadArgs);
    if (sram && sram.some((b) => b !== 0)) {
      // Restore like a frontend restores the .srm: bytes in place BEFORE the
      // game's boot code reads them. Some cores size SAVE_RAM lazily (gpgx
      // scans for the last non-empty byte → size 0 on a fresh boot), so fall
      // back to the raw region pointer when the sized path refuses.
      let restored = false;
      try {
        if (this.regionSize("save_ram") >= sram.length) {
          this.writeMemory("save_ram", 0, sram);
          restored = true;
        }
      } catch { /* sized path unavailable */ }
      if (!restored) {
        try {
          const ptr = this.mod._retro_get_memory_data(0); // RETRO_MEMORY_SAVE_RAM
          if (ptr) { this.mod.HEAPU8.set(sram, ptr); restored = true; }
        } catch { /* no save buffer on this core/cart */ }
      }
      // loadMedia's settle frames may already have run the game's
      // hi-score load against empty SRAM - soft-reset so boot re-reads.
      if (restored) { try { this.reset(); } catch { /* keep the loaded state */ } }
    }
    return true;
  }

  /** True when this core's WASM build exposes the libretro cheat interface.
   *  (Older bundled cores predate the cheat-export build flag.) */
  cheatsSupported() {
    const mod = this.mod;
    // Real cheat support = EITHER the core's retro_cheat_set actually applies codes,
    // OR romdev's value-override cheat device (romdev_cheat_set) is present. Some cores
    // (GameTank) stub retro_cheat_set but ship the romdev_cheat_* read-substitution
    // device - that's the working path for them.
    return !!(mod && (typeof mod._romdev_cheat_set === "function" || typeof mod._retro_cheat_set === "function"));
  }

  /** True if this core applies cheats via romdev's value-override device (romdev_cheat_set)
   *  rather than the libretro retro_cheat_set (which is a stub on some cores). */
  _usesRomdevCheatDevice() {
    return !!(this.mod && typeof this.mod._romdev_cheat_set === "function" &&
      CHEAT_PREFER_ROMDEV_DEVICE.has(this.status.platform));
  }

  /**
   * Enable (or update) a cheat via the libretro cheat interface - the SAME
   * mechanism RetroArch uses. NON-DESTRUCTIVE: the code is applied in volatile
   * core state (RAM write each frame for RAM cheats; an in-core read-intercept
   * for ROM/compare cheats). The ROM file on disk is NEVER modified, and a
   * reset/unload/loadState clears it. `code` is the RAW cheat string (e.g.
   * "00C7:FF", "SXIOPO", "AJ9T-CA5Y") - the CORE decodes it, so this works for
   * every format the core understands without us decoding first.
   * @param {number} index  slot index (0-based; reuse to overwrite a slot)
   * @param {string} code   raw cheat code string
   * @param {boolean} [enabled=true]
   */
  setCheat(index, code, enabled = true) {
    const mod = this._needMod();

    // romdev value-override device (GameTank etc.): the core's retro_cheat_set is a
    // stub, but romdev_cheat_set installs a hardware-faithful read substitution. Decode
    // the code to {address,value,compare} and hand it to the device.
    if (this._usesRomdevCheatDevice()) {
      const decoded = decodeCheatCode(String(code), this.status.platform);
      if (!decoded || decoded.address == null || decoded.value == null) {
        throw new Error(
          `setCheat: could not decode '${code}' for ${this.status.platform}. ` +
          `Provide a GameTank Game Genie code or a raw ADDR:VAL[:COMPARE].`,
        );
      }
      mod._romdev_cheat_set(
        index >>> 0,
        decoded.address & 0xFFFF,
        decoded.value & 0xFF,
        (decoded.compare ?? 0) & 0xFF,
        decoded.compare != null ? 1 : 0,
        enabled ? 1 : 0,
      );
      if (!this._activeCheats) this._activeCheats = new Map();
      if (enabled) this._activeCheats.set(index, code);
      else this._activeCheats.delete(index);
      return;
    }

    if (typeof mod._retro_cheat_set !== "function") {
      throw new Error(
        "this core build does not expose the cheat interface (retro_cheat_set). " +
        "Rebuild the core with the cheat exports, or apply RAM cheats via memory({op:'write'}).",
      );
    }
    const bytes = encodeCString(String(code));
    const ptr = mod._malloc(bytes.length);
    try {
      mod.HEAPU8.set(bytes, ptr);
      mod._retro_cheat_set(index >>> 0, enabled ? 1 : 0, ptr);
    } finally {
      mod._free(ptr);
    }
    if (!this._activeCheats) this._activeCheats = new Map();
    if (enabled) this._activeCheats.set(index, code);
    else this._activeCheats.delete(index);
  }

  /** Clear ALL active cheats (calls retro_cheat_reset). Non-destructive. */
  clearCheats() {
    const mod = this._needMod();
    if (typeof mod._retro_cheat_reset === "function") mod._retro_cheat_reset();
    this._activeCheats = new Map();
  }

  /** The cheats currently enabled in this session: [{ index, code }]. */
  listActiveCheats() {
    return Array.from((this._activeCheats ?? new Map()).entries())
      .map(([index, code]) => ({ index, code }))
      .sort((a, b) => a.index - b.index);
  }

  /** True when this core build exposes the instruction-level write watchpoint. */
  watchpointSupported() {
    const mod = this.mod;
    return !!(mod && typeof mod._romdev_watchpoint_set === "function" && typeof mod._romdev_watchpoint_get === "function");
  }

  /**
   * Arm (or disarm) the instruction-level write watchpoint on a CPU address.
   * Unlike the frame-sampled watchMemory PC, this records the EXACT writing
   * instruction's PC (captured inside the core's CPU write path), so it's
   * correct even for NMI/IRQ-driven writes. One watchpoint at a time.
   * @param {number} address CPU address to watch
   * @param {boolean} [enabled=true]
   */
  /** Canonicalize a watch address for the loaded platform - RAM-mirror
   *  aliasing otherwise makes exact watches silently miss (v0.94.0 round 2).
   *  Applied to write watch, read watch, and range watch alike.
   *
   *  SNES: the low 8 KB of WRAM mirrors into banks $00-$3F/$80-$BF at
   *  $0000-$1FFF; the snes9x romdev hooks canonicalize every LIVE access to
   *  the $7E form before comparing, so the ARMED address must be in $7E form
   *  too - arming a raw $0218 could never match a `sta f:$7E0218`.
   *
   *  The other mirror platforms (NES/GB/GBC/SMS/GG/Genesis) get the SAME
   *  arm-side canonicalization so arming a mirror-form address matches the
   *  canonical-form writer (the common agent mistake). Their core hooks
   *  compare RAW bus addresses (only snes9x canonicalizes live accesses), so
   *  a WRITER that itself uses a mirror form still evades on those platforms
   *  - fixing that direction needs per-core hook patches (deferred; noted in
   *  the changelog). Only unambiguous mirror windows are canonicalized -
   *  nothing that could alias ROM/regs. */
  _canonWatchAddress(address) {
    const platform = this.status?.platform;
    if (platform === "snes") {
      const a = address & 0xFFFFFF, bank = a >> 16, off = a & 0xFFFF;
      if (off < 0x2000 && (bank <= 0x3F || (bank >= 0x80 && bank <= 0xBF))) {
        return 0x7E0000 | off;
      }
    } else if (platform === "nes") {
      // $0800-$1FFF are pure mirrors of internal RAM $0000-$07FF.
      const a = address & 0xFFFF;
      if (a >= 0x0800 && a <= 0x1FFF) return a & 0x07FF;
    } else if (platform === "gb" || platform === "gbc") {
      // Echo RAM $E000-$FDFF mirrors WRAM $C000-$DDFF.
      const a = address & 0xFFFF;
      if (a >= 0xE000 && a <= 0xFDFF) return a - 0x2000;
    } else if (platform === "sms" || platform === "gg") {
      // $E000-$FFFB mirrors RAM $C000-$DFFB ($FFFC-$FFFF are mapper regs - untouched).
      const a = address & 0xFFFF;
      if (a >= 0xE000 && a <= 0xFFFB) return a - 0x2000;
    } else if (platform === "genesis") {
      // 68k work RAM at $FF0000-$FFFFFF is mirrored across $E00000-$FEFFFF.
      const a = address & 0xFFFFFF;
      if (a >= 0xE00000 && a <= 0xFEFFFF) return 0xFF0000 | (a & 0xFFFF);
    }
    return address;
  }

  setWatchpoint(address, enabled = true, opts) {
    address = this._canonWatchAddress(address);
    const mod = this._needMod();
    if (typeof mod._romdev_watchpoint_set !== "function") {
      throw new Error("this core build does not expose the write watchpoint (rebuild with romdev_watchpoint_* exports).");
    }
    // Value-condition (0.30.0): the core's write hook only counts/records writes
    // that satisfy the condition so the reported PC is the MEANINGFUL write, not
    // a restoring/churn write or just the frame's last write. Feature-detected:
    // a core build without _romdev_watchpoint_set_cond ignores the condition
    // (conditionApplied:false) and the tool layer falls back where it can.
    let conditionApplied = false;
    if (opts && opts.condition && typeof mod._romdev_watchpoint_set_cond === "function") {
      // cond code: 1=increase, 2=decrease, 3=equals. value used by 'equals'.
      const code = opts.condition === "increase" ? 1 : opts.condition === "decrease" ? 2 : 3;
      mod._romdev_watchpoint_set_cond(address >>> 0, enabled ? 1 : 0, code, (opts.value ?? 0) & 0xFF);
      conditionApplied = true;
    } else {
      mod._romdev_watchpoint_set(address >>> 0, enabled ? 1 : 0);
    }
    return { conditionApplied };
  }

  /** Read the watchpoint state: { enabled, address, lastPC, lastValue, hits,
   *  prgOffset? }. lastPC is 0xFFFFFFFF (reported as null) until a write is seen.
   *  prgOffset (when the core reports it - fceumm/NES) is the ABSOLUTE PRG-ROM
   *  offset of the writing instruction, which disambiguates the BANK for a
   *  $8000-$BFFF PC on a banked mapper. Pass clearHits to reset after reading. */
  getWatchpoint(clearHits = false) {
    const mod = this._needMod();
    if (typeof mod._romdev_watchpoint_get !== "function") {
      throw new Error("this core build does not expose the write watchpoint.");
    }
    const ptr = mod._malloc(28); // up to 7 × uint32 (older cores write only 5-6)
    try {
      // Pre-seed slots 6+7 so an older core leaves prgOffset/oldValue = "none".
      new Uint32Array(mod.HEAPU8.buffer, ptr, 7).fill(0xFFFFFFFF);
      mod._romdev_watchpoint_get(ptr, clearHits ? 1 : 0);
      const u = new Uint32Array(mod.HEAPU8.buffer, ptr, 7);
      const lastPC = u[2];
      const prgOffset = u[5];
      const oldValue = u[6]; // slot 7 (0.30.0): the pre-write byte, for inc/dec
      return {
        enabled: !!u[0],
        address: u[1],
        lastPC: lastPC === 0xFFFFFFFF ? null : lastPC,
        lastValue: u[3] & 0xFF,
        hits: u[4],
        ...(prgOffset !== 0xFFFFFFFF ? { prgOffset } : {}),
        ...(oldValue !== 0xFFFFFFFF ? { lastOldValue: oldValue & 0xFF } : {}),
      };
    } finally {
      mod._free(ptr);
    }
  }

  // ── PC breakpoint + read watchpoint + single-step (core-side, exact) ────────
  // Symmetric to the write watchpoint. On PC hit the core's execute loop drains
  // the cycle budget and bails, but retro_run still finishes the frame - so the
  // LIVE register file is end-of-frame state by the time the host reads it. Cores
  // that snapshot the registers AT the hit (NES/fceumm: getPCBreak().registersAtHit)
  // give the reliable break-instant regs; others expose only lastPC + the RAM side
  // effects. The read watchpoint records the PC that READ an address. All require a
  // core patched with the romdev_pcbreak_*/romdev_readwatch_* exports. Capability
  // (and reg-snapshot availability) is feature-detected per core.

  /** True when this core build exposes the PC breakpoint + single-step. */
  pcBreakSupported() {
    const mod = this.mod;
    return !!(mod && typeof mod._romdev_pcbreak_set === "function" && typeof mod._romdev_pcbreak_get === "function");
  }

  /** True when this core build exposes the instruction-level read watchpoint. */
  readWatchSupported() {
    const mod = this.mod;
    return !!(mod && typeof mod._romdev_readwatch_set === "function" && typeof mod._romdev_readwatch_get === "function");
  }

  /** Arm/disarm the PC breakpoint. `step:true` arms a one-instruction
   *  single-step (the address is ignored). One breakpoint at a time. */
  setPCBreak(address, enabled = true, step = false) {
    const mod = this._needMod();
    if (typeof mod._romdev_pcbreak_set !== "function") {
      throw new Error("this core build does not expose the PC breakpoint (rebuild with romdev_pcbreak_* exports).");
    }
    mod._romdev_pcbreak_set(address >>> 0, enabled ? 1 : 0, step ? 1 : 0);
  }

  /** Read the breakpoint state: { enabled, address, hit, lastPC, hits }.
   *  lastPC is null until a hit. Pass clearHit to re-arm (clears the hit flag). */
  getPCBreak(clearHit = false) {
    const mod = this._needMod();
    if (typeof mod._romdev_pcbreak_get !== "function") {
      throw new Error("this core build does not expose the PC breakpoint.");
    }
    const ptr = mod._malloc(44); // up to 11 × uint32 (newer fceumm writes 11: +A/X/Y/P/S snapshot)
    try {
      // Pre-seed all 11 slots. The reg-snapshot slots (6-10) default to
      // 0xFFFFFFFF = "no snapshot" so a core that only writes 6 (Genesis et al.)
      // leaves them as "unavailable" rather than 0 (a valid register value).
      const seed = new Uint32Array(mod.HEAPU8.buffer, ptr, 11);
      seed.fill(0); seed[6] = seed[7] = seed[8] = seed[9] = seed[10] = 0xFFFFFFFF;
      mod._romdev_pcbreak_get(ptr, clearHit ? 1 : 0);
      const u = new Uint32Array(mod.HEAPU8.buffer, ptr, 11);
      const lastPC = u[3];
      // Register snapshot at the hit instant (fceumm). 0xFFFFFFFF = not captured
      // (older core, or no hit yet). When present, these are the RELIABLE
      // break-instant regs - the live X6502 regs are clobbered by end-of-frame.
      const snap = (u[6] === 0xFFFFFFFF && u[7] === 0xFFFFFFFF)
        ? null
        : { A: u[6] & 0xFF, X: u[7] & 0xFF, Y: u[8] & 0xFF, P: u[9] & 0xFF, S: u[10] & 0xFF };
      return {
        enabled: !!u[0],
        address: u[1],
        hit: !!u[2],
        lastPC: lastPC === 0xFFFFFFFF ? null : lastPC,
        hits: u[4],
        watchdog: !!u[5], // the run was force-stopped by the instruction watchdog
        registersAtHit: snap,
      };
    } finally {
      mod._free(ptr);
    }
  }

  /** Arm the instruction watchdog (force-stop a runaway after `limit` instructions
   *  so callSubroutine can't hang the WASM; 0 = disable). No-op on cores that lack
   *  it (older builds) - the per-frame maxFrames is the fallback there. */
  setWatchdog(limit) {
    const mod = this._needMod();
    if (typeof mod._romdev_watchdog_set === "function") mod._romdev_watchdog_set(limit >>> 0);
  }
  watchdogSupported() {
    return !!(this.mod && typeof this.mod._romdev_watchdog_set === "function");
  }

  /** True when this core build exposes the at-hit register snapshot (gpgx). */
  regSnapSupported() {
    return !!(this.mod && typeof this.mod._romdev_regsnap_get === "function");
  }

  /**
   * Read the at-hit register snapshot: the FULL register file frozen by the
   * core hook at the instant a pc-break / watchdog / write-watch / read-watch
   * fired. The live register file keeps running after a hit (per-scanline CPU
   * scheduling / next-frame re-entry), so post-hit register reads drift -
   * this snapshot is the truth. Shipped by ALL patched cores (all 14
   * platforms). Returns { kind, named } or null when no hit has been
   * snapshotted (or the core build predates the export). kind:
   * 1=pc-break/step, 2=watchdog, 3=write-watch, 4=read-watch. `named` keys
   * follow each CPU's own register file; `pc` is always the EXECUTING
   * instruction (ARM: its pipeline PC, the same convention breakpoint
   * addresses use). Pass clear to reset the kind.
   */
  /** True when the loaded MIPS core (n64/ps1) exposes the live R3000/R4300 register
   *  snapshot (the cheat+regsnap-enabled romdev build). */
  mipsRegsSupported() {
    return !!(this.mod && typeof this.mod._romdev_mips_regs_get === "function");
  }

  /** Read the live MIPS register file: 32 GPRs + LO + HI + PC, as a Uint32Array(35).
   *  null if the core doesn't expose it (older build). */
  getMipsRegs() {
    const mod = this.mod;
    if (!mod || typeof mod._romdev_mips_regs_get !== "function") return null;
    const ptr = mod._malloc(35 * 4);
    try {
      mod._romdev_mips_regs_get(ptr);
      return new Uint32Array(mod.HEAPU8.buffer, ptr, 35).slice();
    } finally {
      mod._free(ptr);
    }
  }

  /** True when the Dreamcast core (flycast) exposes the live SH-4 register block. */
  sh4RegsSupported() {
    return !!(this.mod && typeof this.mod._romdev_sh4_regs_get === "function");
  }

  /** Read the live SH-4 register block as a Uint32Array(24):
   *  [0..15]=r0..r15, 16=pc, 17=pr, 18=gbr, 19=vbr, 20=sr, 21=mac.l, 22=mac.h, 23=fpul.
   *  null if the core doesn't expose it. */
  getSh4Regs() {
    const mod = this.mod;
    if (!mod || typeof mod._romdev_sh4_regs_get !== "function") return null;
    const ptr = mod._malloc(24 * 4);
    try {
      mod._romdev_sh4_regs_get(ptr);
      return new Uint32Array(mod.HEAPU8.buffer, ptr, 24).slice();
    } finally {
      mod._free(ptr);
    }
  }

  /** True when the Dreamcast core exposes the AICA register file
   *  (getAudioState chip:'aica'). */
  aicaRegsSupported() {
    return !!(this.mod && typeof this.mod._romdev_aica_get === "function");
  }

  /** Read the AICA register window (channels + CommonData) as a Uint8Array.
   *  Default 0x3000 bytes (64 SGC channel blocks @ 0x80 each + CommonData @ 0x2800).
   *  null if the core doesn't expose it. */
  getAicaRegs(bytes = 0x3000) {
    const mod = this.mod;
    if (!mod || typeof mod._romdev_aica_get !== "function") return null;
    const ptr = mod._malloc(bytes);
    try {
      mod._romdev_aica_get(ptr, bytes);
      return new Uint8Array(mod.HEAPU8.buffer, ptr, bytes).slice();
    } finally {
      mod._free(ptr);
    }
  }

  /** True when the PS1 core exposes the SPU register block (getAudioState chip:'spu'). */
  spuRegsSupported() {
    return !!(this.mod && typeof this.mod._romdev_spu_get === "function");
  }

  /** True when the N64 core exposes the AI registers (getAudioState chip:'ai'). */
  aiRegsSupported() {
    return !!(this.mod && typeof this.mod._romdev_ai_get === "function");
  }

  /** Read the N64 AI registers + VI clock as a Uint32Array(7). null if absent. */
  getAiRegs() {
    const mod = this.mod;
    if (!mod || typeof mod._romdev_ai_get !== "function") return null;
    const ptr = mod._malloc(7 * 4);
    try {
      mod._romdev_ai_get(ptr);
      return new Uint32Array(mod.HEAPU8.buffer, ptr, 7).slice();
    } finally {
      mod._free(ptr);
    }
  }

  /** True when the GameTank core exposes the ACP audio-coprocessor state
   *  (getAudioState chip:'acp'). */
  acpStateSupported() {
    return !!(this.mod && typeof this.mod._romdev_acp_get === "function");
  }

  /** Read the GameTank ACP state as a Uint32Array(10): [0]dacReg [1]irqRate
   *  [2]irqCounter [3]running [4]resetting [5]muted [6]volume [7]audioPC
   *  [8]samplesPerFrame [9]clkMult. null if the core doesn't expose it. */
  getAcpState() {
    const mod = this.mod;
    if (!mod || typeof mod._romdev_acp_get !== "function") return null;
    const ptr = mod._malloc(10 * 4);
    try {
      mod._romdev_acp_get(ptr);
      return new Uint32Array(mod.HEAPU8.buffer, ptr, 10).slice();
    } finally {
      mod._free(ptr);
    }
  }

  /** Read the PS1 SPU's 0x400-word register block as a Uint16Array(1024). null if
   *  the core doesn't expose it. */
  getSpuRegs() {
    const mod = this.mod;
    if (!mod || typeof mod._romdev_spu_get !== "function") return null;
    const ptr = mod._malloc(0x400 * 2);
    try {
      mod._romdev_spu_get(ptr, 0x400);
      return new Uint16Array(mod.HEAPU8.buffer, ptr, 0x400).slice();
    } finally {
      mod._free(ptr);
    }
  }

  getRegSnapshot(clear = false) {
    const mod = this.mod;
    if (!mod || typeof mod._romdev_regsnap_get !== "function") return null;
    const ptr = mod._malloc(21 * 4);
    try {
      mod._romdev_regsnap_get(ptr, clear ? 1 : 0);
      const u = new Uint32Array(mod.HEAPU8.buffer, ptr, 21);
      const kind = u[0];
      if (!kind) return null;
      const r = Array.from(u.subarray(2, 2 + Math.min(u[1] >>> 0, 19)));
      const platform = this.status.platform;
      const h2 = (v) => "$" + (v & 0xFF).toString(16).toUpperCase();
      const h4 = (v) => "$" + (v & 0xFFFF).toString(16).toUpperCase();
      const hx = (v) => "$" + (v >>> 0).toString(16).toUpperCase();
      let named;
      if (platform === "genesis") {
        // m68k regId order: D0-7, A0-7, PC(instr start), SR, SP.
        named = {};
        for (let i = 0; i < 8; i++) named["d" + i] = hx(r[i]);
        for (let i = 0; i < 8; i++) named["a" + i] = hx(r[8 + i]);
        named.pc = hx(r[16]);
        named.sr = h4(r[17]);
        named.sp = hx(r[18]);
      } else if (platform === "gba") {
        // ARM regId order: r0-r15 raw, CPSR at 16, instr pipeline PC at 17, SP at 18.
        named = {};
        for (let i = 0; i < 16; i++) named["r" + i] = hx(r[i]);
        named.cpsr = hx(r[16]);
        named.pc = hx(r[17]);   // EXECUTING instruction's pipeline PC (pc-break convention)
        named.sp = hx(r[18]);
      } else if (platform === "snes") {
        // 65816 regId order: A, X, Y, P, S, DB, D, ..., PBPC(instr start).
        named = {
          a: h4(r[0]), x: h4(r[1]), y: h4(r[2]), p: h4(r[3]), s: h4(r[4]),
          db: h2(r[5]), d: h4(r[6]), pc: hx(r[16]),
        };
      } else if (platform === "gb" || platform === "gbc") {
        named = {
          a: h2(r[0]), f: h2(r[1]), b: h2(r[2]), c: h2(r[3]),
          d: h2(r[4]), e: h2(r[5]), h: h2(r[6]), l: h2(r[7]),
          pc: h4(r[16]), sp: h4(r[18]),
        };
      } else if (platform === "sms" || platform === "gg" || platform === "msx") {
        named = {
          a: h2(r[0]), f: h2(r[1]), b: h2(r[2]), c: h2(r[3]),
          d: h2(r[4]), e: h2(r[5]), h: h2(r[6]), l: h2(r[7]),
          ix: h4(r[8]), iy: h4(r[9]), pc: h4(r[16]), sp: h4(r[18]),
        };
      } else {
        // 6502 family (nes, atari2600, atari7800, c64, lynx, pce/huc6280):
        // regId order A, X, Y, P, S, ..., PC(instr start).
        named = {
          a: h2(r[0]), x: h2(r[1]), y: h2(r[2]), p: h2(r[3]), s: h2(r[4]),
          pc: h4(r[16]),
        };
      }
      return { kind, named };
    } finally {
      mod._free(ptr);
    }
  }

  /** True when this core build exposes the pure-CPU run (gpgx). */
  runPureSupported() {
    return !!(this.mod && typeof this.mod._romdev_run_pure === "function");
  }

  /** True when this core build exposes the interrupt block (the pure-call
   *  primitive on cores without a separable CPU loop). */
  irqBlockSupported() {
    return !!(this.mod && typeof this.mod._romdev_irqblock_set === "function");
  }

  /** Suppress (or restore) interrupt DELIVERY to the active CPU. While
   *  blocked, pending IRQ/NMI lines stay pending and no game handler can run
   *  - the mechanism behind pure calls on cores whose CPU/video loops are
   *  interleaved (everything except gpgx, which steps the CPU alone). */
  setIrqBlock(on) {
    const mod = this._needMod();
    if (typeof mod._romdev_irqblock_set !== "function") {
      throw new Error("this core build does not expose the interrupt block (rebuild with romdev_irqblock_set).");
    }
    mod._romdev_irqblock_set(on ? 1 : 0);
  }

  /** True when a pure call is possible on this platform by ANY mechanism:
   *  a separable CPU run (gpgx), an interrupt block, or hardware with no
   *  interrupts at all (the 2600's 6507 has no IRQ/NMI lines wired - every
   *  call is inherently pure). */
  pureCallSupported() {
    return this.runPureSupported() || this.irqBlockSupported() || this.status.platform === "atari2600";
  }

  /** True when this core build exposes the VRAM-port copy trace (port-based
   *  video memory: NES/SNES/PCE/MSX/SMS/GG/Genesis). Direct-mapped platforms
   *  answer the same question through watchRange on the CPU-visible VRAM. */
  vramWatchSupported() {
    const mod = this.mod;
    return !!(mod && typeof mod._romdev_vramwatch_set === "function" && typeof mod._romdev_vramwatch_get === "function");
  }

  /**
   * Run `frames` frames logging every data-port write landing in the VRAM
   * address window [lo,hi] - {vramAddr, pc, value} per event, pc being the
   * EXECUTING instruction (during DMA on SNES, the instruction that triggered
   * it). The "where does this graphic come from?" primitive for port-based
   * video memory. Returns { events, total, stored, truncated }.
   */
  watchVram(lo, hi, frames, perFrame) {
    const mod = this._needMod();
    this._needMedia();
    if (!this.vramWatchSupported()) throw new Error("VRAM copy trace not supported by this core.");
    mod._romdev_vramwatch_set(lo >>> 0, hi >>> 0, 1);
    try {
      this._runFramesExclusive(perFrame ?? (() => false), frames);
    } finally {
      // drained below; disarm after
    }
    const CAP = 1024;
    const outPtr = mod._malloc(CAP * 3 * 4);
    const out2Ptr = mod._malloc(8);
    try {
      const n = mod._romdev_vramwatch_get(outPtr, CAP, out2Ptr);
      const u = new Uint32Array(mod.HEAPU8.buffer, outPtr, n * 3);
      const u2 = new Uint32Array(mod.HEAPU8.buffer, out2Ptr, 2);
      const events = [];
      for (let i = 0; i < n; i++) {
        events.push({ vramAddr: u[i * 3], pc: u[i * 3 + 1], value: u[i * 3 + 2] & 0xFF });
      }
      return { events, total: u2[0], stored: u2[1], truncated: u2[0] > u2[1] };
    } finally {
      mod._free(outPtr);
      mod._free(out2Ptr);
      mod._romdev_vramwatch_set(0, 0, 0);
    }
  }

  /** Arm/disarm the read watchpoint on a CPU address. */
  setReadWatch(address, enabled = true) {
    address = this._canonWatchAddress(address);
    const mod = this._needMod();
    if (typeof mod._romdev_readwatch_set !== "function") {
      throw new Error("this core build does not expose the read watchpoint (rebuild with romdev_readwatch_* exports).");
    }
    mod._romdev_readwatch_set(address >>> 0, enabled ? 1 : 0);
  }

  /** Read the read-watchpoint state: { enabled, address, lastPC, lastValue, hits }. */
  getReadWatch(clearHits = false) {
    const mod = this._needMod();
    if (typeof mod._romdev_readwatch_get !== "function") {
      throw new Error("this core build does not expose the read watchpoint.");
    }
    const ptr = mod._malloc(20); // 5 × uint32
    try {
      mod._romdev_readwatch_get(ptr, clearHits ? 1 : 0);
      const u = new Uint32Array(mod.HEAPU8.buffer, ptr, 5);
      const lastPC = u[2];
      return {
        enabled: !!u[0],
        address: u[1],
        lastPC: lastPC === 0xFFFFFFFF ? null : lastPC,
        lastValue: u[3] & 0xFF,
        hits: u[4],
      };
    } finally {
      mod._free(ptr);
    }
  }

  /**
   * Run until the CPU PC reaches `address` (or until `maxFrames` frames elapse),
   * then stop with the CPU frozen exactly at that instruction. Returns
   * { hit, frame, pc?, hits? }. On hit the registers are readable via getCPUState.
   * The breakpoint is auto-disarmed after the run so normal stepping resumes.
   */
  /**
   * Drive `_retro_run()` in a tight loop while making THIS call the sole driver
   * of the core. If a playtest window is open, its 60fps setInterval tick is
   * ALSO calling stepFrames(1) on this same shared host - two drivers racing
   * would let the tick step past a breakpoint between our iterations and corrupt
   * frame timing. The playtest tick skips stepping whenever `status.paused`, so
   * we mark the host paused for the duration (and restore the prior state after),
   * giving us exclusive control. We drive `_retro_run()` directly here rather
   * than via stepFrames() precisely because stepFrames() no-ops while paused.
   * The window keeps RENDERING the frozen frame, so the human still sees state.
   * @param {(i:number)=>boolean} body called per frame; return true to stop early.
   * @param {number} maxFrames
   * @returns {number} frames actually run
   */
  _runFramesExclusive(body, maxFrames) {
    this._needMod();
    // Suspend ONLY the playtest window's render-tick stepping for the duration -
    // not `status.paused` (the agent's pause is a separate concept, and the core
    // run must be identical whether or not the user paused). The playtest tick
    // checks `_renderTickSuspended` and renders-only while it's set; we own the
    // core's frame advance here so the two never race past a breakpoint.
    const prevSuspended = this._renderTickSuspended;
    this._renderTickSuspended = true;
    let framesRun = 0;
    try {
      for (let i = 0; i < maxFrames; i++) {
        this._runCore();
        this.status.frameCount++;
        framesRun++;
        if (body(i)) break;
      }
    } finally {
      this._renderTickSuspended = prevSuspended;
      if (this.state.lastFrame) {
        this.status.fbWidth = this.state.lastFrame.width;
        this.status.fbHeight = this.state.lastFrame.height;
      }
    }
    return framesRun;
  }

  runUntilPC(address, maxFrames = 600) {
    this._needMod();
    this._needMedia();
    if (!this.pcBreakSupported()) {
      throw new Error("PC breakpoint not supported by this core (Genesis today; other cores as patched).");
    }
    this.setPCBreak(address, true, false);
    let hit = false;
    let framesRun = 0;
    try {
      framesRun = this._runFramesExclusive(() => {
        if (this.getPCBreak(false).hit) { hit = true; return true; }
        return false;
      }, maxFrames);
    } finally {
      // Disarm so subsequent stepFrames/runUntil* run normally.
      this.setPCBreak(0, false, false);
    }
    const st = this.getPCBreak(true); // read final state + clear hit
    return {
      hit,
      frame: this.status.frameCount,
      framesRun,
      ...(hit ? { pc: st.lastPC, hits: st.hits } : {}),
    };
  }

  /**
   * Run until a watched address is READ (or maxFrames elapse). Unlike the PC
   * break this does NOT freeze mid-frame - it records the reading PC and the run
   * completes the frame it was found in. Returns { hit, frame, pc?, value?, hits? }.
   */
  runUntilRead(address, maxFrames = 600) {
    this._needMod();
    this._needMedia();
    if (!this.readWatchSupported()) {
      throw new Error("read watchpoint not supported by this core (Genesis today; other cores as patched).");
    }
    this.setReadWatch(address, true);
    let hit = false;
    let framesRun = 0;
    try {
      framesRun = this._runFramesExclusive(() => {
        if (this.getReadWatch(false).hits > 0) { hit = true; return true; }
        return false;
      }, maxFrames);
    } finally {
      this.setReadWatch(0, false);
    }
    const st = this.getReadWatch(true);
    return {
      hit,
      frame: this.status.frameCount,
      framesRun,
      ...(hit ? { pc: st.lastPC, value: st.lastValue, hits: st.hits } : {}),
    };
  }

  /**
   * Execute exactly ONE CPU instruction and stop (single-step). Freezes the CPU
   * right after the stepped instruction. Returns { pc } - the PC the CPU is now
   * poised at. Note: a frame may advance other subsystems; this is a CPU-level
   * single-step, the finest granularity the core exposes.
   */
  stepInstruction() {
    this._needMod();
    this._needMedia();
    if (!this.pcBreakSupported()) {
      throw new Error("single-step not supported by this core (Genesis today; other cores as patched).");
    }
    this.setPCBreak(0, false, true); // step mode (one-shot)
    // Exclusive driver (suspends the playtest tick); the step fires on the very
    // next instruction, so one frame is more than enough for the core to dispatch
    // it. Stop after that one frame regardless.
    this._runFramesExclusive(() => true, 1);
    const st = this.getPCBreak(true);
    return { pc: st.lastPC, hit: st.hit };
  }

  // ── Register write + callSubroutine (item 1) ────────────────────────────────
  // romdev reg-id convention (stable across all patched cores): for the m68k
  // family 0..7=D0..D7, 8..15=A0..A7, 16=PC, 17=SR, 18=SP. Other CPU families map
  // their own registers onto the same id space (documented per core).

  /** True when this core build exposes register-write + callSubroutine. */
  setRegSupported() {
    const mod = this.mod;
    return !!(mod && typeof mod._romdev_setreg === "function" && typeof mod._romdev_getreg === "function");
  }

  /** Write one CPU register by romdev reg-id. */
  setReg(regId, value) {
    const mod = this._needMod();
    if (typeof mod._romdev_setreg !== "function") {
      throw new Error("register write not supported by this core (rebuild with romdev_setreg).");
    }
    mod._romdev_setreg(regId | 0, value >>> 0);
  }

  /** Read one CPU register by romdev reg-id. */
  getReg(regId) {
    const mod = this._needMod();
    if (typeof mod._romdev_getreg !== "function") {
      throw new Error("register read not supported by this core (rebuild with romdev_getreg).");
    }
    return mod._romdev_getreg(regId | 0) >>> 0;
  }

  /**
   * Call a subroutine in the live core and run until it returns: set the given
   * registers (by romdev reg-id), push a SENTINEL return address on the stack,
   * set PC, then run with a PC breakpoint armed on the sentinel until the routine
   * RTSes back to it. Sandboxed by default - snapshots full core state first and
   * restores it after, so the live game is untouched (the dst buffer the routine
   * wrote is captured into a savestate-independent copy? no - it lives in core
   * RAM; the caller reads it via readMemory BEFORE restore by passing a `capture`
   * callback). Returns { returned, framesRun, finalRegs } (+ whatever `capture`
   * returns). The general primitive behind decompressWith / "drive the ROM's own
   * codec." regIds map per the convention above. sentinelPC must be an address
   * that won't otherwise be executed (default: 0 - the ROM's reset/0 vector area,
   * unlikely mid-run; override if it collides).
   *
   * @param {object} a
   * @param {number} a.pc            entry PC of the subroutine
   * @param {Record<number,number>} a.regs  reg-id → value to set before the call
   * @param {number} [a.spReg=18]    the reg-id of the stack pointer (m68k: 18)
   * @param {number} [a.pcReg=16]    the reg-id of the program counter (m68k: 16)
   * @param {number} [a.sentinelPC=0] return address pushed on the stack (4 bytes for m68k)
   * @param {number} [a.sentinelBytes=4] how wide the return address is on the stack
   * @param {number} [a.maxFrames=600] cap so a runaway can't hang
   * @param {boolean} [a.sandbox=true] snapshot+restore around the call
   * @param {(host:LibretroHost)=>any} [a.capture] read result from core RAM BEFORE restore
   */
  callSubroutine(a) {
    this._needMod();
    this._needMedia();
    if (!this.setRegSupported()) {
      throw new Error("cpu({op:'call'}) not supported by this core (rebuild with romdev_setreg/romdev_getreg).");
    }
    if (!this.pcBreakSupported()) {
      throw new Error("cpu({op:'call'}) needs the PC breakpoint (romdev_pcbreak) too.");
    }
    const prof = this._cpuCallProfile();
    // callMode selects the return size for CPUs with both a short + long call
    // (65816 jsr/rts=2 vs jsl/rtl=3). Default keeps the profile's retBytes.
    const callMode = a.callMode;
    const modeRetBytes = callMode === "jsr" ? prof.jsrRetBytes
      : callMode === "jsl" ? prof.jslRetBytes : undefined;
    const {
      pc, regs = {}, spReg = prof.spReg, pcReg = prof.pcReg, sentinelPC = prof.defaultSentinel,
      sentinelBytes = (modeRetBytes ?? prof.retBytes), maxFrames = 600, sandbox = true, capture,
      // pure: step ONLY the active CPU (no frame machinery - VDP lines, co-CPU,
      // interrupt raising). Without it, each "frame" of the call runs the
      // game's OWN per-frame logic concurrently (VBlank handlers via RAM
      // vectors etc.), which can stomp the buffer the driven routine is
      // writing, so a CORRECT codec reimplementation can look wrong when
      // diffed against that output. gpgx (Genesis/SMS/GG) only.
      pure = false,
      // presetMemory: [{addr, bytes}] CPU-space writes applied before the call
      // (codecs that read a global from RAM - a dest stride, a mode flag, etc).
      presetMemory = [],
      // stopAtPC: an additional PC to halt on (returns partial output even if the
      // routine never reaches the sentinel). Use for "run into the codec, stop at
      // a known mid-point, see what it produced so far."
      stopAtPC,
      // maxInstructions: the instruction watchdog budget - the real cap that
      // catches a runaway, whether it's a tight infinite loop OR a wrong-setup
      // entry (e.g. a WRAPPER PC with a bad source) that falls back into the
      // game's own main loop and free-runs forever instead of returning.
      //
      // The budget MUST trip BEFORE maxFrames is exhausted on such a free-run -
      // otherwise the run silently hits maxFrames and the agent can't tell
      // "wrong entry" from "legitimately long." Two failure modes the default
      // has to dodge, and why it's PER-CPU rather than a flat constant:
      //   • too LOW relative to a real codec → cuts off a legit decompress.
      //   • too HIGH relative to maxFrames-worth of execution → never trips
      //     before the frame cap. A flat 4M does this on the ~1MHz 8-bit CPUs
      //     (6507/6510 run only ~3-3.8M instructions in 600 frames), so the
      //     watchdog could never fire there.
      // Derive it from the CPU's instrPerFrame (set in _cpuCallProfile): 80% of
      // maxFrames-worth, capped at 4M for the fast cores (GBA/Genesis). Any real
      // decompressor finishes in <~1M instructions on every one of these CPUs,
      // so even the slow-CPU floor (~2.9M for c64/atari2600) keeps 2-3x headroom
      // while guaranteeing the watchdog beats the frame cap. Callers who KNOW a
      // routine is genuinely huge pass an explicit maxInstructions to override.
      maxInstructions = Math.max(
        200_000,
        Math.min(4_000_000, Math.floor(maxFrames * (prof.instrPerFrame ?? 50000) * 0.8)),
      ),
    } = a;

    const snapshot = sandbox ? this.serializeState() : null;
    // Even with sandbox:false, remember the CPU context so an UNBALANCED call can
    // be undone.
    //
    // The setup permanently mutates the interrupted machine: it pushes a sentinel
    // return address onto the game's own stack, lowers SP by that width, and
    // overwrites PC (plus any caller-supplied regs). When the callee reaches its
    // rts that all unwinds - the sentinel is popped, SP balances, and resuming is
    // safe. When the run is cut short (stopAtPC, or a watchdog stop mid-routine)
    // NONE of it unwinds: the sentinel stays on the stack along with whatever the
    // callee had pushed so far, and SP is left metres below where the interrupted
    // code expects it. Resuming then makes the game's own `pla/pla/rts` pop
    // garbage and execute into RAM.
    //
    // Measured on nestest/fceumm: a stopAtPC call drops S from $FD to $0A and it
    // STAYS there. A reported session saw $F5 -> $F3 and crashed with the PC
    // spinning at $0224 - the same failure, and `finalRegs` reporting the lower S
    // was accurate, not a capture-before-final-pop artifact.
    //
    // sandbox:false exists so the caller can read the RAM the routine wrote, which
    // a full state restore would throw away. Restoring only the REGISTER file
    // keeps that: RAM side effects survive, the stack pointer goes back.
    const cpuContext = (!sandbox && this._captureCallRegs) ? this._captureCallRegs(prof) : null;
    let captured, returned = false, framesRun = 0, watchdogTripped = false, stoppedAtPC = false;
    let contextRestored = false;
    let pureMode = null;
    try {
      // Apply pre-call memory writes (CPU-space).
      for (const m of presetMemory) {
        const bytes = m.bytes instanceof Uint8Array ? m.bytes
          : new Uint8Array((m.hex || "").match(/../g)?.map((h) => parseInt(h, 16)) || []);
        if (bytes.length) this.writeMemoryCpuAddr(m.addr >>> 0, bytes);
      }
      // Set caller-supplied registers.
      // regs accepts NAMES ('a','x','y','p','sp',..., per the platform's regNames
      // map) OR raw numeric ids; without a 65816 reg-id table a
      // caller couldn't preset A without guessing. A name with no mapping, or a
      // non-numeric key on a platform without regNames, throws clearly.
      for (const [key, val] of Object.entries(regs)) {
        let id = Number(key);
        if (Number.isNaN(id)) {
          const mapped = prof.regNames?.[String(key).toLowerCase()];
          if (mapped == null) {
            const known = prof.regNames ? Object.keys(prof.regNames).join(", ") : "(numeric ids only on this platform)";
            throw new Error(`cpu({op:'call'}): unknown register '${key}'. Use a numeric reg-id or one of: ${known}.`);
          }
          id = mapped;
        }
        this.setReg(id, val);
      }
      // Push the sentinel return address per the CPU's stack discipline, then set
      // SP + PC. The return address width + push direction + byte order all come
      // from the per-CPU profile (m68k pushes 4 BE bytes, predecrement; the 6502
      // pushes 2 bytes high-then-low at $0100+SP and SP grows DOWN; SM83 pushes 2
      // LE bytes predecrement; 65816 RTL pops 3 bytes).
      let sp = this.getReg(spReg) >>> 0;
      // The 6502/65816 RTS/RTL return to (popped address + 1) - they push PC-1. So
      // to land the run on `sentinelPC`, push sentinelPC + retAdjust (-1 there, 0
      // for m68k RTS / SM83 RET / Z80 RET which return to the exact pushed addr).
      const pushed = (sentinelPC + (prof.retAdjust ?? 0)) >>> 0;
      const buf = new Uint8Array(sentinelBytes);
      if (prof.retBigEndian) {
        for (let i = 0; i < sentinelBytes; i++) buf[i] = (pushed >>> (8 * (sentinelBytes - 1 - i))) & 0xFF;
      } else {
        for (let i = 0; i < sentinelBytes; i++) buf[i] = (pushed >>> (8 * i)) & 0xFF;
      }
      if (prof.stackPage !== undefined) {
        // 6502/65816-style page stack: bytes go at $page + SP, SP decremented after
        // each byte (push order = the bytes as written, SP ends below them).
        const base = prof.stackPage;
        let s = sp & 0xFF;
        for (let i = 0; i < sentinelBytes; i++) {
          this.writeMemoryCpuAddr(base + s, buf.subarray(i, i + 1));
          s = (s - 1) & 0xFF;
        }
        this.setReg(spReg, s);
      } else {
        // Predecrement stack (m68k/SM83): SP -= width, write the block, set SP.
        sp = (sp - sentinelBytes) >>> 0;
        this.writeMemoryCpuAddr(sp, buf);
        this.setReg(spReg, sp);
      }
      this.setReg(pcReg, pc >>> 0);

      // Arm the instruction watchdog so a runaway codec force-stops mid-frame
      // instead of hanging the WASM (the core check between frames can't catch a
      // tight infinite loop). The breakpoint stops on the sentinel return; if
      // `stopAtPC` is given we break THERE instead (run-to-a-mid-point + return
      // partial). The watchdog catches everything else.
      this.setWatchdog(maxInstructions);
      const target = (stopAtPC !== undefined ? stopAtPC : sentinelPC) >>> 0;
      this.setPCBreak(target, true, false);
      let finalState = null;
      let irqBlocked = false;
      try {
        if (pure && this.runPureSupported()) {
          // STRONGEST pure mode (gpgx): step ONLY the CPU - no frame machinery
          // at all. Mask m68k interrupts so a PENDING VINT raised before the
          // call can't redirect entry (no NEW interrupts are raised - the
          // system loop never runs). The sandbox restore (or the game's own
          // RTE discipline) makes the IPL change invisible afterward.
          pureMode = "cpu-only";
          if (this.status.platform === "genesis") {
            this.setReg(17, (this.getReg(17) | 0x0700) & 0xFFFF);
          }
          // Drive the CPU in cycle chunks, checking the sentinel/watchdog
          // between chunks. The watchdog bounds total instructions; the chunk
          // cap is only a backstop against a watchdog-less older core.
          const CHUNK_CYCLES = 1_000_000;
          const maxChunks = 512;
          for (let i = 0; i < maxChunks; i++) {
            this.mod._romdev_run_pure(CHUNK_CYCLES);
            const st = this.getPCBreak(false);
            if (st.hit) {
              finalState = st;
              if (st.watchdog) watchdogTripped = true;
              else if (stopAtPC !== undefined) stoppedAtPC = true;
              else returned = true;
              break;
            }
          }
        } else {
          if (pure) {
            // INTERRUPT-BLOCKED pure mode (every other core): the frame
            // machinery still runs (video/timers advance - harmless, they
            // don't write game RAM), but interrupt DELIVERY is suppressed, so
            // no game handler can execute. The only running game code is the
            // routine we called - the same guarantee that matters for the
            // output buffer. The 2600's 6507 has no interrupt lines at all,
            // so every call there is pure by hardware.
            if (this.irqBlockSupported()) {
              this.setIrqBlock(true);
              irqBlocked = true;
              pureMode = "irq-blocked";
            } else if (this.status.platform === "atari2600") {
              pureMode = "no-interrupts";
            } else {
              throw new Error("cpu({op:'call', pure:true}) not supported by this core build (needs the romdev_irqblock_set export - update the core package).");
            }
          }
          framesRun = this._runFramesExclusive(() => {
            const st = this.getPCBreak(false);
            if (st.hit) {
              finalState = st;
              if (st.watchdog) watchdogTripped = true;
              else if (stopAtPC !== undefined) stoppedAtPC = true;
              else returned = true;
              return true;
            }
            return false;
          }, maxFrames);
        }
      } finally {
        if (irqBlocked) { try { this.setIrqBlock(false); } catch { /* core gone */ } }
        this.setPCBreak(0, false, false);
        this.setWatchdog(0);
        if (!finalState) finalState = this.getPCBreak(true); else this.getPCBreak(true);
      }
      // Capture the result from core RAM BEFORE any restore - always, so a partial
      // (watchdog/stopAtPC) result still hands back whatever the codec wrote.
      if (capture) captured = capture(this);
      // Read the final register file + PC for progress reporting (entry-exact when
      // the breakpoint fired before-dispatch, which is the m68k default).
      let finalPC = finalState && finalState.lastPC != null ? finalState.lastPC : null;
      let finalRegs = null;
      // Use the platform's REAL register file (getCPUState decodes per-core: A/X/Y/
      // P/DB/DP on 65816, D0-D7/A0-A7 on m68k, ...). The old _readCallRegs hardcoded
      // m68k names {D0,D1,A0,A1,PC,SP}, so on a 65816 core the values came back
      // under WRONG labels - a caller couldn't read A/X/Y/P. Fall
      // back to the raw m68k-id read only if the per-core decode is unavailable.
      try {
        const st = getCPUState(this, this._loadArgs?.platform);
        if (st && st.registers) finalRegs = st.registers;
      } catch { /* fall through */ }
      if (!finalRegs) { try { finalRegs = this._readCallRegs(); } catch { /* best effort */ } }
      this._lastCallResult = { finalPC, finalRegs };
    } finally {
      if (snapshot) this.unserializeState(snapshot);
      else if (cpuContext && !returned) {
        // The call was cut short, so nothing unwound the sentinel push or the
        // callee's own pushes. Put the register file back (SP above all) so the
        // interrupted code can still resume; the RAM the routine wrote - the
        // reason for sandbox:false - is deliberately left alone.
        contextRestored = this._restoreCallRegs(cpuContext);
      }
    }
    const fin = this._lastCallResult || {};
    return {
      returned, framesRun,
      ...(pure ? { pure: true, pureMode } : {}),
      ...(watchdogTripped ? { watchdog: true, reason: "watchdog: hit the instruction budget (likely a runaway loop - wrong A0/regs, a needed preset, or legitimately huge; raise maxInstructions or check the entry setup)" } : {}),
      ...(stoppedAtPC ? { stoppedAtPC: "$" + (stopAtPC >>> 0).toString(16).toUpperCase() } : {}),
      ...(fin.finalPC != null ? { finalPC: "$" + fin.finalPC.toString(16).toUpperCase(), finalPCRaw: fin.finalPC } : {}),
      ...(fin.finalRegs ? { finalRegs: fin.finalRegs } : {}),
      ...(contextRestored
        ? {
            cpuContextRestored: true,
            cpuContextNote:
              "This call did NOT reach its return, so the sentinel push and the callee's own pushes were still on the stack. " +
              "The CPU register file (SP/PC and the general-purpose regs) has been restored to its pre-call values so the " +
              "interrupted code can resume - without this, the game's next rts pops garbage and executes into RAM. " +
              "RAM written by the routine is deliberately NOT rolled back: reading it is the point of sandbox:false. " +
              "finalRegs above is the state AT the stop (what the routine had done), not the restored state.",
          }
        : {}),
      ...(captured !== undefined ? { captured } : {}),
    };
  }

  /**
   * Snapshot the CPU registers callSubroutine disturbs, so a call that never
   * reached its rts can be undone without discarding the RAM it wrote.
   *
   * SP and PC are the load-bearing ones - an unbalanced SP is what makes the
   * resumed game pop garbage - but the caller may also have preset A/X/Y/etc,
   * and leaving those changed is its own quiet corruption. Reg-ids come from the
   * per-CPU profile, so this stays correct across 6502/65816/m68k/SM83/ARM.
   */
  _captureCallRegs(prof) {
    const ids = new Set([prof.spReg, prof.pcReg]);
    // The general-purpose file, where the core exposes it. Best-effort: a core
    // that refuses an id simply isn't restored for that one.
    for (const id of Object.values(prof.regNames ?? {})) ids.add(id);
    const out = [];
    for (const id of ids) {
      if (id == null) continue;
      try { out.push([id, this.getReg(id) >>> 0]); } catch { /* not exposed */ }
    }
    return out.length ? out : null;
  }

  /** Put back what _captureCallRegs took. */
  _restoreCallRegs(saved) {
    if (!saved) return false;
    let restored = false;
    for (const [id, val] of saved) {
      try { this.setReg(id, val); restored = true; } catch { /* skip */ }
    }
    return restored;
  }

  /** Read the small set of registers most useful for callSubroutine progress
   *  reporting (m68k A0/A1/D0/D1 + PC/SP), by reg-id, best-effort. */
  _readCallRegs() {
    const out = {};
    const ids = { D0: 0, D1: 1, A0: 8, A1: 9, PC: 16, SP: 18 };
    for (const [name, id] of Object.entries(ids)) {
      try { out[name] = "0x" + (this.getReg(id) >>> 0).toString(16).toUpperCase(); } catch { /* skip */ }
    }
    return out;
  }

  /**
   * Per-CPU calling profile for callSubroutine: how the stack/return work for the
   * loaded platform's CPU. reg-ids match each core's romdev_setreg convention.
   *  - retBytes: width of the return address pushed (RTS/RTL pop width)
   *  - retBigEndian: byte order of the pushed return address
   *  - stackPage: if set, a page-relative stack ($0100 for 6502) - SP is an 8-bit
   *    index into that page (push writes at page+SP, decrement); if undefined the
   *    stack is a full predecrement stack (m68k/SM83) addressed by SP directly.
   *  - ramMask / ramRegion: CPU-addr → memory region mapping for the stack writes.
   */
  _cpuCallProfile() {
    const p = this.status.platform;
    // `instrPerFrame`: a CONSERVATIVE estimate of how many instructions one frame
    // of this CPU executes (clock ÷ avg-cycles-per-instr ÷ ~60fps). Used to size
    // the callSubroutine watchdog budget so it trips BEFORE the per-frame cap even
    // on the slow ~1MHz 8-bit CPUs (a fixed 4M never trips inside 600 frames on a
    // 6507/6510 - only ~3-3.8M instructions run in 600 frames there). Real codecs
    // finish in <~1M instructions on any of these, so 0.8×maxFrames×instrPerFrame
    // still clears a legit decompress with margin. See the watchdog budget below.
    switch (p) {
      case "genesis": case "megadrive": case "md":
        // m68k: SP=18, PC=16; RTS pops a 4-byte big-endian return; work RAM
        // $FF0000-$FFFFFF → system_ram (& 0xFFFF). Sentinel 0 (vector area).
        // 7.67MHz / ~10 cyc/instr / 60 ≈ 12.8k; use 50k (tight loops are denser).
        return { spReg: 18, pcReg: 16, retBytes: 4, retBigEndian: true, defaultSentinel: 0, ramMask: 0xFFFF, instrPerFrame: 50000 };
      case "nes": case "atari2600": case "atari7800": case "lynx": case "c64": case "pce": case "gametank":
        // 6502/65C02/HuC6280/6510: A=0,X=1,Y=2,P=3,SP=4,PC=16. RTS pops 2 bytes
        // (PCL,PCH) from the $0100 page. system_ram is the low RAM; the stack page
        // $0100-$01FF maps to system_ram offset 0x100-0x1FF on most of these.
        // The slowest cores live here (atari2600 6507 ~1.19MHz, c64 6510 ~1MHz):
        // ~5-6k instr/frame → 600 frames ≈ 3-3.8M, BELOW a flat 4M. 6k keeps the
        // per-CPU budget under the frame cap so the watchdog actually trips.
        return { spReg: 4, pcReg: 16, retBytes: 2, retBigEndian: true, defaultSentinel: 0, stackPage: 0x100, ramMask: 0xFFFF, retAdjust: -1, instrPerFrame: 6000,
          regNames: { a: 0, x: 1, y: 2, p: 3, sp: 4, s: 4, pc: 16 } };
      case "gb": case "gbc":
        // SM83: PC=16, SP=18. CALL/RET push 2 little-endian bytes, predecrement
        // SP. Stack lives in WRAM ($C000-$DFFF, also high RAM); SP & 0x1FFF →
        // system_ram (the 8KB WRAM window). Sentinel 0 (rst vector area).
        // 4.19MHz / ~10 cyc / 60 ≈ 7k.
        return { spReg: 18, pcReg: 16, retBytes: 2, retBigEndian: false, defaultSentinel: 0, ramMask: 0x1FFF, instrPerFrame: 8000 };
      case "snes":
        // 65816: A=0,X=1,Y=2,P=3,S=4,DB=5,D=6,PC=16. retBytes DEFAULTS to 3 for a
        // JSL/RTL callee; a JSR/RTS callee pushes only 2 (PCL,PCH) - pass
        // callMode:'jsr' to size the sentinel/return-pop to 2 (otherwise a
        // plain jsr helper "returns" 1 byte off into vector-stub land). The
        // 65816 stack is in bank 0; WRAM low mirror.  ~3.58MHz / ~6 cyc / 60 ≈ 10k.
        return { spReg: 4, pcReg: 16, retBytes: 3, retBigEndian: false, defaultSentinel: 0, ramMask: 0x1FFF, retAdjust: -1, instrPerFrame: 12000,
          regNames: { a: 0, x: 1, y: 2, p: 3, s: 4, sp: 4, db: 5, d: 6, dp: 6, pc: 16 },
          jsrRetBytes: 2, jslRetBytes: 3 };
      case "sms": case "gg": case "msx":
        // Z80: PC=16, SP=18. CALL/RET push 2 LE bytes predecrement. Work RAM
        // window varies (SMS $C000-$DFFF → sms low RAM); SP & 0x1FFF.
        // 3.58MHz / ~7 cyc / 60 ≈ 8.5k (tight JR-loops denser → use 7k floor).
        // NOTE: on SMS/GG the Z80 is the active CPU and the gpgx watchdog counter
        // is wired into z80_run as of the matching core patch (was m68k-only).
        return { spReg: 18, pcReg: 16, retBytes: 2, retBigEndian: false, defaultSentinel: 0, ramMask: 0x1FFF, instrPerFrame: 7000 };
      case "gba":
        // ARM7TDMI: SP=r13 (reg-id 13), PC=r15 (reg-id 15). No implicit return-on-
        // stack (BL uses LR). callSubroutine on ARM would set LR=sentinel instead
        // of pushing - handled by the ARM branch (lrReg). EWRAM mapping.
        // 16.78MHz / ~2 cyc / 60 ≈ 140k → the fixed 4M cap applies first.
        return { spReg: 13, pcReg: 15, retBytes: 4, retBigEndian: false, defaultSentinel: 0, ramMask: 0x3FFFF, lrReg: 14, instrPerFrame: 140000 };
      default:
        // Unknown - m68k-shaped fallback (Genesis defaults).
        return { spReg: 18, pcReg: 16, retBytes: 4, retBigEndian: true, defaultSentinel: 0, ramMask: 0xFFFF, instrPerFrame: 50000 };
    }
  }

  /** Write bytes to a CPU address, resolving the platform's CPU-space→region map
   *  (used by callSubroutine to seed the stack). Uses the per-CPU profile's mask. */
  writeMemoryCpuAddr(cpuAddr, bytes) {
    const prof = this._cpuCallProfile();
    const off = (cpuAddr & (prof.ramMask ?? 0xFFFF)) >>> 0;
    this.writeMemory("system_ram", off, bytes);
  }

  // ── Range watch + PC coverage (item 2, discovery) ───────────────────────────

  /** True when this core exposes the range watch + coverage log. */
  rangeWatchSupported() {
    const mod = this.mod;
    return !!(mod && typeof mod._romdev_range_set === "function" && typeof mod._romdev_cov_set === "function");
  }

  /**
   * Run `frames` frames logging EVERY read/write touching [lo,hi] (mode 1=read,
   * 2=write, 3=both) - the list-all-hits discovery tool. Returns
   * { events:[{pc,address,value}], total, stored, truncated }.
   */
  watchRange(lo, hi, mode, frames) {
    const mod = this._needMod();
    this._needMedia();
    if (!this.rangeWatchSupported()) throw new Error("range watch not supported by this core.");
    // SNES WRAM low-mirror canonicalization (see _canonWatchAddress): live
    // accesses arrive at the hook in $7E form, so a raw $0200-$0220 range
    // would never match. Only shift the range when BOTH ends canonicalize
    // (a range straddling the mirror boundary stays literal).
    const cl = this._canonWatchAddress(lo), ch = this._canonWatchAddress(hi);
    if (cl !== lo && ch !== hi) { lo = cl; hi = ch; }
    const m = mode === "read" ? 1 : mode === "write" ? 2 : 3;
    mod._romdev_range_set(lo >>> 0, hi >>> 0, m, 1);
    try {
      this._runFramesExclusive(() => false, frames);
    } finally {
      // leave armed=0 after draining
    }
    // Drain: out2=[total,stored]; out=packed triples.
    const CAP = 4096;
    const outPtr = mod._malloc(CAP * 3 * 4);
    const out2Ptr = mod._malloc(8);
    try {
      const n = mod._romdev_range_get(outPtr, CAP, out2Ptr);
      const out2 = new Uint32Array(mod.HEAPU8.buffer, out2Ptr, 2);
      const total = out2[0], stored = out2[1];
      const u = new Uint32Array(mod.HEAPU8.buffer, outPtr, n * 3);
      const events = [];
      for (let i = 0; i < n; i++) events.push({ pc: u[i * 3], address: u[i * 3 + 1], value: u[i * 3 + 2] & 0xFF });
      mod._romdev_range_set(0, 0, 0, 0); // disarm
      return { events, total, stored, truncated: total > stored };
    } finally {
      mod._free(outPtr); mod._free(out2Ptr);
    }
  }

  /**
   * Run `frames` frames recording every DISTINCT PC executed within [lo,hi] - the
   * coverage trace ("what code runs here?"). Returns { pcs:[...], distinct, total, truncated }.
   */
  /** True when this core build exposes the exact coverage bitmap. */
  pcBitmapSupported() {
    const mod = this.mod;
    return !!(mod && typeof mod._romdev_covbits_set === "function" && typeof mod._romdev_covbits_get === "function");
  }

  /**
   * log2 of the coarsest PC granularity that still gives every instruction of
   * the loaded platform's CPU its own bit: 2 (word) for MIPS, 1 (halfword) for
   * the 68000 / Thumb / SH-4 machines, 0 (byte) for every byte-addressed CPU
   * (6502, Z80, SM83, 65816, HuC6280, W65C02) and when the platform is unknown.
   */
  pcAlignShift() {
    const p = this.status.platform;
    if (p === "n64" || p === "ps1" || p === "psp") return 2;
    if (p === "genesis" || p === "gba" || p === "dreamcast" || p === "sync32") return 1;
    return 0;
  }

  /**
   * Run `frames` frames recording EVERY executed PC in [lo, hi) as one bit per
   * PC at (1 << shift) bytes - exact, uncapped, O(1) per instruction. `shift`
   * defaults to pcAlignShift() for the loaded platform. Returns
   * { pcs:number[], distinct, total, words, lo, hi, shift, granularityBytes, exact }
   * where `shift`/`granularityBytes` are what the core recorded at and `exact`
   * is false only when a caller asked for a granularity coarser than the CPU's
   * instruction alignment (adjacent instructions then share a bit).
   */
  logPCBitmap(lo, hi, frames, opts = {}) {
    const mod = this._needMod();
    this._needMedia();
    if (!this.pcBitmapSupported()) throw new Error("PC coverage bitmap not supported by this core.");
    const wanted = opts.shift ?? this.pcAlignShift();
    mod._romdev_covbits_set(lo >>> 0, hi >>> 0, 1, wanted >>> 0);
    this._runFramesExclusive(() => false, frames);
    const words = mod._romdev_covbits_get(0, 0, 0);
    const outPtr = mod._malloc(Math.max(4, words * 4));
    const out2Ptr = mod._malloc(12);
    try {
      mod._romdev_covbits_get(outPtr, words, out2Ptr);
      const out2 = new Uint32Array(mod.HEAPU8.buffer, out2Ptr, 3);
      const total = out2[0], distinct = out2[1], shift = out2[2];
      const bits = new Uint32Array(mod.HEAPU8.buffer, outPtr, words);
      const pcs = [];
      for (let w = 0; w < words; w++) {
        let v = bits[w];
        while (v) { const b = 31 - Math.clz32(v & -v); pcs.push((lo + ((w * 32 + b) << shift)) >>> 0); v &= v - 1; }
      }
      mod._romdev_covbits_set(0, 0, 0, 0); // disarm (keeps the buffer for reuse)
      return { pcs, distinct, total, words, lo: lo >>> 0, hi: hi >>> 0, shift, granularityBytes: 1 << shift, exact: shift <= this.pcAlignShift() };
    } finally {
      mod._free(outPtr); mod._free(out2Ptr);
    }
  }

  // ── instruction trace (free-running, exact) ────────────────────────────────
  // Every EXECUTED instruction's pc (and the core's clock at dispatch) in
  // order, recorded by the core while it runs normally. stepInstruction is not
  // a substitute: it freezes the CPU while the rest of the machine finishes the
  // frame, so consecutive stepped instructions are a frame apart in machine
  // time and every interrupt/poll lands somewhere else.

  /** True when this core build records the instruction trace (romdev_trace_*). */
  traceSupported() {
    const mod = this.mod;
    return !!(mod && typeof mod._romdev_trace_set === "function" && typeof mod._romdev_trace_info === "function");
  }

  /**
   * Which dispatching CPUs the trace records for the loaded platform: bit 0 =
   * the main CPU. genesis_plus_gx dispatches its Z80 as cpu 1, which is the
   * MAIN CPU on SMS / Game Gear.
   */
  traceCpuMask() {
    const p = this.status.platform;
    return p === "sms" || p === "gg" || p === "sg1000" ? 2 : 1;
  }

  /**
   * Arm (restart) or disarm the trace. The count restarts at 0.
   * `registers:true` adds the core's per-instruction register columns
   * (traceRegisterNames()) where the core provides them.
   * @param {{capacity?:number, enabled?:boolean, cpuMask?:number, registers?:boolean}} [o]
   * @returns {number} the ring capacity allocated (entries)
   */
  setTrace({ capacity = 1 << 20, enabled = true, cpuMask, registers = false } = {}) {
    const mod = this._needMod();
    if (!this.traceSupported()) throw new Error("this core build does not record an instruction trace (rebuild with romdev_trace_* exports).");
    if (typeof mod._romdev_trace_regs === "function") mod._romdev_trace_regs(registers ? 1 : 0);
    return mod._romdev_trace_set(capacity >>> 0, enabled ? 1 : 0, (cpuMask ?? this.traceCpuMask()) >>> 0) >>> 0;
  }

  /** Names of the register columns this core records with setTrace({registers:true}). */
  traceRegisterNames() {
    const p = this.status.platform;
    if (p === "gba") return [...Array.from({ length: 16 }, (_, i) => `r${i}`), "cpsr"];
    // gambatte: af (A << 8 | F) is the fifth column; an older build records
    // four and readTrace keeps only the columns the core wrote
    if (p === "gb" || p === "gbc") return ["sp", "hl", "bc", "de", "af"];
    if (p === "nes") return ["a", "x", "y", "s", "p"];
    // genesis_plus_gx: one filler for both CPUs (17 columns); the 68000's
    // d0-d7, a0-a7 (a7 = the active stack pointer), sr, or on SMS / Game Gear
    // the Z80's (r as LD A,R reads it; af2.. = the alternate set; the rest 0).
    if (p === "genesis" || p === "md") return [...Array.from({ length: 8 }, (_, i) => `d${i}`), ...Array.from({ length: 8 }, (_, i) => `a${i}`), "sr"];
    if (p === "sms" || p === "gg") return ["af", "bc", "de", "hl", "ix", "iy", "sp", "r", "af2", "bc2", "de2", "hl2", "i"];
    // snes9x: p = the status byte as PHP pushes it, emulation flag at bit 8.
    if (p === "snes") return ["a", "x", "y", "s", "d", "db", "p"];
    return [];
  }

  /** @returns {{enabled:boolean, capacity:number, count:number, ptr:number, cpuMask:number, words:number, regs:number}} */
  traceInfo() {
    const mod = this._needMod();
    if (!this.traceSupported()) throw new Error("this core build does not record an instruction trace.");
    const p = mod._malloc(28);
    try {
      new Uint32Array(mod.HEAPU8.buffer, p, 7).fill(0);
      mod._romdev_trace_info(p);
      const u = new Uint32Array(mod.HEAPU8.buffer, p, 7);
      return { enabled: !!u[0], capacity: u[1], count: u[2], ptr: u[3], cpuMask: u[4], words: u[5] || 2, regs: u[6] };
    } finally { mod._free(p); }
  }

  /**
   * Read recorded entries [from, to) (indices since setTrace). Entries older
   * than count - capacity were overwritten; `from` is raised to the oldest
   * surviving one and `lost` says how many were asked for but gone.
   * @param {number} [from=0]
   * @param {number} [to] default: everything recorded so far
   * `regs` (when the trace was armed with registers) maps each
   * traceRegisterNames() column to a Uint32Array parallel to `pc`.
   * @returns {{from:number, to:number, lost:number, pc:Uint32Array, clock:Uint32Array, regs:Record<string,Uint32Array>|null}}
   */
  readTrace(from = 0, to) {
    const info = this.traceInfo();
    const end = Math.min(to ?? info.count, info.count);
    const oldest = Math.max(0, info.count - info.capacity);
    const start = Math.max(from, oldest);
    const n = Math.max(0, end - start);
    const W = info.words;
    const pc = new Uint32Array(n), clock = new Uint32Array(n);
    const names = W > 2 ? this.traceRegisterNames().slice(0, W - 2) : [];
    const cols = names.map(() => new Uint32Array(n));
    if (n && info.ptr) {
      const ring = new Uint32Array(this.mod.HEAPU8.buffer, info.ptr, info.capacity * W);
      for (let k = 0; k < n; k++) {
        const i = ((start + k) % info.capacity) * W;
        pc[k] = ring[i]; clock[k] = ring[i + 1];
        for (let c = 0; c < cols.length; c++) cols[c][k] = ring[i + 2 + c];
      }
    }
    const regs = names.length ? Object.fromEntries(names.map((nm, c) => [nm, cols[c]])) : null;
    return { from: start, to: start + n, lost: Math.max(0, Math.min(start, end) - from), pc, clock, regs };
  }

  logPCRange(lo, hi, frames) {
    const mod = this._needMod();
    this._needMedia();
    if (!this.rangeWatchSupported()) throw new Error("coverage trace not supported by this core.");
    mod._romdev_cov_set(lo >>> 0, hi >>> 0, 1);
    this._runFramesExclusive(() => false, frames);
    const CAP = 8192;
    const outPtr = mod._malloc(CAP * 4);
    const out2Ptr = mod._malloc(8);
    try {
      const n = mod._romdev_cov_get(outPtr, CAP, out2Ptr);
      const out2 = new Uint32Array(mod.HEAPU8.buffer, out2Ptr, 2);
      const distinct = out2[0], total = out2[1];
      const u = new Uint32Array(mod.HEAPU8.buffer, outPtr, n);
      const pcs = Array.from(u.slice(0, n));
      mod._romdev_cov_set(0, 0, 0); // disarm
      return { pcs, distinct, total, truncated: distinct > n };
    } finally {
      mod._free(outPtr); mod._free(out2Ptr);
    }
  }

  // ── Targeted VDP-DMA watch (item 3, Genesis only) ───────────────────────────

  /** True when VDP-DMA logging applies to the LOADED platform. The gpgx core
   *  exports the DMA hooks, but only GENESIS has VDP DMA - SMS/GG (also gpgx) use
   *  a different VDP with no DMA, so the hook never fires there. Gate on the
   *  loaded platform, not just the export's presence. */
  dmaWatchSupported() {
    const mod = this.mod;
    const p = this.status.platform;
    const isGenesis = p === "genesis" || p === "megadrive" || p === "md";
    return isGenesis && !!(mod && typeof mod._romdev_dmawatch_set === "function" && typeof mod._romdev_dmawatch_get === "function");
  }

  /**
   * Run `frames` frames logging every mem→VDP DMA. Returns
   * { dmas:[{vramDest, source, lengthWords, code}], total, stored, truncated }.
   * The caller filters by vramDest. Genesis-only.
   */
  watchDma(frames) {
    const mod = this._needMod();
    this._needMedia();
    if (!this.dmaWatchSupported()) throw new Error("VDP-DMA watch not supported by this core (Genesis only).");
    mod._romdev_dmawatch_set(1);
    this._runFramesExclusive(() => false, frames);
    const CAP = 1024;
    const outPtr = mod._malloc(CAP * 4 * 4);
    const out2Ptr = mod._malloc(8);
    try {
      const n = mod._romdev_dmawatch_get(outPtr, CAP, out2Ptr);
      const out2 = new Uint32Array(mod.HEAPU8.buffer, out2Ptr, 2);
      const total = out2[0], stored = out2[1];
      const u = new Uint32Array(mod.HEAPU8.buffer, outPtr, n * 4);
      const dmas = [];
      for (let i = 0; i < n; i++) dmas.push({ vramDest: u[i * 4], source: u[i * 4 + 1], lengthWords: u[i * 4 + 2], code: u[i * 4 + 3] });
      mod._romdev_dmawatch_set(0); // disarm
      return { dmas, total, stored, truncated: total > stored };
    } finally {
      mod._free(outPtr); mod._free(out2Ptr);
    }
  }

  /**
   * Per-frame VDP-DMA timeline. Steps `frames` frames ONE AT A TIME, and for
   * each frame reports how many mem→VDP DMAs fired + how many VRAM/CRAM/VSRAM
   * bytes they moved. The core's `romdev_dmawatch_set(1)` RESETS its counters
   * (see the patch), so re-arming before each single-frame step gives a clean
   * per-frame bucket with no core rebuild - the cheap derivation of "VDP/DMA
   * work per frame" the feel-diagnostics workflow needs.
   *
   * `onFrame(i)` is called at the top of each frame (before the step) so the
   * caller can drive scheduled input. Genesis-only.
   *
   * Returns { frames:[{frame, dmas, words, bytes, romBytes, ramBytes}], ... }.
   * `romBytes`/`ramBytes` split the moved bytes by source bus (ROM asset upload
   * vs the RAM→VRAM sprite/scroll refresh) so a per-frame asset-DMA spike - the
   * "I redrew a tilemap in the loop" smell - stands out from the steady refresh.
   */
  watchDmaPerFrame(frames, onFrame) {
    const mod = this._needMod();
    this._needMedia();
    if (!this.dmaWatchSupported()) throw new Error("VDP-DMA watch not supported by this core (Genesis only).");
    const CAP = 1024;
    const outPtr = mod._malloc(CAP * 4 * 4);
    const out2Ptr = mod._malloc(8);
    const isRam = (src) => (src >>> 0) >= 0xE00000;
    const out = [];
    let peakBytes = 0, peakFrame = -1, totalBytes = 0, totalDmas = 0;
    try {
      for (let i = 0; i < frames; i++) {
        if (onFrame) onFrame(i);
        mod._romdev_dmawatch_set(1);          // arm + RESET counters for this frame
        this._runFramesExclusive(() => false, 1);
        const n = mod._romdev_dmawatch_get(outPtr, CAP, out2Ptr);
        const out2 = new Uint32Array(mod.HEAPU8.buffer, out2Ptr, 2);
        const total = out2[0];                // total DMAs this frame (>= stored)
        const u = new Uint32Array(mod.HEAPU8.buffer, outPtr, n * 4);
        let words = 0, romBytes = 0, ramBytes = 0;
        for (let k = 0; k < n; k++) {
          const src = u[k * 4 + 1], len = u[k * 4 + 2];
          words += len;
          if (isRam(src)) ramBytes += len * 2; else romBytes += len * 2;
        }
        const bytes = words * 2;
        out.push({ frame: i, dmas: total, words, bytes, romBytes, ramBytes,
          ...(total > n ? { coreBufferTruncated: true } : {}) });
        totalBytes += bytes; totalDmas += total;
        if (bytes > peakBytes) { peakBytes = bytes; peakFrame = i; }
      }
      mod._romdev_dmawatch_set(0);            // disarm
      return { frames: out, totalBytes, totalDmas, peakBytes, peakFrame };
    } finally {
      mod._free(outPtr); mod._free(out2Ptr);
    }
  }

  pause() {
    this.status.paused = true;
  }

  resume() {
    this.status.paused = false;
  }

  getStatus() {
    return { ...this.status };
  }

  _needMod() {
    if (!this.mod) throw new Error("no core loaded - call loadCore first");
    return this.mod;
  }

  // Guard for every op that needs a loaded game. The bare "no media loaded"
  // left the agent guessing; this names the fix (loadMedia) and the gotcha
  // (emulator state is in-memory, so a reconnect/restart drops it). The richer
  // session-aware recovery (echoing the exact prior loadMedia call) lives at the
  // tool layer in state.js getHost(); this is the host-level twin.
  _needMedia() {
    if (!this.status.loaded) {
      throw new Error(
        "No media loaded - call loadMedia({platform, path}) before this op. " +
        "(If you DID load and hit this after a reconnect/restart, the host's in-memory " +
        "state didn't survive - re-run loadMedia with your ROM to pick back up.)",
      );
    }
  }

  /**
   * Build a friendly error message when a memory region is empty (the
   * core didn't expose it). Includes per-platform suggestions when we
   * know a sibling region likely has what the caller wanted.
   *
   * Round 26 footgun: an agent debugging GB read `video_ram` (the
   * generic libretro id 3), got "empty", and started a multi-iteration
   * "my VRAM writes are being optimized away" spiral - when in fact
   * gambatte exposes VRAM as `gb_vram`, not the generic id.
   */
  _unknownRegionError(region) {
    // A bad region name should never leave the agent guessing - list the valid
    // ones (the single source of truth, MemoryRegionToRetro) so it can pick the
    // right one. The cross-platform names (system_ram / video_ram / save_ram)
    // exist everywhere; the rest are platform-specific.
    const valid = Object.keys(MemoryRegionToRetro).sort();
    const common = valid.filter((r) => ["system_ram", "video_ram", "save_ram", "rom"].includes(r));
    return (
      `Unknown memory region '${region}'. ` +
      `Common (most platforms): ${common.join(", ")}. ` +
      `All registered region names: ${valid.join(", ")}. ` +
      `(Region availability is per platform - some names only resolve on the platform that has that hardware.)`
    );
  }

  _emptyRegionError(region) {
    const plat = this.status && this.status.platform;
    // SRAM gets a specific answer: empty save_ram almost always means
    // "this cart/system has no battery save," NOT "the core is broken."
    if (region === "save_ram") {
      if (["atari2600", "atari7800", "lynx"].includes(plat)) {
        return `'${plat}' has no cartridge battery saves (the hardware never supported them) - ` +
          `save_ram is always empty here, there's no save file to read/write.`;
      }
      if (plat === "c64") {
        return `C64 has no cartridge battery SRAM - the C64 save medium is the FLOPPY (.d64), ` +
          `not save_ram (so save_ram is empty, as expected). A game's own KERNAL SAVE writes ` +
          `into the live disk; capture it with state({op:'exportDisk', path}) (the .d64 then ` +
          `includes the saved file, re-loadable to resume). Inject an outside save with ` +
          `state({op:'importDisk', path}) or state({op:'putDiskFile', path}).`;
      }
      return `save_ram is empty on platform '${plat}': this CART has no battery save ` +
        `(check cart({op:'identify'}).saveRam.hasBattery - many ROMs use passwords or no save). ` +
        `If you expected a save, confirm the cart header marks it battery-backed. ` +
        `For a full-machine snapshot regardless of SRAM, use state({op:'save'/'load', path}).`;
    }
    // Cart WRAM: empty means the CART has no RAM at $6000, not a core fault.
    if (region === "nes_cart_ram") {
      return `nes_cart_ram is empty: this NES cart has no work RAM mapped at CPU $6000-$7FFF ` +
        `(plain NROM boards and many simple mappers have none - the game keeps all its state ` +
        `in the 2KB of system_ram). Use 'system_ram' instead. Carts that DO have WRAM report ` +
        `8192 bytes here whether or not the iNES header sets the battery flag.`;
    }

    const suggestions = {
      // platform → { generic-region-name: "use this instead" }
      gb:    { video_ram: "gb_vram",  save_ram: "save_ram (likely empty on cartless ROMs - try gb_oam / gb_io / gb_hram for non-VRAM state)" },
      gbc:   { video_ram: "gb_vram",  save_ram: "save_ram (try gb_oam / gb_io / gb_hram for non-VRAM state)" },
      sms:   { video_ram: "sms_vram (or sms_cram for palette, sms_vdp_regs for VDP regs)" },
      gg:    { video_ram: "gg_vram (or gg_cram for the 64-byte 12-bit palette, sms_vdp_regs for VDP regs)" },
      snes:  { video_ram: "snes_oam (sprite OAM), snes_cgram (palette), snes_aram (SPC700), or snes_fillram (PPU/DMA reg shadow). The libretro generic 'video_ram' id isn't wired in snes9x." },
      genesis: { video_ram: "Genesis VRAM IS exposed via 'video_ram' (gpgx) once a ROM is loaded and a frame has run - if it reads empty, step a frame first (the SAT/sprites need the game to have written VRAM). Palette/scroll/VDP regs are genesis_cram / genesis_vsram / genesis_vdp_regs. For decoded views use sprites({op:'inspect'}) / tiles({op:'png'}) / background({view:'map'}) / background({view:'renderState'})." },
      c64:   { video_ram: "c64_color_ram (1 KB) / c64_vic_regs / c64_sid_regs / c64_cia1_regs / c64_cia2_regs. The C64 has no separate VRAM - the VIC-II reads from main system_ram." },
    };
    const hint = suggestions[plat] && suggestions[plat][region];
    if (hint) {
      return `memory region '${region}' is empty on platform '${plat}'. Try: ${hint}. ` +
             `Or use tiles({op:'png'}) / background({view:'map'}) / sprites({op:'inspect'}) / palette({source:'live'}), which abstract over per-platform memory layout.`;
    }
    return `memory region '${region}' is empty (core didn't expose it on platform '${plat || "?"}'). ` +
           `If you need raw bytes, see the platform-specific regions in src/host/types.js or the inspect* tools which know the right region per platform.`;
  }
}

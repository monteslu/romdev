import { courts } from "../starters/replay.js";
import { installationStatus, installed } from "../../plugins/install.js";
import { pluginFor, fallbackFor, requirements } from "../../plugins/catalog.js";
import { CORES, listAvailableCores, resolveCore, ensureCore } from "../../cores/registry.js";
import { TOOLCHAINS } from "../../toolchains/registry.js";
import { getLanguageOptions } from "../../toolchains/index.js";
import { jsonContent, safeTool } from "../util.js";
import { CAPABILITIES, capabilitiesFor, OP_KEYS, naReason } from "../../cores/capabilities.js";
import { listToolchainsCore, installToolchainCore } from "./toolchain.js";
import { listPlatformDocsCore, getPlatformDocCore } from "./platform-docs.js";

// Per-platform quirks the agent should know up front. Surfaced via
// listPlatforms so they don't have to re-discover via failed builds.
const PLATFORM_QUIRKS = {
  snes: {
    multiBank: true,
    maxRomBytesPerBank: 32768,
    headerLocation: "$XXFFC0..$XXFFFF in bank $00 only",
    notes: [
      "asar 1.x silently crashes if `org` rewinds to a lower bank - keep org directives in monotonically increasing bank order.",
      "LoROM header at $00FFC0 must be written BEFORE any large incbin that would extend past it. See lorom_multibank.asm starter snippet.",
      "Bank $00 has only ~32 KB before the header at $FFC0. Put CHR/audio/level data in bank $01+ (org $018000).",
      "SPC700 audio chip is separate from main 65816 CPU - upload driver via IPL handshake, communicate via $2140-$2143 mailbox ports. See audio_pipeline.asm.",
      "DSP register $5C is KOFF, $6C is FLG. Many references swap them. Power-on FLG=$E0 (mute+reset). Confirmed on the bundled core.",
      "Debugging tools available: cpu({op:'read', cpu:'main'|'spc700'}), audioDebug({op:'inspect', chip:'dsp'}), sprites({op:'inspect'}), palette({source:'live'}), memory({op:'read'}) regions snes_oam/snes_cgram/snes_aram/snes_fillram.",
    ],
    starterSnippets: ["lorom_header.asm", "lorom_multibank.asm", "reset_init.asm", "nmi_safe.asm", "oam_upload.asm", "cgram_upload.asm", "vram_dma_upload.asm", "pad_read.asm", "sprite_table_populate.asm", "audio_pipeline.asm"],
  },
  genesis: {
    multiBank: false,                    // Genesis ROMs are flat 4MB max without mappers
    maxRomBytesPerBank: 4 * 1024 * 1024,
    headerLocation: "$00000100..$000001FF (256-byte ROM header after vector table at $00..$FF)",
    notes: [
      "68000 reads SSP from $00000000 and reset PC from $00000004 on power-on. Vector table fills $00-$FF (64 vectors × 4 bytes). See header.s starter snippet.",
      "ROM header at $100 must include 'SEGA MEGA DRIVE ' magic for real hardware to boot. Emulators (gpgx) tolerate its absence; cartridges don't.",
      "Z80 sound CPU is separate - sits at $A00000, has its own 8KB RAM. Bus protocol: request via $A11100, wait for grant, write code, release reset via $A11200, release bus. See z80_bootstrap.s.",
      "YM2612 FM synth + SN76489 PSG are accessed via $A04000-$A04003 and $C00011 respectively. Most games drive them from the Z80 via SMPS or similar driver.",
      "VDP at $C00000 (data) + $C00004 (control). 24 registers control video - vdp_init.s shows the standard 320×224 H40 setup.",
      "VDP DMA during ACTIVE display causes 'snow' artifacts. Only DMA during VBlank or HBlank windows. See sprite_table.s for the DMA sprite-table upload pattern.",
      "Genesis sprites use a LINKED LIST: each sprite has a link byte pointing to the next. Link 0 = end of list. Must initialize sprite 0's link even if you have just one sprite.",
      "Debugging tools available: cpu({op:'read', cpu:'main'}) for 68K, sprites({op:'inspect'}), palette({source:'live'}), audioDebug({op:'inspect', chip:'ym2612'|'psg'}), memory({op:'read'}) regions genesis_cram/genesis_vsram/genesis_vdp_regs/genesis_z80_ram/genesis_m68k.",
    ],
    starterSnippets: ["header.s", "vdp_init.s", "sprite_table.s", "nmi_safe.s", "z80_bootstrap.s"],
  },
  pce: {
    multiBank: false,                    // HuCard up to 1MB flat (no mapper for the common case)
    maxRomBytesPerBank: 8 * 1024 * 1024,
    headerLocation: "none - PCE HuCards boot from the reset vector at $FFFE (no magic header)",
    notes: [
      "Toolchain is cc65 (HuC6280 = 65C02 superset), language C by default. The conio text library is the fastest path to a visible screen - it inits the HuC6270 VDC + HuC6260 VCE and uploads a font for you.",
      "EMPTY-BSS TRAP: cc65's pce/crt0.s clears .bss with `tii ...,__BSS_SIZE__-1`. With NO globals, __BSS_SIZE__=0 → ld65 'Range error in pce/crt0.s' AND a BLACK screen. ALWAYS keep at least one (ideally 2+ byte) global/static. See the hello_pce.c starter's `_keep_bss`.",
      "Color is the HuC6260 VCE: 512 entries (256 BG + 256 SPR), 9-bit GRB (0bGGG_RRR_BBB). palette({source:'live'}) decodes it; area:'bg'|'sprite' narrows. Slot 0 of each 16-color sub-palette = transparent.",
      "Sprites are the HuC6270 SATB: 64 sprites, 16/32 wide × 16/32/64 tall, pattern codes index 16×16 cells in VRAM. sprites({op:'inspect'}) reads it.",
      "Debugging: cpu({op:'read'}) (huc6280), palette({source:'live'}), sprites({op:'inspect'}), background({view:'renderState'}) (VDC R5 screen-enable + scroll), audioDebug({op:'inspect', chip:'pce'}) (6-channel PSG), symbols({op:'map'}), memory({op:'read'}) regions pce_vdc_vram/pce_vdc_satb/pce_vdc_regs/pce_vce_palette/pce_cpu_regs/pce_psg_regs.",
    ],
    starterSnippets: ["hello_pce.c"],
  },
  msx: {
    multiBank: false,                    // plain 32KB cartridge ($4000-$BFFF); mappers exist but not for the starter
    maxRomBytesPerBank: 32 * 1024,
    headerLocation: "$4000: 'AB' magic + INIT pointer at $4002 (the BIOS CALLs INIT to start the cart)",
    notes: [
      "Toolchain is SDCC (z80), language C by default. A cart maps at $4000-$BFFF; build with the msx_crt0.s starter (emits the 'AB' header) + `crt0:'.module empty\\n'`. romdev ships C-BIOS (open MSX BIOS) and auto-boots the MSX2+ machine - no proprietary ROM, zero setup.",
      "INIT MUST NOT RETURN: C-BIOS CALLs the cart INIT to hand over the machine. If it `ret`s, the BIOS prints 'No cartridge found' (after running your code). End main() in an infinite loop - see hello_msx.c.",
      "TIMING: C-BIOS shows its logo for ~2-3s (≈150 frames) BEFORE calling the cart INIT. Step >= 240 frames before expecting output on screen.",
      "Fastest visible output is BIOS calls: INITXT ($006C) sets the 40-col text screen + enables display, CHPUT ($00A2) prints the char in A. Put asm data labels INSIDE a function's asm block (file-scope __asm is a SDCC syntax error).",
      "Video is the V9938 VDP: VRAM up to 128KB, 16-entry programmable palette (9-bit GRB) on MSX2 bitmap modes, fixed TMS9918 palette on MSX1 modes. palette({source:'live'}) picks the right source automatically.",
      "Debugging: cpu({op:'read'}) (z80), palette({source:'live'}), sprites({op:'inspect'}) (VRAM sprite-attr table), background({view:'renderState'}) (VDP R1 screen-enable + mode + VRAM table bases), audioDebug({op:'inspect', chip:'ay8910'}) (3 square + noise + envelope), symbols({op:'map'}) (pass the sdld .map), memory({op:'read'}) regions msx_vram/msx_vdp_regs/msx_vdp_status/msx_palette/msx_cpu_regs/msx_psg_regs.",
    ],
    starterSnippets: ["hello_msx.c", "msx_crt0.s"],
  },
  ps1: {
    multiBank: false,
    maxRomBytesPerBank: 0, // disc/EXE based, not a fixed cart
    headerLocation: "PS-EXE: 'PS-X EXE' magic at 0, entry (pc0) at +0x10, load addr (t_addr) at +0x18; 2048-byte header then code",
    notes: [
      "32-bit MIPS R3000 (little-endian), framebuffer GPU. Runs via PCSX-ReARMed with its BUILT-IN HLE BIOS - no firmware file needed, software-rendered. Load a .exe (PS-EXE), or a disc image if you have one.",
      "WORKS NOW: build (build({output:'rom'}) language:'c' → mips-elf-gcc → a PS-EXE the HLE BIOS runs; write GPU/SPU registers directly, no SDK yet), run, frame({op:'screenshot',inline:true}), cpu({op:'read'}) (live R3000 registers), cheats, memory({op:'read'|'write'}) (system_ram = 2MB main RAM), disasm + decompile (Ghidra MIPS C), the live-debug tools breakpoint({on:'pc'/'write'/'read'}) + watch({on:'range'}), AND audioDebug({op:'inspect', chip:'spu'}) (24-voice SPU). MIPS is little-endian here.",
      "The bare build path: a minimal crt0 sets the stack + clears .bss + calls main(); code loads at 0x80010000. No PSn00bSDK runtime yet - drive the GPU at ports 0x1F801810/0x1F801814. The framebuffer renderer has no tile/sprite inspectors - use screenshot + memory.",
      "For higher fidelity (GL hardware renderer) a real PS1 BIOS + the beetle_psx_hw core is the alternative, but the HLE pcsx_rearmed path ships clean with zero firmware.",
    ],
    starterSnippets: [],
  },
  n64: {
    multiBank: false,
    maxRomBytesPerBank: 0,
    headerLocation: ".z64 (big-endian) magic 80 37 12 40 at 0; entry point (big-endian word) at +0x08; 0x1000-byte IPL3 bootcode then game code. .v64/.n64 byte orders are auto-normalized.",
    notes: [
      "32-bit MIPS R4300 (big-endian), 3D RDP/RSP. Runs via ParaLLEl-N64 with the glide64 GL renderer - HW-rendered on a real GPU through the native GL stack (native-gles + webgl-node), which ships as a required dependency, so nothing extra to install.",
      "WORKS NOW: build (build({output:'rom'}) language:'c' → mips-elf-gcc → a big-endian MIPS image; bare crt0, no libdragon yet so it's logic-only for now), run, frame({op:'screenshot',inline:true}) (real 3D frames, headless via FBO readback), cpu({op:'read'}) (live R4300 registers), cheats, memory({op:'read'|'write'}) (system_ram = 8MB RDRAM, 0x80xxxxxx maps to offset 0), disasm + decompile (Ghidra MIPS C), breakpoint + watch (live-debug instrumentation), AND audioDebug({op:'inspect', chip:'ai'}) (audio output: sample rate + playing). MIPS is big-endian here.",
      "build caveat: a fully BOOTABLE N64 ROM needs the IPL3 bootcode + a libdragon-style header (libdragon SDK forthcoming). The bare build compiles+links your C to a flat image - great for logic/RE, not yet a self-booting cart. 3D renderer has no tile/sprite inspectors - use screenshot + memory.",
      "If frame() errors pointing at GL, the native GL module failed to build/download during install - reinstall romdevtools and check that step's output.",
    ],
    starterSnippets: [],
  },
};

function pluginDetails(record, selected) {
  const status = installationStatus(record);
  const blocked = status === "archive-unavailable" || status === "offline";
  const details = {
    package: record.pkg, version: record.version, installed: status === "ready", status,
    source: record.official ? "official" : "operator",
    installOnUse: !blocked,
  };
  if (selected && record.requires?.length) {
    details.dependencies = requirements(record).map(pin=>({
      package:pin.pkg, version:pin.version, status:installationStatus(pin),
    }));
  }
  // Hybrid platforms ship examples locally even if prefetch is blocked.
  if (selected && record.onDemand) details.examples = {op:"list",platform:record.platform};
  if (blocked) {
    details.remedy = status === "offline"
      ? "The pinned release is absent from the offline cache. Have the operator prefetch it."
      : "Restore the approved archive on the server, then retry.";
  } else if (selected) {
    const { platform, templates } = record;
    if (!details.installed) details.prefetch = { op:"resolve", platform };
    if (templates && Object.keys(templates).length) {
      details.starters = Object.entries(templates).map(([id, t]) => ({
        example: platform + "/" + id, language: t.language ?? record.language,
      }));
      if (Object.hasOwn(courts,platform) && !templates.catch_game)
        details.starters.push({example:platform+"/catch_game",language:templates.shmup?.language ?? record.language});
      details.examples = { op:"list", platform };
    }
  }
  return details;
}

/** op:'list' - every platform with core/toolchains/languages/quirks. */
export function listPlatformsCore({ platform, slim } = {}) {
      const available = new Set(listAvailableCores());
      let ids = Object.keys(CORES);
      if (platform) {
        if (!CORES[platform]) {
          throw new Error(`platform({op:'list'}): unknown platform '${platform}'. Known: ${ids.join(", ")}.`);
        }
        ids = [platform]; // per-platform filter - the big token-sink fix (v0.71.0 fb)
      }
      const platforms = ids.map((id) => {
        const info = CORES[id];
        const toolchains = Object.values(TOOLCHAINS)
          .filter((t) => t.platforms.includes(id))
          .map((t) => ({ id: t.id, displayName: t.displayName, tier: t.tier }));
        const entry = {
          platform: id,
          displayName: info.displayName,
          coreName: info.coreName,
          coreAvailable: available.has(id),
          toolchains,
        };
        const plugin = pluginFor(id);
        const release = plugin ?? fallbackFor(id);
        if (release && (plugin || !entry.coreAvailable || installed(release))) {
          entry.plugin = pluginDetails(release, !!platform);
        }
        const langs = getLanguageOptions(id);
        if (langs) {
          // `slim` drops the heavy per-language `note` + `quirks` prose (the big
          // token sink when you only need "which platforms/toolchains/languages
          // exist"). Detail stays behind platform({op:'doc'}) + op:'capabilities'.
          entry.languages = slim
            ? { defaultLanguage: langs.defaultLanguage,
                languages: (langs.languages || []).map((l) => ({ language: l.language, toolchain: l.toolchain, available: l.available })) }
            : langs;
        }
        if (!slim && PLATFORM_QUIRKS[id]) entry.quirks = PLATFORM_QUIRKS[id];
        return entry;
      });
      // A single-platform query returns just that row (not wrapped in `platforms[]`).
      if (platform) return platforms[0];
      return { platforms };
}

/** op:'resolve' - resolved core paths + the toolchain summary for a platform. */
export function resolvePlatformCore({ platform }) {
      const plugin = pluginFor(platform);
      const release = plugin ?? fallbackFor(platform);
      const r = resolveCore(platform);
      if (!r) throw new Error(`no core available for platform '${platform}'`);
      // Also surface the toolchain(s) - resolve used to report only the emulator
      // core, so agents had to spelunk node_modules to learn the build path (v0.71.0
      // fb #3). We do NOT hand out the WASM/.mjs artifact paths: those tools run ONLY
      // inside romdev's `build` worker harness (virtual FS), so a node_modules path
      // invites the wrong mental model (shimming them into an external Makefile -
      // which does NOT work). The `note` states that plainly (fb #4/#5).
      const toolchains = Object.values(TOOLCHAINS)
        .filter((t) => t.platforms.includes(platform))
        .map((t) => ({ id: t.id, displayName: t.displayName, tier: t.tier }));
      return {
        ...r,
        ...(plugin || release?.onDemand ? { plugin:pluginDetails(release, true) } : {}),
        toolchains,
        toolchainNote:
          "Build via the `build` tool (it compiles a source set into one ROM). The toolchain " +
          "binaries are WASM, run ONLY inside romdev's build worker (virtual FS) - they are NOT " +
          "host-callable and CANNOT back an external project's Makefile. For an existing decomp/" +
          "romhack that needs its own legacy compiler (e.g. agbcc) + Makefile, build it on the host " +
          "and use romdev to run/inspect/debug the resulting ROM.",
      };
}

export function registerPlatformTools(server, z, _sessionKey, {small = false} = {}) {
  server.tool(
    "platform",
    "Platform/toolchain/docs discovery - what romdev can run and how. `op`: 'list' | 'capabilities' | 'resolve' | " +
    "'toolchains' | 'docs' | 'doc'.\n" +
    "'list': every platform with its emulator core, toolchain(s), available languages (+ documented default), and " +
    "platform-specific quirks. Call this FIRST to discover what's possible + check a non-default language is " +
    "available before asking build for it.\n" +
    "'capabilities': the CAPABILITY CONTRACT - which platform-sensitive ops a platform supports (op keys: inspectSprites = " +
    "sprites, inspectPalette = palette, inspectBackground/renderingContext = background, cpuState = cpu, audioDebug, cart, disasm, decompile), plus its cpuFamily, " +
    "renderingKind (tile/framebuffer/3d), introspection depth, CPUs, audio chips, and memory regions. Pass `platform` " +
    "for one, omit it for the whole matrix. Check this BEFORE calling a platform-sensitive tool to avoid an " +
    "'unsupported' error - every tool that can't do an op on a platform returns {unsupported:true, platform, op, " +
    "reason, alternative}.\n" +
    "'resolve': install if needed and return resolved core paths.\n" +
    "'toolchains': the bundled homebrew toolchains (all Tier-1 = bundled WASM, no install). Pass `id` to confirm a " +
    "specific toolchain's install status. Approved plugins install on first use.\n" +
    "'docs': the doc names available for a platform. 'doc': the full markdown of one (`name`: mental_model / " +
    "troubleshooting / upstream_sources; `platform:'romhacking'` + `name:'playbook'` for the RE decision tree; " +
    "`platform:'guide'` for the cross-platform guides: recompile, debugging, assets, music, wasmcart, bezels, sessions). " +
    "Read MENTAL_MODEL before writing code, and the romhacking playbook before a hack.",
    {
      op: z.enum(["list", "capabilities", "resolve", "toolchains", "docs", "doc"]).describe("list=platforms (pass `platform` to get just ONE, `slim:true` to drop the verbose notes); capabilities=per-platform op support matrix; resolve=core + toolchain artifact paths; toolchains; docs=a platform's doc names; doc=read one doc."),
      platform: z.string().optional().describe("op=list/resolve/docs/doc/capabilities: platform id (e.g. nes, gb, genesis; 'romhacking' for the RE playbook). On op=list it filters to that ONE platform's row instead of the whole matrix (big token saver)."),
      offset: z.number().int().min(0).optional().describe("doc: start at a heading offset or nextOffset."),
      limit: z.number().int().min(2).max(16000).optional().describe("doc: maximum characters per excerpt, default 2400 in slim mode."),
      slim: z.boolean().optional().describe("op=doc: short excerpt plus headings and offsets. op=list: drop the heavy per-language `note` + `quirks` prose; return just {platform, toolchains[], languages{defaultLanguage,...}}. Detail stays behind op:'doc' / op:'capabilities'."),
      id: z.string().optional().describe("op=toolchains: a specific toolchain's install status (e.g. 'cc65')."),
      name: z.string().optional().describe("op=doc: which doc - mental_model | troubleshooting | upstream_sources | playbook."),
    },
    safeTool(async (args) => {
      switch (args.op) {
        case "list":    return jsonContent(listPlatformsCore({ platform: args.platform, slim: args.slim ?? small }));
        case "capabilities": {
          if (args.platform) {
            const cap = capabilitiesFor(args.platform);
            if (!cap) throw new Error(`platform({op:'capabilities'}): unknown platform '${args.platform}'. Known: ${Object.keys(CAPABILITIES).join(", ")}.`);
            // Call out WHY each unsupported op is N/A by hardware (a framebuffer/3D
            // renderer has no tile/sprite tables; a disc system has no cart) so an
            // agent reading the manifest sees "can't, because hardware" - not a
            // bare `false` it might mistake for "not built yet".
            const naReasons = {};
            for (const op of OP_KEYS) {
              if (!cap.ops[op]) { const r = naReason(args.platform, op); if (r) naReasons[op] = r; }
            }
            return jsonContent({ platform: args.platform, ...cap, ...(Object.keys(naReasons).length ? { naReasons } : {}) });
          }
          // All platforms incl. the partial MIPS tier (ps1/n64) - so an agent can
          // discover their capability map and see which ops are live vs not-yet.
          return jsonContent({ platforms: Object.keys(CAPABILITIES), capabilities: CAPABILITIES });
        }
        case "resolve": {
          if (!args.platform) throw new Error("platform({op:'resolve'}): `platform` is required.");
          await ensureCore(args.platform);
          return jsonContent(resolvePlatformCore(args));
        }
        case "toolchains": return jsonContent(args.id ? installToolchainCore(args) : listToolchainsCore());
        case "docs": {
          if (!args.platform) throw new Error("platform({op:'docs'}): `platform` is required.");
          return jsonContent(await listPlatformDocsCore(args));
        }
        case "doc": {
          if (!args.platform || !args.name) throw new Error("platform({op:'doc'}): `platform` and `name` are required.");
          return await getPlatformDocCore({...args, slim:args.slim ?? small});
        }
        default: throw new Error(`platform: unknown op '${args.op}'`);
      }
    }),
  );
}

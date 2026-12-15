// Shared values and small helpers for the libretro host harness.
// JSDoc typedefs serve as the lingua franca between host / MCP / platform modules.

/** @typedef {"cartridge" | "disk" | "tape" | "program"} MediaKind */

/**
 * @typedef {"system_ram" | "save_ram" | "video_ram" | "rtc"
 *   | "nes_nametables" | "nes_palette" | "nes_oam" | "nes_chr"
 *   | "nes_apu_regs" | "nes_cpu_regs" | "nes_ppu_regs" | "nes_cart_ram"
 *   | "nes_ppu_scroll" | "nes_ppu_scroll_lines" | "nes_chr_lines" | "nes_bgfetch" | "nes_sprlines" | "nes_ntmap" | "nes_pallines" | "nes_masklines" | "nes_ntmaplines" | "nes_bgpix" | "nes_backdrop" | "nes_sprdrawn" | "nes_bgval" | "nes_maskpix" | "nes_linepix" | "nes_linedeemp" | "nes_palrgb"
 *   | "snes_oam" | "snes_cgram" | "snes_aram" | "snes_fillram"
 *   | "genesis_cram" | "genesis_vsram" | "genesis_vdp_regs"
 *   | "genesis_z80_ram" | "genesis_m68k" | "genesis_ym2612" | "genesis_psg"
 *   | "genesis_svp_dram" | "genesis_svp_iram" | "genesis_svp_ssp"
 *   | "md_linepix" | "md_bgpix" | "md_objpix" | "md_pixrgb" | "md_linestate"
 *   | "sms_linepix" | "sms_bgpix" | "sms_objpix" | "sms_pixrgb" | "sms_linestate"
 *   | "gg_linepix" | "gg_bgpix" | "gg_objpix" | "gg_pixrgb" | "gg_linestate"
 *   | "sms_vram" | "sms_cram" | "sms_vdp_regs" | "sms_z80_regs"
 *   | "gg_vram" | "gg_cram" | "gpgx_blip_deltas"
 *   | "gb_vram" | "gb_oam" | "gb_io" | "gb_hram"
 *   | "gb_bgpdata" | "gb_objpdata" | "gb_cpu_regs"
 *   | "gb_lineregs" | "gb_bgpix" | "gb_sprpix" | "gb_palline"
 *   | "gb_bgcol15" | "gb_sprcol15" | "gb_lcdlog" | "gb_apu_raw"
 *   | "a26_tia_regs" | "a26_cpu_regs"
 *   | "a78_cpu_regs"
 *   | "c64_color_ram" | "c64_vic_regs" | "c64_sid_regs"
 *   | "c64_cia1_regs" | "c64_cia2_regs" | "c64_cpu_regs"
 *   | "gba_cpu_regs" | "gba_io_regs" | "gba_palette" | "gba_oam" | "gba_iwram" | "gba_audio_raw"
 *   | "sync32_cpu_regs" | "sync32_palette" | "sync32_canvas" | "sync32_timing" | "sync32_profile"
 *   | "lynx_cpu_regs" | "lynx_hw_regs"
 *   | "pce_vdc_vram" | "pce_vdc_satb" | "pce_vdc_regs"
 *   | "pce_vce_palette" | "pce_cpu_regs" | "pce_psg_regs"
 *   | "pce_vdc_reglines"
 *   | "pce_vce_pallines"
 *   | "pce_vdc_linepix"
 *   | "pce_vce_xofflines"
 *   | "pce_vce_srclines" | "pce_paldeltas"
 *   | "msx_vram" | "msx_vdp_regs" | "msx_vdp_status" | "msx_vdp_reglines"
 *   | "msx_vram_deltas" | "msx_fb_tail"
 *   | "msx_palette" | "msx_cpu_regs" | "msx_psg_regs"
 * } MemoryRegion
 */

export const RetroMemory = {
  SAVE_RAM: 0,
  RTC: 1,
  SYSTEM_RAM: 2,
  VIDEO_RAM: 3,
  // romdev extensions exposed by our patched cores. These IDs are
  // honored only by cores we control (fceumm, snes9x, genesis_plus_gx);
  // other cores return null/0 from retro_get_memory_data.
  NES_NAMETABLES:     0x100,
  NES_PALETTE:        0x101,
  NES_OAM:            0x102,
  NES_CHR:            0x103,
  NES_APU_REGS:       0x104,
  NES_CPU_REGS:       0x105,
  NES_PPU_REGS:       0x106,
  NES_CART_RAM:       0x107,
  /* The PPU's LATCHED scroll, decoded by the core: [scrollX, scrollY,
   * ntSelect, pad]. PPUSCROLL ($2005) is WRITE-ONLY, so this is the only
   * generic way to recover a scroll position -- the alternative is per-
   * cartridge RAM reverse engineering, which is ALSO read a frame late. */
  NES_PPU_SCROLL:     0x108,
  /* 240 x [x, y, ntSelect, pad] -- scroll as each scanline rendered. */
  NES_PPU_SCROLL_LINES: 0x109,
  /* 240 x 4KB background pattern data, one per scanline (MMC2/MMC4). */
  NES_CHR_LINES:      0x10A,
  /* 240 x 34 x 2: background pattern bytes captured AT FETCH TIME. */
  NES_BGFETCH:        0x10B,
  /* 240 x 8 x [patLo, patHi, x, attr] evaluated sprites per scanline. */
  NES_SPRLINES:       0x10C,
  /* 4 bytes: logical nametable -> physical CIRAM page (live mirroring). */
  NES_NTMAP:          0x10D,
  /* 240 x 32: palette as each scanline rendered. */
  NES_PALLINES:       0x10E,
  /* 240 bytes: PPUMASK as each scanline rendered. */
  NES_MASKLINES:      0x10F,
  /* 240 x 4: logical->physical nametable map per scanline. */
  NES_NTMAPLINES:     0x110,
  /* 240 x 256: resolved background palette index per pixel. */
  NES_BGPIX:          0x111,
  NES_BACKDROP:       0x112,
  NES_SPRDRAWN:       0x113,
  NES_BGVAL:          0x114,
  NES_MASKPIX:        0x115,
  NES_LINEPIX:        0x116,
  NES_LINEDEEMP:      0x117,
  NES_PALRGB:         0x118,
  /* 0x110-0x113 are BAKED INTO THE COMPILED snes9x CORE
   * (ROMDEV_MEMORY_SNES_* in scripts/patches/snes9x-romdev-memory-regions.patch),
   * so these cannot move without rebuilding the core wasm. The NES redraw
   * planes that used to overlap here were moved instead -- see NES_NTMAPLINES. */
  SNES_OAM:           0x110,
  SNES_CGRAM:         0x111,
  SNES_ARAM:          0x112,
  SNES_FILLRAM:       0x113,
  SNES_LINEPIX:       0x1B0,
  SNES_LINESTATE:     0x1B1,
  SNES_FRAMEINFO:     0x1B2,
  SNES_M7LINES:       0x1B3,
  SNES_LINEDEPTH:     0x1B4,
  SNES_CLIPLINES:     0x1B5,
  SNES_LP_WORLD:      0x1B6,
  SNES_LP_OBJ:        0x1B7,
  /** 20 bytes, 5 u32 LE: [0] master clock since line 0 (V_Counter*H_Max + Cycles),
   *  [1] CPU.Cycles, [2] CPU.V_Counter, [3] Timings.H_Max, [4] TotalEmulatedFrames. */
  SNES_TIMING:        0x1B8,
  /** The active coprocessor's internal state, serialized on read by the same
   *  romdev_chipstate.h the recompiled cart's chip units compile (DSP-3, ST011,
   *  ST018, S-RTC, SPC7110, BS-X); size 0 on any other cart. */
  SNES_CHIPSTATE:     0x1B9,
  /** The BS-X's 512KB PSRAM (where the BIOS loads a BS program); BS-X carts only. */
  SNES_BSX_PSRAM:     0x1BA,
  // bsnes (romdev-core-bsnes) only: every S-CPU access to a firmware chip
  // (ST010/ST011/ST018) with the master clock, a ring the cross-check replays
  SNES_CHIPLOG:       0x1BB,
  GENESIS_CRAM:       0x120,
  GENESIS_VSRAM:      0x121,
  GENESIS_VDP_REGS:   0x122,
  GENESIS_Z80_RAM:    0x123,
  GENESIS_M68K:       0x124,
  GENESIS_YM2612:     0x125,
  GENESIS_PSG:        0x126,
  MD_LINEPIX:         0x127,
  MD_BGPIX:           0x128,
  MD_OBJPIX:          0x129,
  MD_PIXRGB:          0x12A,
  MD_LINESTATE:       0x12B,
  MD_PIXLINES:        0x12C,
  SMS_VRAM:           0x130,
  SMS_CRAM:           0x131,
  SMS_VDP_REGS:       0x132,
  SMS_Z80_REGS:       0x133,
  GG_VRAM:            0x134,
  GG_CRAM:            0x135,
  /** RDAS per-frame event stream (s32 x 3, rate 0): every blip_add_delta on
   *  the main blip buffer this retro_run as (blip clock time, delta_l, delta_r)
   *  - the FM + PSG input to blip_buf BEFORE band-limited resampling. Shared by
   *  the genesis / sms / gg platforms (all genesis_plus_gx). */
  GPGX_BLIP_DELTAS:   0x136,
  /** SVP carts (gpgx cart_hw/svp): the SSP1601 DRAM (128KB of host-order
   *  16-bit words), its 2KB IRAM and the ssp1601_t state. Absent (size 0)
   *  on a cart without the chip. */
  GENESIS_SVP_DRAM:   0x137,
  GENESIS_SVP_IRAM:   0x138,
  GENESIS_SVP_SSP:    0x139,
  GB_VRAM:            0x140,
  GB_OAM:             0x141,
  GB_IO:              0x142,
  GB_HRAM:            0x143,
  GB_BGPDATA:         0x144,
  GB_OBJPDATA:        0x145,
  GB_CPU_REGS:        0x146,
  /* GB/GBC per-pixel redraw capture planes (universal redraw bezel). */
  GB_LINEREGS:        0x147,
  GB_BGPIX:           0x148,
  GB_SPRPIX:          0x149,
  GB_PALLINE:         0x14A,
  GB_BGCOL15:         0x14B,
  GB_SPRCOL15:        0x14C,
  GB_LCDLOG:          0x14D,
  /** RDAS per-frame audio stream: every stereo s16 sample frame PSG::fillBuffer
   *  produced this retro_run at 2097152 Hz, BEFORE blipper / the CC resampler. */
  GB_APU_RAW:         0x14E,
  A78_CPU_REGS:       0x150,
  A26_TIA_REGS:       0x160,
  A26_CPU_REGS:       0x161,
  C64_COLOR_RAM:      0x170,
  C64_VIC_REGS:       0x171,
  C64_SID_REGS:       0x172,
  C64_CIA1_REGS:      0x173,
  C64_CIA2_REGS:      0x174,
  C64_CPU_REGS:       0x175,
  // GBA (mgba): CPU snapshot + the IO page (video AND audio regs) + palette + OAM
  // + IWRAM. On GBA, `system_ram` is EWRAM (256KB @ 0x02000000); `gba_iwram` is
  // the 32KB @ 0x03000000 where the C stack + libtonc/maxmod .bss live.
  GBA_CPU_REGS:       0x180,
  GBA_IO_REGS:        0x181,
  GBA_PALETTE:        0x182,
  GBA_OAM:            0x183,
  GBA_IWRAM:          0x184,
  /** 16 bytes, 4 u32 LE: [0] master clock (mTimingCurrentTime), [1] cpu->cycles,
   *  [2] cpu->nextEvent, [3] timing.masterCycles. Assembled on read. */
  GBA_TIMING:         0x185,
  /** RDAS per-frame audio stream (src/host/audio-verify.js AUDIO_STREAM): the
   *  stereo s16 samples GBAAudioSample produced this retro_run, at the native
   *  16777216/sampleInterval Hz, BEFORE libretro's resampler to 65536 Hz. */
  GBA_AUDIO_RAW:      0x186,
  // Lynx (handy): CPU snapshot + the $FC00-$FDFF Suzy/Mikey HW register window
  // (sprite regs, LCD control, audio $FD20-$FD3F, palette $FDA0-$FDBF).
  LYNX_CPU_REGS:      0x190,
  LYNX_HW_REGS:       0x191,

  // sync32 (s32core). sync32 is a homebrew-only console, so the core exposes
  // exactly what a game DEVELOPER needs to debug their own cart - there are no
  // commercial ROMs here to reverse-engineer.
  SYNC32_CPU_REGS:    0x1A0,   // Cortex-M33: r0-r15, APSR, s0-s31, ITSTATE
  SYNC32_PALETTE:     0x1A1,   // 256 entries, RGB565
  SYNC32_CANVAS:      0x1A2,   // the 320x240 8-bit indexed framebuffer
  /** Frame timing, u32 LE: [0] 'S32T', [1] layout version, [2] ABI floor
   *  cycles per frame, [3] floor clock MHz, [4] frames presented, [5] last
   *  frame's work cycles, [6..7] total cycles lo/hi, [8] history capacity,
   *  [9] frames recorded; [16..] ring of per-frame work cycles, recorded
   *  frame k (1-based) at 16 + (k - 1) % capacity. */
  SYNC32_TIMING:      0x1A3,
  /** pc-sampling profiler, u32 LE, WRITABLE control block: [0] 'S32P',
   *  [1] enable, [2] base address, [3] shift, [4] bucket count, [5] active
   *  (core-set), [6] clear request, [7] frames profiled; [16..] buckets of
   *  CPU cycles, bucket (pc - base) >> shift, the last one also collecting
   *  every pc outside the window. The vblank idle snap is excluded. */
  SYNC32_PROFILE:     0x1A4,
  // Sprite sheets 0..31 at 0x1B0+n: 8-bit indices into the palette. sync32 has
  // no OAM - a game blits from these with api->sprite() - so the sheets ARE
  // the sprite data. Only sheet0 is named here; the rest are reachable by id.
  SYNC32_SHEET0:      0x1B0,
  // PC Engine / TurboGrafx-16 (geargrafx): HuC6270 VDC VRAM + sprite attribute
  // table + 20-entry register file; HuC6260 VCE 9-bit-GRB color table; HuC6280
  // CPU register snapshot.
  PCE_VDC_VRAM:       0x1A0,
  PCE_VDC_SATB:       0x1A1,
  PCE_VDC_REGS:       0x1A2,
  PCE_VCE_PALETTE:    0x1A3,
  PCE_CPU_REGS:       0x1A4,
  PCE_PSG_REGS:       0x1A5,
  // Per-scanline LATCHED VDC state (263 x 16 B): bxr, effective byr, cr, mwr,
  // hdw, raster, valid, burst. PCE games raster-split constantly; the
  // end-of-frame PCE_VDC_REGS snapshot gives every line the last scroll the
  // game wrote, which is why parallax reconstructions scored 31%.
  PCE_REGLINES:       0x1A6,
  /* Per-scanline VCE palette: 263 x 512 x u16. The colour table is written by
   * the CPU at any time and resolved live per pixel, so the frame-end
   * pce_vce_palette misses mid-frame recolours. */
  PCE_PALLINES:       0x1A7,
  /* The VDC's resolved line buffer per scanline: 263 x 1024 x u16. Needed
   * because VRAM is DMA'd during display, so a frame-end VRAM read cannot
   * reproduce mid-frame pattern animation. */
  PCE_LINEPIX:        0x1A8,
  /* Per-scanline framebuffer x of the VDC picture's first pixel; 0xFFFF when
   * the VDC emitted no picture on that line. */
  PCE_XOFFLINES:      0x1A9,
  /* Companion to XOFFLINES: the line-buffer index the row's first copied
   * pixel came from (non-zero when the picture is clipped on the left). */
  PCE_SRCLINES:       0x1AA,
  PCE_PALDELTAS:      0x1AB,
  // MSX / MSX2 (blueMSX): V9938 VDP VRAM (up to 192KB) + 64-entry register file
  // + status registers; 16-entry 9-bit-GRB palette; Z80/R800 CPU snapshot.
  MSX_VRAM:           0x1C0,
  MSX_VDP_REGS:       0x1C1,
  MSX_VDP_STATUS:     0x1C2,
  MSX_PALETTE:        0x1C3,
  MSX_CPU_REGS:       0x1C4,
  MSX_PSG_REGS:       0x1C5,
  // Per-scanline VDP state: 256 records of {regs[64], palette[16], status2,
  // valid, line, firstLine, activeLines, displayOffest}. A once-per-frame
  // register snapshot cannot describe a raster-split frame (a status bar in a
  // different SCREEN mode, a mid-screen palette swap); this records what each
  // line actually rendered with.
  MSX_VDP_REGLINES:   0x1C6,
  // Per-frame VRAM delta log: {count u16, truncated u8, pad} + 8192 x
  // {line u16, oldv u8, newv u8, addr u32}. Replay turns the end-of-frame VRAM
  // snapshot into per-scanline state -- required for games that rewrite VRAM
  // mid-frame with constant registers.
  MSX_VRAM_DELTAS:    0x1C7,
  MSX_FB_TAIL:        0x1C8,
};

/** @type {Record<MemoryRegion, number>} */
export const MemoryRegionToRetro = {
  save_ram: RetroMemory.SAVE_RAM,
  rtc: RetroMemory.RTC,
  system_ram: RetroMemory.SYSTEM_RAM,
  video_ram: RetroMemory.VIDEO_RAM,
  nes_nametables: RetroMemory.NES_NAMETABLES,
  nes_palette: RetroMemory.NES_PALETTE,
  nes_oam: RetroMemory.NES_OAM,
  nes_chr: RetroMemory.NES_CHR,
  nes_apu_regs: RetroMemory.NES_APU_REGS,
  nes_cpu_regs: RetroMemory.NES_CPU_REGS,
  nes_ppu_regs: RetroMemory.NES_PPU_REGS,
  nes_cart_ram: RetroMemory.NES_CART_RAM,
  nes_ppu_scroll: RetroMemory.NES_PPU_SCROLL,
  nes_ppu_scroll_lines: RetroMemory.NES_PPU_SCROLL_LINES,
  nes_chr_lines: RetroMemory.NES_CHR_LINES,
  nes_bgfetch: RetroMemory.NES_BGFETCH,
  nes_sprlines: RetroMemory.NES_SPRLINES,
  nes_ntmap: RetroMemory.NES_NTMAP,
  nes_pallines: RetroMemory.NES_PALLINES,
  nes_masklines: RetroMemory.NES_MASKLINES,
  nes_ntmaplines: RetroMemory.NES_NTMAPLINES,
  nes_bgpix: RetroMemory.NES_BGPIX,
  nes_backdrop: RetroMemory.NES_BACKDROP,
  nes_sprdrawn: RetroMemory.NES_SPRDRAWN,
  nes_bgval: RetroMemory.NES_BGVAL,
  nes_maskpix: RetroMemory.NES_MASKPIX,
  nes_linepix: RetroMemory.NES_LINEPIX,
  nes_linedeemp: RetroMemory.NES_LINEDEEMP,
  nes_palrgb: RetroMemory.NES_PALRGB,
  snes_oam: RetroMemory.SNES_OAM,
  snes_cgram: RetroMemory.SNES_CGRAM,
  snes_aram: RetroMemory.SNES_ARAM,
  snes_fillram: RetroMemory.SNES_FILLRAM,
  snes_linepix: RetroMemory.SNES_LINEPIX,
  snes_linestate: RetroMemory.SNES_LINESTATE,
  snes_frameinfo: RetroMemory.SNES_FRAMEINFO,
  snes_m7lines: RetroMemory.SNES_M7LINES,
  snes_linedepth: RetroMemory.SNES_LINEDEPTH,
  snes_cliplines: RetroMemory.SNES_CLIPLINES,
  snes_lp_world: RetroMemory.SNES_LP_WORLD,
  snes_lp_obj: RetroMemory.SNES_LP_OBJ,
  snes_timing: RetroMemory.SNES_TIMING,
  snes_chipstate: RetroMemory.SNES_CHIPSTATE,
  snes_bsx_psram: RetroMemory.SNES_BSX_PSRAM,
  snes_chiplog: RetroMemory.SNES_CHIPLOG,
  genesis_cram: RetroMemory.GENESIS_CRAM,
  genesis_vsram: RetroMemory.GENESIS_VSRAM,
  genesis_vdp_regs: RetroMemory.GENESIS_VDP_REGS,
  genesis_z80_ram: RetroMemory.GENESIS_Z80_RAM,
  genesis_m68k: RetroMemory.GENESIS_M68K,
  genesis_ym2612: RetroMemory.GENESIS_YM2612,
  genesis_psg: RetroMemory.GENESIS_PSG,
  genesis_svp_dram: RetroMemory.GENESIS_SVP_DRAM,
  genesis_svp_iram: RetroMemory.GENESIS_SVP_IRAM,
  genesis_svp_ssp: RetroMemory.GENESIS_SVP_SSP,
  /* gpgx resolved-layer capture (shared line renderer, so the same core
   * regions serve genesis/sms/gg; per-platform aliases below). */
  md_linepix: RetroMemory.MD_LINEPIX,
  md_bgpix: RetroMemory.MD_BGPIX,
  md_objpix: RetroMemory.MD_OBJPIX,
  md_pixrgb: RetroMemory.MD_PIXRGB,
  md_linestate: RetroMemory.MD_LINESTATE,
  md_pixlines: RetroMemory.MD_PIXLINES,
  sms_linepix: RetroMemory.MD_LINEPIX,
  sms_bgpix: RetroMemory.MD_BGPIX,
  sms_objpix: RetroMemory.MD_OBJPIX,
  sms_pixrgb: RetroMemory.MD_PIXRGB,
  sms_linestate: RetroMemory.MD_LINESTATE,
  sms_pixlines: RetroMemory.MD_PIXLINES,
  gg_linepix: RetroMemory.MD_LINEPIX,
  gg_bgpix: RetroMemory.MD_BGPIX,
  gg_objpix: RetroMemory.MD_OBJPIX,
  gg_pixrgb: RetroMemory.MD_PIXRGB,
  gg_linestate: RetroMemory.MD_LINESTATE,
  gg_pixlines: RetroMemory.MD_PIXLINES,
  sms_vram: RetroMemory.SMS_VRAM,
  sms_cram: RetroMemory.SMS_CRAM,
  sms_vdp_regs: RetroMemory.SMS_VDP_REGS,
  sms_z80_regs: RetroMemory.SMS_Z80_REGS,
  gg_vram: RetroMemory.GG_VRAM,
  gg_cram: RetroMemory.GG_CRAM,
  gpgx_blip_deltas: RetroMemory.GPGX_BLIP_DELTAS,
  gb_vram: RetroMemory.GB_VRAM,
  gb_oam: RetroMemory.GB_OAM,
  gb_io: RetroMemory.GB_IO,
  gb_hram: RetroMemory.GB_HRAM,
  gb_bgpdata: RetroMemory.GB_BGPDATA,
  gb_objpdata: RetroMemory.GB_OBJPDATA,
  gb_cpu_regs: RetroMemory.GB_CPU_REGS,
  gb_lineregs: RetroMemory.GB_LINEREGS,
  gb_bgpix: RetroMemory.GB_BGPIX,
  gb_sprpix: RetroMemory.GB_SPRPIX,
  gb_palline: RetroMemory.GB_PALLINE,
  gb_bgcol15: RetroMemory.GB_BGCOL15,
  gb_sprcol15: RetroMemory.GB_SPRCOL15,
  gb_lcdlog: RetroMemory.GB_LCDLOG,
  gb_apu_raw: RetroMemory.GB_APU_RAW,
  a78_cpu_regs: RetroMemory.A78_CPU_REGS,
  a26_tia_regs: RetroMemory.A26_TIA_REGS,
  a26_cpu_regs: RetroMemory.A26_CPU_REGS,
  c64_color_ram: RetroMemory.C64_COLOR_RAM,
  c64_vic_regs:  RetroMemory.C64_VIC_REGS,
  c64_sid_regs:  RetroMemory.C64_SID_REGS,
  c64_cia1_regs: RetroMemory.C64_CIA1_REGS,
  c64_cia2_regs: RetroMemory.C64_CIA2_REGS,
  c64_cpu_regs:  RetroMemory.C64_CPU_REGS,
  gba_cpu_regs:  RetroMemory.GBA_CPU_REGS,
  gba_io_regs:   RetroMemory.GBA_IO_REGS,
  gba_palette:   RetroMemory.GBA_PALETTE,
  gba_oam:       RetroMemory.GBA_OAM,
  gba_iwram:     RetroMemory.GBA_IWRAM,
  gba_timing:    RetroMemory.GBA_TIMING,
  gba_audio_raw: RetroMemory.GBA_AUDIO_RAW,
  sync32_cpu_regs: RetroMemory.SYNC32_CPU_REGS,
  sync32_palette:  RetroMemory.SYNC32_PALETTE,
  sync32_canvas:   RetroMemory.SYNC32_CANVAS,
  sync32_timing:   RetroMemory.SYNC32_TIMING,
  sync32_profile:  RetroMemory.SYNC32_PROFILE,
  sync32_sheet0:   RetroMemory.SYNC32_SHEET0,
  lynx_cpu_regs: RetroMemory.LYNX_CPU_REGS,
  lynx_hw_regs:  RetroMemory.LYNX_HW_REGS,
  pce_vdc_vram:    RetroMemory.PCE_VDC_VRAM,
  pce_vdc_satb:    RetroMemory.PCE_VDC_SATB,
  pce_vdc_regs:    RetroMemory.PCE_VDC_REGS,
  pce_vce_palette: RetroMemory.PCE_VCE_PALETTE,
  pce_cpu_regs:    RetroMemory.PCE_CPU_REGS,
  pce_psg_regs:    RetroMemory.PCE_PSG_REGS,
  pce_vdc_reglines: RetroMemory.PCE_REGLINES,
  pce_vce_pallines: RetroMemory.PCE_PALLINES,
  pce_vdc_linepix:  RetroMemory.PCE_LINEPIX,
  pce_vce_xofflines: RetroMemory.PCE_XOFFLINES,
  pce_vce_srclines:  RetroMemory.PCE_SRCLINES,
  pce_paldeltas:     RetroMemory.PCE_PALDELTAS,
  msx_vram:        RetroMemory.MSX_VRAM,
  msx_vdp_regs:    RetroMemory.MSX_VDP_REGS,
  msx_vdp_status:  RetroMemory.MSX_VDP_STATUS,
  msx_palette:     RetroMemory.MSX_PALETTE,
  msx_cpu_regs:    RetroMemory.MSX_CPU_REGS,
  msx_psg_regs:    RetroMemory.MSX_PSG_REGS,
  msx_vdp_reglines: RetroMemory.MSX_VDP_REGLINES,
  msx_vram_deltas:  RetroMemory.MSX_VRAM_DELTAS,
  msx_fb_tail:      RetroMemory.MSX_FB_TAIL,
};

/**
 * Per-port controller state (subset of libretro RETRO_DEVICE_JOYPAD).
 * @typedef {Object} PortInput
 * @property {boolean} [up]
 * @property {boolean} [down]
 * @property {boolean} [left]
 * @property {boolean} [right]
 * @property {boolean} [a]
 * @property {boolean} [b]
 * @property {boolean} [x]
 * @property {boolean} [y]
 * @property {boolean} [l]
 * @property {boolean} [r]
 * @property {boolean} [l2]
 * @property {boolean} [r2]
 * @property {boolean} [l3]
 * @property {boolean} [r3]
 * @property {boolean} [start]
 * @property {boolean} [select]
 * @property {{lx?: number, ly?: number, rx?: number, ry?: number,
 *   lt?: number, rt?: number}} [axes] raw analog state: sticks -1..1,
 *   triggers 0..1. Additive to the digital buttons - the mask stays the
 *   game-facing contract; axes feed the ANALOG device and bezel reads.
 */

/**
 * @typedef {Object} FrameInput
 * @property {PortInput[]} ports
 * @property {number[]} [keys] DOS held keyboard HID usages
 * @property {{x:number,y:number,id?:number,left?:boolean,right?:boolean,active?:boolean}} [pointer] DOS mouse
 */

/**
 * @typedef {Object} LoadMediaArgs
 * @property {string} platform
 * @property {string} path
 * @property {MediaKind} [mediaKind]
 */

/**
 * @typedef {Object} HostStatus
 * @property {string | null} platform
 * @property {string | null} corePath
 * @property {string | null} mediaPath
 * @property {MediaKind | null} mediaKind
 * @property {boolean} loaded
 * @property {boolean} paused
 * @property {number} frameCount
 * @property {number} fbWidth
 * @property {number} fbHeight
 */

/**
 * @typedef {Object} ScreenshotResult
 * @property {number} width
 * @property {number} height
 * @property {string} pngBase64 base64-encoded PNG.
 */

/**
 * Default mediaKind for a platform when caller doesn't specify. Consoles default
 * to cartridge; C64 depends on the file kind - a `.d64`/`.g64`/`.d71`/`.d81` is a
 * disk, a `.tap` is a tape, a `.crt` is a cartridge, and a bare `.prg`/`.p00` is
 * a program injected directly. The extension is passed when known (loadMedia has
 * it) so disk/tape images report accurately in status() and the agent knows a
 * writable disk exists for saves.
 * @param {string} platform
 * @param {string} [ext] lower- or mixed-case file extension incl. dot, e.g. ".d64"
 * @returns {MediaKind}
 */
export function defaultMediaKind(platform, ext) {
  if (platform === "c64") {
    const e = (ext || "").toLowerCase();
    if (/\.(d64|g64|d71|d81|d80|d82|nib)$/.test(e)) return "disk";
    if (/\.(tap|t64)$/.test(e)) return "tape";
    if (/\.(crt|bin)$/.test(e)) return "cartridge";
    return "program"; // .prg / .p00 / unknown → injected program
  }
  return "cartridge";
}

/**
 * Cross-platform face button names. Each platform's diamond is mapped to
 * compass directions in the physical layout the player sees:
 *
 *           north
 *     west        east
 *           south
 *
 * Per-platform translation to libretro button ids:
 *
 *   NES / Game Boy:  east=A, west=B  (north/south have no hardware button)
 *   SNES:            north=X, east=A, south=B, west=Y
 *   Genesis 3-btn:   east=C, south=B, west=A  (north has no hardware button)
 *   Genesis 6-btn:   north=Y, east=C, south=B, west=A
 *   GBA:             east=A, south=B  (north/west via L/R or none)
 *
 * @type {Record<string, { north?: keyof PortInput, east?: keyof PortInput, south?: keyof PortInput, west?: keyof PortInput }>}
 */
export const FACE_BUTTON_MAP = {
  nes:       { east: "a", west: "b" },
  gb:        { east: "a", west: "b" },
  gbc:       { east: "a", west: "b" },
  snes:      { north: "x", east: "a", south: "b", west: "y" },
  genesis:   { east: "a", south: "b", west: "y" },  // libretro maps Genesis A/B/C onto y/b/a respectively
  sms:       { east: "a", west: "b" },
  gg:        { east: "a", west: "b" },
  gba:       { east: "a", south: "b" },
  atari2600: { south: "b" },         // 2600 has one button
  atari7800: { east: "a", south: "b" },
  lynx:      { east: "a", south: "b" },
  c64:       { south: "b" },         // C64 joystick fire
  pce:       { east: "a", west: "b" },  // PC Engine pad: libretro A=button I, B=button II (Run=start, Select=select)
  msx:       { east: "a", west: "b" },  // MSX joystick: libretro A=trigger 1, B=trigger 2
  n64:       { south: "b", west: "y" }, // A, B
  ps1:       { north: "x", east: "a", south: "b", west: "y" },
  dreamcast: { north: "x", east: "a", south: "b", west: "y" },
  pico8:     { east: "a", south: "b" }, // X and O respectively
  // sync32: a SNES-shaped pad; s32core maps libretro a/b/x/y BY NAME onto
  // S32_PAD_A/B/X/Y, so the spatial layout is the SNES one.
  sync32:    { north: "x", east: "a", south: "b", west: "y" },
};

/**
 * Resolve a face-button name (north/east/south/west) for a platform to its
 * underlying libretro button name. Returns null if the platform doesn't have
 * a button in that direction.
 *
 * @param {string} platform
 * @param {"north" | "east" | "south" | "west"} face
 * @returns {string | null}
 */
export function faceToButton(platform, face) {
  const map = FACE_BUTTON_MAP[platform];
  if (!map) return null;
  return map[face] ?? null;
}

/**
 * Map a PortInput object to a libretro JOYPAD bitmask. Accepts both the raw
 * libretro names (a/b/x/y/l/r/l2/r2/l3/r3/select/start/up/down/left/right)
 * and the cross-platform spatial names (north/east/south/west). Spatial names
 * are resolved through `platform`; if no platform is given, they're ignored.
 *
 * @param {PortInput & { north?: boolean, east?: boolean, south?: boolean, west?: boolean }} input
 * @param {string} [platform] for resolving spatial names
 * @returns {number}
 */
export function portInputToMask(input, platform) {
  if (!input) return 0;
  let m = 0;

  // Spatial → libretro name (resolved through platform map).
  const merged = { ...input };
  if (platform) {
    for (const face of ["north", "east", "south", "west"]) {
      if (input[face]) {
        const target = faceToButton(platform, face);
        if (target) merged[target] = true;
      }
    }
  }

  if (merged.b) m |= 1 << 0;
  if (merged.y) m |= 1 << 1;
  if (merged.select) m |= 1 << 2;
  if (merged.start) m |= 1 << 3;
  if (merged.up) m |= 1 << 4;
  if (merged.down) m |= 1 << 5;
  if (merged.left) m |= 1 << 6;
  if (merged.right) m |= 1 << 7;
  if (merged.a) m |= 1 << 8;
  if (merged.x) m |= 1 << 9;
  if (merged.l) m |= 1 << 10;
  if (merged.r) m |= 1 << 11;
  if (merged.l2) m |= 1 << 12;
  if (merged.r2) m |= 1 << 13;
  if (merged.l3) m |= 1 << 14;
  if (merged.r3) m |= 1 << 15;
  return m;
}

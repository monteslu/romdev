import { foxTemplates, forkFox, foxSource } from "../starters/fox.js";
import { courts, previewFrames, starterTest } from "../starters/replay.js";
import { catchTiles } from "../starters/art.js";
import { starterGuide } from "../starter-guide.js";
import { recordStarter, deliveryPath } from "./delivery.js";
import { docWindow } from "./doc-window.js";
import { plugins, pluginFor } from "../../plugins/catalog.js";
import { ensureInstalled } from "../../plugins/install.js";
// createProject - write a starter project directory the agent can iterate on.
//
// Policy (2026-05-25): no auto-injection at build time. createProject copies
// every file the template depends on (runtime, headers, crt0, linker .cfg)
// into the project directory. The project is then self-contained - any
// `build({output:'run'})` call points at the project's own files via
// sources/sourcesPaths/includePaths/crt0/linkerConfig args. If you take
// the project elsewhere and rebuild with cc65/sdcc directly, every byte
// that compiles is in the directory.

import { nextActions } from "../discovery.js";
import { jsonContent, safeTool } from "../util.js";
import { starterSnippetsCore, copyStarterSnippetsCore } from "./snippets.js";

/**
 * Template manifest - each template lists:
 *   - main: path to the seed main.{c,s,asm} under examples/<platform>/
 *   - runtime: array of {src, dst} pairs to copy from src/platforms/<platform>/lib/
 *   - crt0: optional {src, dst} for a custom crt0 (asm)
 *   - linkerConfig: optional {src, dst} for the ld65 .cfg or similar
 *   - buildHint: string telling the agent what build args to use
 */
const TEMPLATES = {
  // GameTank - Clyde Shaffer's open-hardware W65C02S console. These five were
  // written against the bundled SDK draw-queue runtime but were never
  // REGISTERED, so examples({op:'list'}) reported none and nothing could fork
  // them. The runtime list below is the exact file set a verified build needs
  // (text.c and persist.c are deliberately absent: one wants a generated font
  // asset we do not ship, the other a module flag we do not set).
  gametank: {
    shmup: {
      main: "templates/shmup.c",
      runtime: [
        { src: "lib/gt/gametank.h", dst: "gametank.h" },
        { src: "lib/gt/gametank.c", dst: "gametank.c" },
        { src: "lib/gt/input.h", dst: "input.h" },
        { src: "lib/gt/input.c", dst: "input.c" },
        { src: "lib/gt/init.c", dst: "init.c" },
        { src: "lib/gt/banking.h", dst: "banking.h" },
        { src: "lib/gt/banking.c", dst: "banking.c" },
        { src: "lib/gt/banking2.s", dst: "banking2.s" },
        { src: "lib/gt/wait.s", dst: "wait.s" },
        { src: "lib/gt/interrupt.s", dst: "interrupt.s" },
        { src: "lib/gt/gfx/gfx_sys.h", dst: "gfx_sys.h" },
        { src: "lib/gt/gfx/gfx_sys.c", dst: "gfx_sys.c" },
        { src: "lib/gt/gfx/draw_queue.h", dst: "draw_queue.h" },
        { src: "lib/gt/gfx/draw_queue.c", dst: "draw_queue.c" },
        { src: "lib/gt/gfx/draw_direct.h", dst: "draw_direct.h" },
        { src: "lib/gt/gfx/draw_direct.c", dst: "draw_direct.c" },
        { src: "lib/gt/gfx/draw_util.s", dst: "draw_util.s" },
        { src: "lib/gt/gfx/sprites.h", dst: "sprites.h" },
        { src: "lib/gt/gfx/sprites.c", dst: "sprites.c" },
        { src: "lib/gt/audio/audio_coprocessor.h", dst: "audio_coprocessor.h" },
        { src: "lib/gt/audio/audio_coprocessor.c", dst: "audio_coprocessor.c" },
        { src: "lib/gt/audio/audio_fw_blob.s", dst: "audio_fw_blob.s" },
        { src: "lib/gt/audio/acp_image.bin", dst: "acp_image.bin" },
        { src: "lib/gt/audio/instruments.h", dst: "instruments.h" },
        { src: "lib/gt/audio/instruments.c", dst: "instruments.c" },
        { src: "lib/gt/audio/music.h", dst: "music.h" },
        { src: "lib/gt/audio/music.c", dst: "music.c" },
        { src: "lib/gt/audio/note_numbers.h", dst: "note_numbers.h" },
        { src: "lib/gt/audio/sine_256_-63_63.bin", dst: "sine_256_-63_63.bin" },
        { src: "lib/gt/feature/random/random.h", dst: "random.h" },
        { src: "lib/gt/feature/random/random.c", dst: "random.c" },
        { src: "lib/gt/gen/modules_enabled.h", dst: "modules_enabled.h" },
        { src: "lib/gt/gen/modules_enabled.inc", dst: "modules_enabled.inc" },
        { src: "lib/gt/gen/bank_nums.h", dst: "bank_nums.h" },
        { src: "lib/gt/gen/assets/assets_index.h", dst: "assets_index.h" },
        { src: "lib/gt/gen/assets/sdk_default.h", dst: "sdk_default.h" },
      ],
      // The gt_* helpers live beside the templates (examples/), not in the
      // platform lib - extraSources is the list that reads from there.
      extraSources: [
        { src: "templates/gt_palette.h", dst: "gt_palette.h" },
        { src: "templates/gt_draw.h", dst: "gt_draw.h" },
        { src: "templates/gt_sprites.h", dst: "gt_sprites.h" },
        { src: "templates/gt_hud.h", dst: "gt_hud.h" },
        { src: "templates/gt_sound.h", dst: "gt_sound.h" },
      ],
      linkerConfig: { presetSrc: "presets/gametank/sdk.cfg", dst: "sdk.cfg" },
      lang: "C (cc65, 65C02)", ext: ".gtr",
      describe: "STARJET - vertical shooter: pixel-art fighter + raiders in GRAM, missile pool, explosions, score/lives HUD, SFX.",
    },
    platformer: {
      main: "templates/platformer.c",
      runtime: [
        { src: "lib/gt/gametank.h", dst: "gametank.h" },
        { src: "lib/gt/gametank.c", dst: "gametank.c" },
        { src: "lib/gt/input.h", dst: "input.h" },
        { src: "lib/gt/input.c", dst: "input.c" },
        { src: "lib/gt/init.c", dst: "init.c" },
        { src: "lib/gt/banking.h", dst: "banking.h" },
        { src: "lib/gt/banking.c", dst: "banking.c" },
        { src: "lib/gt/banking2.s", dst: "banking2.s" },
        { src: "lib/gt/wait.s", dst: "wait.s" },
        { src: "lib/gt/interrupt.s", dst: "interrupt.s" },
        { src: "lib/gt/gfx/gfx_sys.h", dst: "gfx_sys.h" },
        { src: "lib/gt/gfx/gfx_sys.c", dst: "gfx_sys.c" },
        { src: "lib/gt/gfx/draw_queue.h", dst: "draw_queue.h" },
        { src: "lib/gt/gfx/draw_queue.c", dst: "draw_queue.c" },
        { src: "lib/gt/gfx/draw_direct.h", dst: "draw_direct.h" },
        { src: "lib/gt/gfx/draw_direct.c", dst: "draw_direct.c" },
        { src: "lib/gt/gfx/draw_util.s", dst: "draw_util.s" },
        { src: "lib/gt/gfx/sprites.h", dst: "sprites.h" },
        { src: "lib/gt/gfx/sprites.c", dst: "sprites.c" },
        { src: "lib/gt/audio/audio_coprocessor.h", dst: "audio_coprocessor.h" },
        { src: "lib/gt/audio/audio_coprocessor.c", dst: "audio_coprocessor.c" },
        { src: "lib/gt/audio/audio_fw_blob.s", dst: "audio_fw_blob.s" },
        { src: "lib/gt/audio/acp_image.bin", dst: "acp_image.bin" },
        { src: "lib/gt/audio/instruments.h", dst: "instruments.h" },
        { src: "lib/gt/audio/instruments.c", dst: "instruments.c" },
        { src: "lib/gt/audio/music.h", dst: "music.h" },
        { src: "lib/gt/audio/music.c", dst: "music.c" },
        { src: "lib/gt/audio/note_numbers.h", dst: "note_numbers.h" },
        { src: "lib/gt/audio/sine_256_-63_63.bin", dst: "sine_256_-63_63.bin" },
        { src: "lib/gt/feature/random/random.h", dst: "random.h" },
        { src: "lib/gt/feature/random/random.c", dst: "random.c" },
        { src: "lib/gt/gen/modules_enabled.h", dst: "modules_enabled.h" },
        { src: "lib/gt/gen/modules_enabled.inc", dst: "modules_enabled.inc" },
        { src: "lib/gt/gen/bank_nums.h", dst: "bank_nums.h" },
        { src: "lib/gt/gen/assets/assets_index.h", dst: "assets_index.h" },
        { src: "lib/gt/gen/assets/sdk_default.h", dst: "sdk_default.h" },
      ],
      // The gt_* helpers live beside the templates (examples/), not in the
      // platform lib - extraSources is the list that reads from there.
      extraSources: [
        { src: "templates/gt_palette.h", dst: "gt_palette.h" },
        { src: "templates/gt_draw.h", dst: "gt_draw.h" },
        { src: "templates/gt_sprites.h", dst: "gt_sprites.h" },
        { src: "templates/gt_hud.h", dst: "gt_hud.h" },
        { src: "templates/gt_sound.h", dst: "gt_sound.h" },
      ],
      linkerConfig: { presetSrc: "presets/gametank/sdk.cfg", dst: "sdk.cfg" },
      lang: "C (cc65, 65C02)", ext: ".gtr",
      describe: "SUMMIT - side-scroller: gravity + jump arc, solid-platform collision, collectible coins, a follow camera.",
    },
    puzzle: {
      main: "templates/puzzle.c",
      runtime: [
        { src: "lib/gt/gametank.h", dst: "gametank.h" },
        { src: "lib/gt/gametank.c", dst: "gametank.c" },
        { src: "lib/gt/input.h", dst: "input.h" },
        { src: "lib/gt/input.c", dst: "input.c" },
        { src: "lib/gt/init.c", dst: "init.c" },
        { src: "lib/gt/banking.h", dst: "banking.h" },
        { src: "lib/gt/banking.c", dst: "banking.c" },
        { src: "lib/gt/banking2.s", dst: "banking2.s" },
        { src: "lib/gt/wait.s", dst: "wait.s" },
        { src: "lib/gt/interrupt.s", dst: "interrupt.s" },
        { src: "lib/gt/gfx/gfx_sys.h", dst: "gfx_sys.h" },
        { src: "lib/gt/gfx/gfx_sys.c", dst: "gfx_sys.c" },
        { src: "lib/gt/gfx/draw_queue.h", dst: "draw_queue.h" },
        { src: "lib/gt/gfx/draw_queue.c", dst: "draw_queue.c" },
        { src: "lib/gt/gfx/draw_direct.h", dst: "draw_direct.h" },
        { src: "lib/gt/gfx/draw_direct.c", dst: "draw_direct.c" },
        { src: "lib/gt/gfx/draw_util.s", dst: "draw_util.s" },
        { src: "lib/gt/gfx/sprites.h", dst: "sprites.h" },
        { src: "lib/gt/gfx/sprites.c", dst: "sprites.c" },
        { src: "lib/gt/audio/audio_coprocessor.h", dst: "audio_coprocessor.h" },
        { src: "lib/gt/audio/audio_coprocessor.c", dst: "audio_coprocessor.c" },
        { src: "lib/gt/audio/audio_fw_blob.s", dst: "audio_fw_blob.s" },
        { src: "lib/gt/audio/acp_image.bin", dst: "acp_image.bin" },
        { src: "lib/gt/audio/instruments.h", dst: "instruments.h" },
        { src: "lib/gt/audio/instruments.c", dst: "instruments.c" },
        { src: "lib/gt/audio/music.h", dst: "music.h" },
        { src: "lib/gt/audio/music.c", dst: "music.c" },
        { src: "lib/gt/audio/note_numbers.h", dst: "note_numbers.h" },
        { src: "lib/gt/audio/sine_256_-63_63.bin", dst: "sine_256_-63_63.bin" },
        { src: "lib/gt/feature/random/random.h", dst: "random.h" },
        { src: "lib/gt/feature/random/random.c", dst: "random.c" },
        { src: "lib/gt/gen/modules_enabled.h", dst: "modules_enabled.h" },
        { src: "lib/gt/gen/modules_enabled.inc", dst: "modules_enabled.inc" },
        { src: "lib/gt/gen/bank_nums.h", dst: "bank_nums.h" },
        { src: "lib/gt/gen/assets/assets_index.h", dst: "assets_index.h" },
        { src: "lib/gt/gen/assets/sdk_default.h", dst: "sdk_default.h" },
      ],
      // The gt_* helpers live beside the templates (examples/), not in the
      // platform lib - extraSources is the list that reads from there.
      extraSources: [
        { src: "templates/gt_palette.h", dst: "gt_palette.h" },
        { src: "templates/gt_draw.h", dst: "gt_draw.h" },
        { src: "templates/gt_sprites.h", dst: "gt_sprites.h" },
        { src: "templates/gt_hud.h", dst: "gt_hud.h" },
        { src: "templates/gt_sound.h", dst: "gt_sound.h" },
      ],
      linkerConfig: { presetSrc: "presets/gametank/sdk.cfg", dst: "sdk.cfg" },
      lang: "C (cc65, 65C02)", ext: ".gtr",
      describe: "JEWELS - falling-jewel match puzzle: grid logic, lock + match detection, gravity cascades, chain scoring.",
    },
    sports: {
      main: "templates/sports.c",
      runtime: [
        { src: "lib/gt/gametank.h", dst: "gametank.h" },
        { src: "lib/gt/gametank.c", dst: "gametank.c" },
        { src: "lib/gt/input.h", dst: "input.h" },
        { src: "lib/gt/input.c", dst: "input.c" },
        { src: "lib/gt/init.c", dst: "init.c" },
        { src: "lib/gt/banking.h", dst: "banking.h" },
        { src: "lib/gt/banking.c", dst: "banking.c" },
        { src: "lib/gt/banking2.s", dst: "banking2.s" },
        { src: "lib/gt/wait.s", dst: "wait.s" },
        { src: "lib/gt/interrupt.s", dst: "interrupt.s" },
        { src: "lib/gt/gfx/gfx_sys.h", dst: "gfx_sys.h" },
        { src: "lib/gt/gfx/gfx_sys.c", dst: "gfx_sys.c" },
        { src: "lib/gt/gfx/draw_queue.h", dst: "draw_queue.h" },
        { src: "lib/gt/gfx/draw_queue.c", dst: "draw_queue.c" },
        { src: "lib/gt/gfx/draw_direct.h", dst: "draw_direct.h" },
        { src: "lib/gt/gfx/draw_direct.c", dst: "draw_direct.c" },
        { src: "lib/gt/gfx/draw_util.s", dst: "draw_util.s" },
        { src: "lib/gt/gfx/sprites.h", dst: "sprites.h" },
        { src: "lib/gt/gfx/sprites.c", dst: "sprites.c" },
        { src: "lib/gt/audio/audio_coprocessor.h", dst: "audio_coprocessor.h" },
        { src: "lib/gt/audio/audio_coprocessor.c", dst: "audio_coprocessor.c" },
        { src: "lib/gt/audio/audio_fw_blob.s", dst: "audio_fw_blob.s" },
        { src: "lib/gt/audio/acp_image.bin", dst: "acp_image.bin" },
        { src: "lib/gt/audio/instruments.h", dst: "instruments.h" },
        { src: "lib/gt/audio/instruments.c", dst: "instruments.c" },
        { src: "lib/gt/audio/music.h", dst: "music.h" },
        { src: "lib/gt/audio/music.c", dst: "music.c" },
        { src: "lib/gt/audio/note_numbers.h", dst: "note_numbers.h" },
        { src: "lib/gt/audio/sine_256_-63_63.bin", dst: "sine_256_-63_63.bin" },
        { src: "lib/gt/feature/random/random.h", dst: "random.h" },
        { src: "lib/gt/feature/random/random.c", dst: "random.c" },
        { src: "lib/gt/gen/modules_enabled.h", dst: "modules_enabled.h" },
        { src: "lib/gt/gen/modules_enabled.inc", dst: "modules_enabled.inc" },
        { src: "lib/gt/gen/bank_nums.h", dst: "bank_nums.h" },
        { src: "lib/gt/gen/assets/assets_index.h", dst: "assets_index.h" },
        { src: "lib/gt/gen/assets/sdk_default.h", dst: "sdk_default.h" },
      ],
      // The gt_* helpers live beside the templates (examples/), not in the
      // platform lib - extraSources is the list that reads from there.
      extraSources: [
        { src: "templates/gt_palette.h", dst: "gt_palette.h" },
        { src: "templates/gt_draw.h", dst: "gt_draw.h" },
        { src: "templates/gt_sprites.h", dst: "gt_sprites.h" },
        { src: "templates/gt_hud.h", dst: "gt_hud.h" },
        { src: "templates/gt_sound.h", dst: "gt_sound.h" },
      ],
      linkerConfig: { presetSrc: "presets/gametank/sdk.cfg", dst: "sdk.cfg" },
      lang: "C (cc65, 65C02)", ext: ".gtr",
      players: 2,
      describe: "RALLY - play the CPU or move the second pad to take over. Aim with the paddle edges and race to seven points.",
    },
    racing: {
      main: "templates/racing.c",
      runtime: [
        { src: "lib/gt/gametank.h", dst: "gametank.h" },
        { src: "lib/gt/gametank.c", dst: "gametank.c" },
        { src: "lib/gt/input.h", dst: "input.h" },
        { src: "lib/gt/input.c", dst: "input.c" },
        { src: "lib/gt/init.c", dst: "init.c" },
        { src: "lib/gt/banking.h", dst: "banking.h" },
        { src: "lib/gt/banking.c", dst: "banking.c" },
        { src: "lib/gt/banking2.s", dst: "banking2.s" },
        { src: "lib/gt/wait.s", dst: "wait.s" },
        { src: "lib/gt/interrupt.s", dst: "interrupt.s" },
        { src: "lib/gt/gfx/gfx_sys.h", dst: "gfx_sys.h" },
        { src: "lib/gt/gfx/gfx_sys.c", dst: "gfx_sys.c" },
        { src: "lib/gt/gfx/draw_queue.h", dst: "draw_queue.h" },
        { src: "lib/gt/gfx/draw_queue.c", dst: "draw_queue.c" },
        { src: "lib/gt/gfx/draw_direct.h", dst: "draw_direct.h" },
        { src: "lib/gt/gfx/draw_direct.c", dst: "draw_direct.c" },
        { src: "lib/gt/gfx/draw_util.s", dst: "draw_util.s" },
        { src: "lib/gt/gfx/sprites.h", dst: "sprites.h" },
        { src: "lib/gt/gfx/sprites.c", dst: "sprites.c" },
        { src: "lib/gt/audio/audio_coprocessor.h", dst: "audio_coprocessor.h" },
        { src: "lib/gt/audio/audio_coprocessor.c", dst: "audio_coprocessor.c" },
        { src: "lib/gt/audio/audio_fw_blob.s", dst: "audio_fw_blob.s" },
        { src: "lib/gt/audio/acp_image.bin", dst: "acp_image.bin" },
        { src: "lib/gt/audio/instruments.h", dst: "instruments.h" },
        { src: "lib/gt/audio/instruments.c", dst: "instruments.c" },
        { src: "lib/gt/audio/music.h", dst: "music.h" },
        { src: "lib/gt/audio/music.c", dst: "music.c" },
        { src: "lib/gt/audio/note_numbers.h", dst: "note_numbers.h" },
        { src: "lib/gt/audio/sine_256_-63_63.bin", dst: "sine_256_-63_63.bin" },
        { src: "lib/gt/feature/random/random.h", dst: "random.h" },
        { src: "lib/gt/feature/random/random.c", dst: "random.c" },
        { src: "lib/gt/gen/modules_enabled.h", dst: "modules_enabled.h" },
        { src: "lib/gt/gen/modules_enabled.inc", dst: "modules_enabled.inc" },
        { src: "lib/gt/gen/bank_nums.h", dst: "bank_nums.h" },
        { src: "lib/gt/gen/assets/assets_index.h", dst: "assets_index.h" },
        { src: "lib/gt/gen/assets/sdk_default.h", dst: "sdk_default.h" },
      ],
      // The gt_* helpers live beside the templates (examples/), not in the
      // platform lib - extraSources is the list that reads from there.
      extraSources: [
        { src: "templates/gt_palette.h", dst: "gt_palette.h" },
        { src: "templates/gt_draw.h", dst: "gt_draw.h" },
        { src: "templates/gt_sprites.h", dst: "gt_sprites.h" },
        { src: "templates/gt_hud.h", dst: "gt_hud.h" },
        { src: "templates/gt_sound.h", dst: "gt_sound.h" },
      ],
      linkerConfig: { presetSrc: "presets/gametank/sdk.cfg", dst: "sdk.cfg" },
      lang: "C (cc65, 65C02)", ext: ".gtr",
      describe: "SLIPWAY - top-down road racer: moving lane stripes, rival cars to dodge, distance score, crash + lives.",
    },
  },
  // sync32 - an RP2350-based console. No PPU/tilemap/OAM/banking: a cart is
  // game_main(api) drawing into a flat 8-bit canvas, so these templates carry
  // no runtime/crt0/linker files at all (the SDK ships in
  // romdev-platform-sync32 and build({platform:'sync32'}) supplies it).
  sync32: {
    shmup: {
      main: "templates/shmup.c", runtime: [], lang: "C (arm-none-eabi, cortex-m33)", ext: ".s32",
      describe: "STARFALL - vertical shooter with a chain multiplier, hold B for precision movement, high score in save slot 0.",
    },
    platformer: {
      main: "templates/platformer.c", runtime: [], lang: "C (arm-none-eabi, cortex-m33)", ext: ".s32",
      describe: "SKYHOP - side-scroller: gravity + jump arc, swept tile collision, follow camera, parallax hills, coins.",
    },
    puzzle: {
      main: "templates/puzzle.c", runtime: [], lang: "C (arm-none-eabi, cortex-m33)", ext: ".s32",
      describe: "CASCADE - match four horizontally or vertically. A cycles color and B drops onto the landing guide. Chains earn bonus points.",
    },
    sports: {
      main: "templates/sports.c", runtime: [], lang: "C (arm-none-eabi, cortex-m33)", ext: ".s32",
      players: 2,
      describe: "RALLY - 2P paddle versus with angle-off-the-paddle physics; falls back to a beatable AI when pad 1 reports connected==0.",
    },
    racing: {
      main: "templates/racing.c", runtime: [], lang: "C (arm-none-eabi, cortex-m33)", ext: ".s32",
      describe: "OVERDRIVE - lane racer: eased lane steering, striped kerbs, traffic, hold A to boost for extra points.",
    },
  },
  nes: {
    default: {
      main: "templates/default.c",
      runtime: [
        { src: "lib/c/nes_runtime.h", dst: "nes_runtime.h" },
        { src: "lib/c/nes_runtime.c", dst: "nes_runtime.c" },
      ],
      crt0: { presetSrc: "presets/nes/chr-ram-runtime.crt0.s", dst: "chr-ram-runtime.crt0.s" },
      linkerConfig: { presetSrc: "presets/nes/chr-ram-runtime.cfg", dst: "chr-ram-runtime.cfg" },
      lang: "C (cc65)",
      ext: ".nes",
      describe: "Orbit - a bouncing sprite, tiled starfield, pulse effects and A to reverse.",
    },
    hello_sprite: {
      main: "templates/hello_sprite.c",
      runtime: [
        { src: "lib/c/nes_runtime.h", dst: "nes_runtime.h" },
        { src: "lib/c/nes_runtime.c", dst: "nes_runtime.c" },
      ],
      crt0: { presetSrc: "presets/nes/chr-ram-runtime.crt0.s", dst: "chr-ram-runtime.crt0.s" },
      linkerConfig: { presetSrc: "presets/nes/chr-ram-runtime.cfg", dst: "chr-ram-runtime.cfg" },
      lang: "C (cc65)",
      ext: ".nes",
      describe: "Firefly - d-pad movement, A dash, star pickups and a score counter.",
    },
    tile_engine: {
      main: "templates/tile_engine.c",
      runtime: [
        { src: "lib/c/nes_runtime.h", dst: "nes_runtime.h" },
        { src: "lib/c/nes_runtime.c", dst: "nes_runtime.c" },
      ],
      crt0: { presetSrc: "presets/nes/chr-ram-runtime.crt0.s", dst: "chr-ram-runtime.crt0.s" },
      linkerConfig: { presetSrc: "presets/nes/chr-ram-runtime.cfg", dst: "chr-ram-runtime.cfg" },
      lang: "C (cc65)",
      ext: ".nes",
      describe: "32×30 tile map + room transitions. Walls, doors, collision, multi-screen.",
    },
    /* ── Genre scaffolds (R14, 2026-05-26) ── */
    shmup: {
      main: "templates/shmup.c",
      runtime: [
        { src: "lib/c/nes_runtime.h", dst: "nes_runtime.h" },
        { src: "lib/c/nes_runtime.c", dst: "nes_runtime.c" },
      ],
      crt0: { presetSrc: "presets/nes/chr-ram-runtime.crt0.s", dst: "chr-ram-runtime.crt0.s" },
      linkerConfig: { presetSrc: "presets/nes/chr-ram-runtime.cfg", dst: "chr-ram-runtime.cfg" },
      lang: "C (cc65)",
      ext: ".nes",
      describe: "NOVA SENTRY - complete vertical shooter: title shell (1P/2P co-op select), shared-lives co-op, bullet/enemy pools, wave spawner, score + battery hi-score, music + SFX, sprite-0-hit split (fixed HUD over a drifting starfield).",
      players: "1-2 (simultaneous co-op)",
      sram: "battery hi-score at $6000 (hiscore_load/save; iNES battery bit in the crt0)",
      mechanics: ["projectile pools", "wave spawner", "AABB collision", "shared-lives co-op", "title/play/game-over state machine"],
      techniques: [
        "sprite-0-hit split scroll (fixed HUD over scrolling field)",
        "vblank-budget VRAM queue (asm drain in the crt0 NMI)",
        "battery SRAM hi-score (magic + checksum)",
        "CHR-RAM tile upload + 1bpp font",
      ],
    },
    platformer: {
      main: "templates/platformer.c",
      extraSources: [
        { src: "templates/platformer-game.h", dst: "game.h" },
        { src: "templates/platformer-art.h", dst: "art.h" },
        { src: "templates/platformer-audio.h", dst: "audio.h" },
      ],
      runtime: [
        { src: "lib/c/nes_runtime.h", dst: "nes_runtime.h" },
        { src: "lib/c/nes_runtime.c", dst: "nes_runtime.c" },
      ],
      crt0: { presetSrc: "presets/nes/chr-ram-runtime.crt0.s", dst: "chr-ram-runtime.crt0.s" },
      linkerConfig: { presetSrc: "presets/nes/chr-ram-runtime.cfg", dst: "chr-ram-runtime.cfg" },
      lang: "C (cc65)",
      ext: ".nes",
      describe: "LEDGE LEAPER - jump, collect and return home. Edit game.h for PICKUP_NAME and PICKUP_GOAL (1-5). Set 0 for the side-scrolling platformer: gravity + Q4.4 sub-pixel jump physics, one-way platforms, pits and spikes, coins + distance scoring, battery hi-score. 2P is classic alternating turns (P2 on controller 2) with per-player score and lives. Sprite-0-hit split: fixed HUD over a seamlessly looping scrolling level.",
      players: "1-2 (alternating turns; P2 on controller 2)",
      sram: "battery hi-score (hiscore_load/save)",
      mechanics: ["gravity-jump physics (Q4.4 fixed point)", "one-way platform collision via column map", "horizontal scrolling with camera wall", "pits + spike hazards", "coin pickup + distance scoring", "alternating 2P turns with per-player lives"],
      techniques: [
        "sprite-0-hit split scroll (two-phase PPUSTATUS poll)",
        "dual-nametable seamless 256px level loop",
        "world-anchored sprite objects",
        "queued VRAM HUD updates",
        "battery SRAM hi-score",
      ],
    },
    puzzle: {
      main: "templates/puzzle.c",
      runtime: [
        { src: "lib/c/nes_runtime.h", dst: "nes_runtime.h" },
        { src: "lib/c/nes_runtime.c", dst: "nes_runtime.c" },
      ],
      crt0: { presetSrc: "presets/nes/chr-ram-runtime.crt0.s", dst: "chr-ram-runtime.crt0.s" },
      linkerConfig: { presetSrc: "presets/nes/chr-ram-runtime.cfg", dst: "chr-ram-runtime.cfg" },
      lang: "C (cc65)",
      ext: ".nes",
      describe: "GEM DUEL - falling-gem match-3: 1P marathon with levels and cascade chains; 2P simultaneous split-board versus where chains send garbage rows to the opponent. Battery hi-score.",
      players: "1-2 (2P = simultaneous versus, split boards)",
      sram: "battery hi-score (hiscore_load/save)",
      mechanics: ["falling-piece control", "match-3 in 4 directions", "cascade chains with multipliers", "garbage attack rows", "soft drop + levels", "split-board versus"],
      techniques: [
        "vblank-budgeted board repaint (dirty-row bitmask, 1 row/frame)",
        "attribute-table palette regions (2-aligned wells)",
        "absolute-RAM arrays in the $0500 user scratch page",
        "battery SRAM hi-score",
        "stage-then-wait OAM order",
      ],
    },
    sports: {
      main: "templates/sports.c",
      runtime: [
        { src: "lib/c/nes_runtime.h", dst: "nes_runtime.h" },
        { src: "lib/c/nes_runtime.c", dst: "nes_runtime.c" },
      ],
      crt0: { presetSrc: "presets/nes/chr-ram-runtime.crt0.s", dst: "chr-ram-runtime.crt0.s" },
      linkerConfig: { presetSrc: "presets/nes/chr-ram-runtime.cfg", dst: "chr-ram-runtime.cfg" },
      lang: "C (cc65)",
      ext: ".nes",
      describe: "COURT CLASH - head-to-head court game: 1P vs a beatable CPU or 2P simultaneous versus, first to 5, battery-backed best CPU win streak.",
      players: "1-2 (1P vs CPU / 2P simultaneous versus)",
      sram: "longest 1P win streak vs the CPU (hiscore_load/save)",
      mechanics: ["versus match flow (first-to-5, result screen)", "CPU opponent (speed-capped ball chase)", "2P simultaneous input (both ports)", "edge-hit ball deflection with random spin", "serve pause + alternating serve angle"],
      techniques: [
        "queued HUD text (text_draw_u16) during rendering",
        "PPU-off court/title paint (vram_unsafe_set/text_draw_unsafe)",
        "stage-then-wait OAM order with deterministic sprite slots",
        "xorshift16 PRNG to break deterministic-rally limit cycles",
        "battery PRG-RAM record via hiscore_save",
      ],
    },
    racing: {
      main: "templates/racing.c",
      runtime: [
        { src: "lib/c/nes_runtime.h", dst: "nes_runtime.h" },
        { src: "lib/c/nes_runtime.c", dst: "nes_runtime.c" },
      ],
      crt0: { presetSrc: "presets/nes/chr-ram-runtime.crt0.s", dst: "chr-ram-runtime.crt0.s" },
      linkerConfig: { presetSrc: "presets/nes/chr-ram-runtime.cfg", dst: "chr-ram-runtime.cfg" },
      lang: "C (cc65)",
      ext: ".nes",
      describe: "THROTTLE FEUD - top-down vertically-scrolling road racer: scroll_y BG scroll with the wrap-at-240 idiom, streamed roadside scenery via queued tile writes, sprite-digit HUD. 1P: 4 lanes, A/B speed, best distance to battery SRAM. 2P: simultaneous split-lane versus (solid divider, first to 3 crashes loses).",
      players: "1-2 (2P = simultaneous versus, split lanes)",
      sram: "best 1P distance (uint16, 1 unit = 16 scrolled px; hiscore_load/save)",
      mechanics: ["lane steering", "speed control (1P)", "traffic dodging", "crash lives + invulnerability blink", "distance checkpoints", "split-lane versus"],
      techniques: [
        "vertical BG scroll with 240-wrap",
        "streaming-row scenery via queued tile writes",
        "sprite-based HUD (8-per-scanline budgeting)",
        "battery SRAM hi-score",
        "PPU-off full repaint screens",
        "xorshift16 PRNG",
      ],
    },
    /* bundled-driver music demo. FamiTone2 engine +
     * cc65 bridge + example track, all ship as source under lib/asm. */
    music_demo: {
      main: "templates/music_demo.c",
      runtime: [
        { src: "lib/c/nes_runtime.h", dst: "nes_runtime.h" },
        { src: "lib/c/nes_runtime.c", dst: "nes_runtime.c" },
        { src: "lib/asm/famitone2.s", dst: "famitone2.s" },
        { src: "lib/asm/famitone_bridge.s", dst: "famitone_bridge.s" },
        { src: "lib/asm/music_data.s", dst: "music_data.s" },
        { src: "lib/asm/LICENSE-FAMITONE", dst: "LICENSE-FAMITONE" },
      ],
      crt0: { presetSrc: "presets/nes/chr-ram-runtime.crt0.s", dst: "chr-ram-runtime.crt0.s" },
      linkerConfig: { presetSrc: "presets/nes/chr-ram-runtime.cfg", dst: "chr-ram-runtime.cfg" },
      lang: "C (cc65)",
      ext: ".nes",
      describe: "Continuous multi-channel music demo using bundled FamiTone2 (Shiru, public domain). Engine .s + bridge .s + example track .s ship as sources alongside main.c. Swap music_data.s for your own song (text2data converts FamiTracker .txt exports).",
    },
  },
  gb: {
    default: {
      main: "templates/default.c",
      runtime: [
        { src: "lib/c/gb_hardware.h", dst: "gb_hardware.h" },
        { src: "lib/c/gb_runtime.h", dst: "gb_runtime.h" },
        { src: "lib/c/gb_runtime.c", dst: "gb_runtime.c" },
        { src: "lib/c/gb_crt0.s", dst: "gb_crt0.s" },
        { src: "lib/c/patch-header.js", dst: "patch-header.js" },
      ],
      lang: "C (SDCC sm83)",
      ext: ".gb",
      describe: "Pulse Wall. A bouncing orb plays a note on each rebound. A and B reverse the horizontal and vertical motion.",
    },
    hello_sprite: {
      main: "templates/hello_sprite.c",
      runtime: [
        { src: "lib/c/gb_hardware.h", dst: "gb_hardware.h" },
        { src: "lib/c/gb_runtime.h", dst: "gb_runtime.h" },
        { src: "lib/c/gb_runtime.c", dst: "gb_runtime.c" },
        { src: "lib/c/gb_crt0.s", dst: "gb_crt0.s" },
        { src: "lib/c/patch-header.js", dst: "patch-header.js" },
      ],
      lang: "C (SDCC sm83)",
      ext: ".gb",
      describe: "Star Hopper. Steer the rocket with the D-pad, hold B for boost and tap A to chirp. Demonstrates shadow OAM and DMA.",
    },
    tile_engine: {
      main: "templates/tile_engine.c",
      runtime: [
        { src: "lib/c/gb_hardware.h", dst: "gb_hardware.h" },
        { src: "lib/c/gb_runtime.h", dst: "gb_runtime.h" },
        { src: "lib/c/gb_runtime.c", dst: "gb_runtime.c" },
        { src: "lib/c/gb_crt0.s", dst: "gb_crt0.s" },
        { src: "lib/c/patch-header.js", dst: "patch-header.js" },
      ],
      lang: "C (SDCC sm83)",
      ext: ".gb",
      describe: "Sun Vault. Collect three suns across connected 20×18 rooms. Demonstrates map collision, doors and pickup chimes.",
    },
    shmup: {
      main: "templates/shmup.c",
      runtime: [
        { src: "lib/c/gb_hardware.h", dst: "gb_hardware.h" },
        { src: "lib/c/gb_runtime.h", dst: "gb_runtime.h" },
        { src: "lib/c/gb_runtime.c", dst: "gb_runtime.c" },
        { src: "lib/c/gb_crt0.s", dst: "gb_crt0.s" },
        { src: "lib/c/patch-header.js", dst: "patch-header.js" },
      ],
      lang: "C (SDCC sm83)",
      ext: ".gb",
      describe: "METEOR MILITIA - complete GB vertical shooter: press-start title shell with battery-persistent hi-score (MBC1+RAM+BATTERY declared in the crt0 header, $0A enable sequence, magic+checksum record, survives power cycles), and the GB signature - a WINDOW-layer fixed HUD (WX=7/WY=128, LCDC bit 5) over an SCY-scrolling starfield, no raster tricks. Wave spawner, AABB collisions, APU tune + SFX, divide-free painters (the sm83 has no divider). 1P by design: link-cable multiplayer can't be emulated single-instance (noted in-file).",
      players: "1 (one controller; link cable unemulatable single-instance)",
      sram: "MBC1 cart RAM via the save_ram region (8KB) - crt0-declared battery cart, checksummed record, verified across hardReset",
      mechanics: ["projectile pools", "wave spawner", "AABB collision", "lives + respawn knockback", "battery-persistent hi-score", "title/play/game-over state machine"],
      techniques: [
        "window-layer fixed HUD (WX+7 quirk, bottom-strip placement)",
        "MBC1 $0A RAM-enable sequence",
        "shadow OAM + HRAM OAM-DMA stub",
        "one-item-per-vblank VRAM commit queue",
        "HALT-driven vblank wait",
        "divide-free pattern + decimal math",
      ],
    },
    platformer: {
      main: "templates/platformer.c",
      runtime: [
        { src: "lib/c/gb_hardware.h", dst: "gb_hardware.h" },
        { src: "lib/c/gb_runtime.h", dst: "gb_runtime.h" },
        { src: "lib/c/gb_runtime.c", dst: "gb_runtime.c" },
        { src: "lib/c/gb_crt0.s", dst: "gb_crt0.s" },
        { src: "lib/c/patch-header.js", dst: "patch-header.js" },
      ],
      lang: "C (SDCC sm83)",
      ext: ".gb",
      describe: "GULLY GALLOP - complete GB side-scrolling platformer: press-start title shell with battery-persistent hi-score (MBC1+RAM+BATTERY crt0 header, $0A enable sequence, magic+checksum record, survives power cycles), and the GB signature WINDOW-layer fixed HUD (WX=7/WY=128) over an SCX-scrolled, seamlessly looping 256-px column-map level. Gravity + Q4.4 sub-pixel jump physics, one-way platforms, lethal pits, drifting spikes, coins + distance scoring, one-way runner camera, APU tune + SFX, divide-free painters. 1P by design: link-cable multiplayer can't be emulated single-instance (noted in-file).",
      players: "1 (one controller; link cable unemulatable single-instance)",
      sram: "MBC1 cart RAM via the save_ram region (8KB) - crt0-declared battery cart, checksummed record, verified across hardReset",
      mechanics: ["gravity + Q4.4 jump physics", "one-way platforms (6-px landing window)", "pits + spikes + coins", "distance + coin scoring", "one-way scroll-wall camera", "lives + respawn breather", "battery-persistent hi-score"],
      techniques: [
        "window-layer fixed HUD (WX+7 quirk, bottom strip)",
        "seamless uint8 SCX wrap over a 32-column level map",
        "MBC1 $0A RAM-enable sequence",
        "shadow OAM + HRAM OAM-DMA stub",
        "one-item-per-vblank VRAM commit queue (wrap-aware text)",
        "divide-free pattern + decimal math",
      ],
    },
    puzzle: {
      main: "templates/puzzle.c",
      runtime: [
        { src: "lib/c/gb_hardware.h", dst: "gb_hardware.h" },
        { src: "lib/c/gb_runtime.h", dst: "gb_runtime.h" },
        { src: "lib/c/gb_runtime.c", dst: "gb_runtime.c" },
        { src: "lib/c/gb_crt0.s", dst: "gb_crt0.s" },
        { src: "lib/c/patch-header.js", dst: "patch-header.js" },
      ],
      lang: "C (SDCC sm83)",
      ext: ".gb",
      describe: "SHALE WELL - falling-stone match-3 to the full contract (the monochrome DMG take on a jewel matcher): an 8x15 well, five stone KINDS told apart by 2bpp TILE SHAPE through one DMG BGP palette (stripe/checker/ring/brick/diamond - the DMG answer to the GBC's six colors), move/cycle/soft-drop/hard-drop, 3+ clears in all 4 directions, gravity cascades chain for bonus, magic stone every 18th piece, levels speed up. 1P marathon (link-cable 2P unemulatable single-instance - noted in-file). Locked well rides the vblank COLLECT/FLUSH queue with an idle scrub; window-layer HUD; battery hi-score (MBC1+RAM+BATTERY, verified across power cycles); APU melody + SFX. Board arrays pinned via __at($C200) so it builds with the default recipe.",
      players: "1 (handheld - link-cable 2P not emulatable single-instance)",
      sram: "MBC1+RAM+BATTERY, 8KB at $A000 ($0A-gated, magic+checksum), verified across hardReset",
      mechanics: ["falling-trio control", "match-3 in 4 directions", "gravity + cascade chains", "magic-stone target clear", "levels", "battery hi-score"],
      techniques: [
        "DMG tile-shape stone kinds (one BGP palette, no CGB regs)",
        "vblank COLLECT/FLUSH queue + idle scrub",
        "window-layer HUD",
        "__at() WRAM pinning past the shadow-OAM page (default-recipe build)",
        "battery SRAM save ($0A enable dance)",
      ],
    },
    sports: {
      main: "templates/sports.c",
      runtime: [
        { src: "lib/c/gb_hardware.h", dst: "gb_hardware.h" },
        { src: "lib/c/gb_runtime.h", dst: "gb_runtime.h" },
        { src: "lib/c/gb_runtime.c", dst: "gb_runtime.c" },
        { src: "lib/c/gb_crt0.s", dst: "gb_crt0.s" },
        { src: "lib/c/patch-header.js", dst: "patch-header.js" },
      ],
      lang: "C (SDCC sm83)",
      ext: ".gb",
      describe: "CAROM COAST - head-to-head court game to the full contract (the monochrome DMG take on a versus paddle game): press-start title, 1P vs a beatable chase-AI CPU, first-to-5 match flow into a result screen, GB APU ch1 melody + ch2 SFX. The ball 'caroms' - rail ricochets + edge-deflection where it strikes your paddle; a +/-1 PRNG spin guarantees an idle rally ENDS (no infinite limit cycle). Paddles told apart by SHADE on the 4-grey DMG (you black OBP0, CPU lighter OBP1). Window-layer fixed HUD; score/record/result-text ride the vblank COMMIT queue (<=5 cells/frame - a full line dropped in one batch). Longest 1P win streak persists to battery SRAM (MBC1+RAM+BATTERY, magic+checksum, verified across power cycles). 1P by design - link-cable 2P unemulatable single-instance (noted in-file).",
      players: "1 (1P vs a beatable CPU - no link-cable 2P single-instance)",
      sram: "longest 1P win streak vs the CPU (MBC1+RAM+BATTERY, magic+checksum, verified across hardReset)",
      mechanics: ["versus match flow (first-to-5, result screen)", "beatable chase-AI CPU (speed-capped ball chase)", "edge-hit deflection + rail caroms with PRNG spin", "serve pause + alternating serve angle", "win-streak record that dies on a loss"],
      techniques: [
        "window-layer fixed HUD",
        "vblank COMMIT queue for score/record/result text (<=5 cells/frame)",
        "shadow-OAM + HRAM OAM-DMA stub, paddles by OBP0/OBP1 shade",
        "xorshift16 PRNG to break deterministic-rally limit cycles",
        "battery SRAM record via the $0A MBC1 RAM-gate dance",
        "LCD-off court/title paint",
      ],
    },
    racing: {
      main: "templates/racing.c",
      runtime: [
        { src: "lib/c/gb_hardware.h", dst: "gb_hardware.h" },
        { src: "lib/c/gb_runtime.h", dst: "gb_runtime.h" },
        { src: "lib/c/gb_runtime.c", dst: "gb_runtime.c" },
        { src: "lib/c/gb_crt0.s", dst: "gb_crt0.s" },
        { src: "lib/c/patch-header.js", dst: "patch-header.js" },
      ],
      lang: "C (SDCC sm83)",
      ext: ".gb",
      describe: "TARMAC TILT - top-down vertical road racer to the full contract: press-start title (no 2P - link cable unemulatable single-instance), the road scrolls via SCY into a 256-px map (seamless uint8 wrap, no helper - contrast taught vs NES 240 / SMS 224 garbage-row / Genesis hardware-masked plane), four lanes, A/UP accelerate + B/DOWN brake (speed 1-4), LEFT/RIGHT lane tilt, overtaking traffic pool, 3-crash lives with invuln blink, best DISTANCE to battery SRAM (magic+checksum, verified across power cycles), window-layer HUD, GB APU music + SFX, divide-free digit math.",
      players: "1 (handheld - link-cable 2P not emulatable single-instance)",
      sram: "MBC1 cart RAM via the save_ram region (8KB) - crt0-declared battery cart, best-distance magic+checksum record, verified across hardReset",
      mechanics: ["lane steering", "speed control 1-4", "overtaking traffic pool", "crash lives + invuln blink", "best-distance persistence"],
      techniques: [
        "SCY vertical road scroll (256-px seamless uint8 wrap)",
        "window-layer fixed HUD",
        "one-item-per-vblank VRAM commit queue",
        "battery SRAM best-distance ($0A enable dance)",
        "divide-free digit math",
      ],
    },
    /* hUGEDriver music demo. Ships a compact SDCC-native music
     * driver with the upstream hUGEDriver function surface plus a
     * hand-authored sample song. Source-visible: the full upstream
     * RGBDS asm is bundled alongside as hUGEDriver.upstream.asm. */
    music_demo: {
      main: "templates/music_demo.c",
      runtime: [
        { src: "lib/c/gb_hardware.h",          dst: "gb_hardware.h" },
        { src: "lib/c/gb_runtime.h",           dst: "gb_runtime.h" },
        { src: "lib/c/gb_runtime.c",           dst: "gb_runtime.c" },
        { src: "lib/c/gb_crt0.s",              dst: "gb_crt0.s" },
        { src: "lib/c/patch-header.js",        dst: "patch-header.js" },
        { src: "lib/c/hUGEDriver.h",           dst: "hUGEDriver.h" },
        { src: "lib/c/hUGEDriver.c",           dst: "hUGEDriver.c" },
        { src: "lib/c/song_data.c",            dst: "song_data.c" },
        { src: "lib/c/hUGEDriver.upstream.asm",dst: "hUGEDriver.upstream.asm" },
        { src: "lib/c/LICENSE-HUGEDRIVER",     dst: "LICENSE-HUGEDRIVER" },
      ],
      lang: "C (SDCC sm83)",
      ext: ".gb",
      describe: "Step Lights. A and B mute melody and bass. Left/right cue patterns. Bundled hUGEDriver sample song with a sixteen-step display and noise percussion.",
    },
  },

  // ── PC Engine (cc65 HuC6280) - direct VDC/VCE/PSG helper lib + examples ──
  // The helper lib (pce_video.c/pce_input.c/pce_sound.c + pce_hw.h) is copied as
  // runtime; each template's main is a verified playable example.
  pce: (() => {
    const PCE_RUNTIME = [
      { src: "lib/c/pce_hw.h", dst: "pce_hw.h" },
      { src: "lib/c/pce_video.c", dst: "pce_video.c" },
      { src: "lib/c/pce_input.c", dst: "pce_input.c" },
      { src: "lib/c/pce_sound.c", dst: "pce_sound.c" },
    ];
    const mk = (name, describe) => ({ main: `${name}/main.c`, runtime: PCE_RUNTIME, lang: "C (cc65)", ext: ".pce", describe });
    return {
      default: mk("sprite_move", "Move a shaded sprite over a tiled backdrop. Hold I for double-time music and palette pulses. Same example as sprite_move."),
      sprite_move: mk("sprite_move", "Use the d-pad to move a 16×16 sprite. Hold I to double the tempo. Demonstrates VCE colors, VRAM uploads, SATB DMA, input and PSG."),
      music_sfx: mk("music_sfx", "Switch between two eight-step melodies with II and trigger a channel-2 sweep with I. The on-screen sequencer follows the lead."),
      catch_game: mk("catch_game", "Catch fruit with a two-cell paddle. Includes three lives, scoring, PSG feedback and a RUN restart."),
      shmup: {
        ...mk("shmup", "ZENITH BARRAGE - complete PCE vertical shooter: title shell with in-session hi-score (a bare HuCard can't save - BRAM is peripheral-only; the bank-$F7 TAM/$1807-unlock dance is documented in-file as the real-hardware path), and the PCE signature - a 64x32 boss built from exactly TWO 32x32 SATB entries moving as one unit. Wave spawner, AABB collisions, 3-song PSG music + SFX, banded twinkling starfield. 1P by design: geargrafx ships TurboTap disabled, so port-2 input cannot reach the game (noted in-file)."),
        players: "1 (stock PCE has one pad port; TurboTap exists in-core but disabled - future host core-option round)",
        sram: "none - a bare HuCard cannot save; BRAM (bank $F7) is PERIPHERAL-ONLY on real hardware (CD-ROM² unit / Tennokoe Bank / Memory Base 128). In-session hi-score only, like the 2600/Lynx; the BRAM mapping + write-lock are documented in-file as the real-hardware path.",
        mechanics: ["projectile pools", "wave spawner", "AABB collision", "multi-sprite boss with HP/phases", "lives + mercy invulnerability", "in-session hi-score (HuCards can't save)", "title/play/game-over state machine"],
        techniques: [
          "HuC6270 large sprites (32x32 CGX/CGY, 4-aligned patterns)",
          "two-entry composite boss",
          "shadow SATB + R19 vblank DMA",
          "TAM bank-mapping thunks from C",
          "BRAM $1807 write-unlock",
          "BAT glyph font + partial HUD repaint",
          "PSG divider-table music",
        ],
      },
      platformer: {
        ...mk("platformer", "GLADE DASH - complete PC Engine side-scrolling platformer: title/1P/2P-alternating-turns shell, gravity + Q4.4 sub-pixel jump physics, one-way slabs, lethal pits + spikes, coins + distance scoring, in-session hi-score (a bare HuCard can't save - BRAM is peripheral-only; the bank-$F7 TAM/$1807-unlock dance is documented in-file as the real-hardware path), 3-song PSG music + SFX. The PCE signature on top: hardware BG scroll via the BXR register with column-streaming for a 768px looping world, plus a 32x32 large multi-cell hero (one SATB entry, 4-aligned pattern) with a walk cycle. Real 2P alternating turns - the host enables the TurboTap so port-1 input reaches player 2 (verified). CAVEAT: no hardware window/raster split in the minimal lib, so the HUD is a painted band that scrolls with the world but reads continuously (a raster-IRQ BXR reset can make it truly fixed - TROUBLESHOOTING note)."),
        players: "1-2 (2P alternating turns; P2 via TurboTap port 1, host-enabled - verified port-1 reaches P2)",
        sram: "none - a bare HuCard cannot save; BRAM (bank $F7) is PERIPHERAL-ONLY on real hardware (CD-ROM² unit / Tennokoe Bank / Memory Base 128). In-session hi-score only, like the 2600/Lynx; the BRAM mapping + write-lock are documented in-file as the real-hardware path.",
        mechanics: ["gravity + sub-pixel jump physics", "one-way platforms", "pits + spikes", "coins + distance scoring", "one-way scroll-wall camera", "alternating 2P turns (per-player score/lives)", "in-session hi-score (HuCards can't save)"],
        techniques: [
          "hardware BG scroll (VDC BXR) + column streaming",
          "32x32 large hero sprite (CGX/CGY, 4-aligned pattern)",
          "2-frame walk-cycle VRAM swap",
          "shadow SATB + R19 vblank DMA",
          "TAM bank-mapping thunks from C",
          "BRAM $1807 write-unlock",
          "TurboTap 2P via joy_read(JOY_2)",
        ],
      },
      puzzle: {
        ...mk("puzzle", "TUMBLE TIDE - complete PC Engine falling-trio versus puzzle: title/1P-marathon/2P-simultaneous-versus shell, falling-trio match-3 (4-direction clears, gravity, cascade chains, levels), in-session hi-score (a bare HuCard can't save - BRAM is peripheral-only; the bank-$F7 TAM/$1807-unlock dance is documented in-file as the real-hardware path), PSG music + SFX. The board is the VDC BAT tilemap with whole-board repaints - the inverse of the NES vblank-queue famine (taught in-file). Real 2P simultaneous versus with garbage attacks: a cascade chain floods garbage rows into your rival's well; P2 on the TurboTap (host-enabled port 1, verified). 6x12 wells, split board in versus."),
        players: "1-2 (2P simultaneous versus; P2 via TurboTap port 1, host-enabled - verified port-1 reaches P2)",
        sram: "none - a bare HuCard cannot save; BRAM (bank $F7) is PERIPHERAL-ONLY on real hardware (CD-ROM² unit / Tennokoe Bank / Memory Base 128). In-session hi-score only, like the 2600/Lynx; the BRAM mapping + write-lock are documented in-file as the real-hardware path.",
        mechanics: ["falling-trio match-3", "4-direction line clears", "gravity + cascade chains (multiplied score)", "levels (1P speed-up)", "2P simultaneous versus split board", "garbage-row attacks", "in-session hi-score (HuCards can't save)"],
        techniques: [
          "whole-board VDC BAT repaint (vs NES vblank-queue famine)",
          "BAT glyph font + HUD",
          "shadow SATB + R19 vblank DMA (3 trio sprites/player)",
          "per-colour BG sub-palettes for one cell-tile shape",
          "TAM bank-mapping thunks from C",
          "BRAM $1807 write-unlock",
          "TurboTap 2P via joy_read(JOY_2)",
        ],
      },
      sports: {
        ...mk("sports", "SPIKE SURGE - complete PC Engine versus court game (paddle-and-ball lineage): title/1P-vs-CPU/2P-simultaneous-versus shell, first-to-5 match flow with a result screen, beatable chase-AI CPU, PRNG rally spin so idle matches provably END, in-session best-win-streak record (a bare HuCard can't save - BRAM is peripheral-only; documented in-file), 3-song PSG music + SFX. Real 2P simultaneous versus: P2 on the TurboTap (host-enabled port 1, verified). Court is the VDC BAT tilemap; paddles + ball are SATB sprites."),
        players: "1-2 (1P vs beatable CPU, or 2P simultaneous versus; P2 via TurboTap port 1, host-enabled - verified port-1 reaches P2)",
        sram: "none - a bare HuCard cannot save; BRAM (bank $F7) is PERIPHERAL-ONLY on real hardware (CD-ROM² unit / Tennokoe Bank / Memory Base 128). In-session best-win-streak only, like the 2600/Lynx; the BRAM mapping + write-lock are documented in-file as the real-hardware path.",
        mechanics: ["paddle/ball court physics", "edge-deflection parry angle", "1P beatable chase-AI CPU", "2P simultaneous versus", "first-to-5 match + result screen", "PRNG rally spin (idle matches end)", "in-session win-streak record (HuCards can't save)"],
        techniques: [
          "whole-screen VDC BAT paint (court)",
          "BAT glyph font + HUD band",
          "shadow SATB + R19 vblank DMA (7 sprites)",
          "TAM bank-mapping thunks from C",
          "BRAM $1807 write-unlock",
          "PSG divider-table 2-channel music",
          "TurboTap 2P via joy_read(JOY_2)",
        ],
      },
      racing: {
        ...mk("racing", "PINION PURSUIT - complete PC Engine top-down road racer: title/1P-race/2P-simultaneous-split-lane-versus shell, hardware BG Y-scroll road via the VDC BYR register with per-row scenery streaming (no NES 240-wrap / SMS 224-wrap - the VDC masks BYR to the 256px BAT in hardware), 1P speed control + an in-session best distance (a bare HuCard can't save - BRAM is peripheral-only; the bank-$F7 TAM/$1807-unlock dance is documented in-file as the real-hardware path), 2-channel PSG music + SFX. Real 2P simultaneous versus: P2 on the TurboTap (host-enabled port 1, verified). CAVEAT: no hardware window/raster split in the minimal lib, so the HUD is a SPRITE HUD (screen-space digits) and the title/result screens use a static road backdrop - only the play state scrolls."),
        players: "1-2 (1P endless race, or 2P simultaneous split-lane versus; P2 via TurboTap port 1, host-enabled - verified port-1 reaches P2)",
        sram: "none - a bare HuCard cannot save; BRAM (bank $F7) is PERIPHERAL-ONLY on real hardware (CD-ROM² unit / Tennokoe Bank / Memory Base 128). In-session best-distance only, like the 2600/Lynx; the BRAM mapping + write-lock are documented in-file as the real-hardware path.",
        mechanics: ["lane steering", "speed control (1P)", "traffic pool + AABB", "crash/lives", "best-distance scoring", "2P split-lane versus", "in-session best distance (HuCards can't save)"],
        techniques: [
          "hardware BG Y-scroll (VDC BYR) + per-row streaming",
          "sprite HUD digits (screen-space over a scrolling road)",
          "shadow SATB + R19 vblank DMA",
          "TAM bank-mapping thunks from C",
          "BRAM $1807 write-unlock",
          "PSG divider-table 2-channel music",
          "TurboTap 2P via joy_read(JOY_2)",
        ],
      },
    };
  })(),

  // ── MSX (SDCC z80) - direct-port VDP/PSG helper lib + cart crt0 + examples ──
  msx: (() => {
    const MSX_RUNTIME = [
      { src: "lib/c/msx_hw.h", dst: "msx_hw.h" },
      { src: "lib/c/msx_vdp.c", dst: "msx_vdp.c" },
    ];
    const MSX_CRT0 = { presetSrc: "lib/c/msx_crt0.s", dst: "msx_crt0.s" };
    const mk = (name, describe) => ({ main: `${name}/main.c`, runtime: MSX_RUNTIME, crt0: MSX_CRT0, lang: "C (SDCC z80)", ext: ".rom", describe });
    return {
      default: mk("sprite_move", "Joystick-controlled sprite on a screen-2 background - the canonical MSX starter. NOTE: read joystick PORT 1 (port 0 is the keyboard). Same as 'sprite_move'."),
      sprite_move: mk("sprite_move", "Joystick-controlled sprite on a screen-2 background. d-pad moves the sprite; verified visible + responsive. The base for any action game."),
      music_sfx: mk("music_sfx", "AY-3-8910 demo with melody on A, bass on B and trigger effects on C. Two rows of beat lights stay within the sprite limit."),
      catch_game: mk("catch_game", "Catch falling coins with a two-sprite basket. Chains increase speed and score. Includes vblank sync, collision, joystick input and PSG audio."),
      shmup: {
        ...mk("shmup", "NEBULA WARDEN - complete MSX vertical shooter (screen 2): title shell with 1P/2P select and session hi-score, simultaneous 2-ship co-op (P2 = joystick port 2), shared-lives arcade scoring, PSG tune-table music + noise SFX, and the MSX signature - screen-2 per-row color (three independent color thirds: depth-banded starfield, HUD band, an 8-color gradient inside one tile). Hi-score is in-session only (the bundled bluemsx build exposes no SAVE_RAM - noted in-file)."),
        players: "1-2 (simultaneous co-op)",
        sram: "none - core exposes no SAVE_RAM region (in-session hi-score; ASCII8-SRAM mapper exists in-core but unsurfaced; future core round)",
        mechanics: ["projectile pools", "wave spawner", "AABB collision", "2P simultaneous co-op (shared lives)", "session hi-score", "title/play/game-over state machine"],
        techniques: [
          "screen-2 per-row color (3 color thirds + per-8x1-row color bytes)",
          "single-tile 8-color gradient",
          "interrupt-free vsync via VDP S#0 poll",
          "sprite Y=208 terminator + offscreen parking",
          "AY-3-8910 noise SFX + per-frame tune-table music",
          "dual joystick ports via GTSTCK/GTTRIG",
        ],
      },
      platformer: {
        ...mk("platformer", "MESA HOPPER - complete MSX side-scrolling platformer (screen 2): title shell with 1P / 2P-alternating-turns select (P2 on joystick port 2, per-player score + lives) and session hi-score, gravity + Q4.4 jump physics, one-way platforms, lethal pits, patrolling spikes, coin + traversal scoring, PSG tune-table music + SFX, and the MSX signature - screen-2 per-row color (3 color thirds: depth-banded fixed-screen level, HUD band, one-tile horizon gradient). Fixed single-screen arena because screen 2 has no hardware scroll (stated in-file). Hi-score is in-session only (bundled bluemsx build exposes no SAVE_RAM - noted in-file)."),
        players: "1-2 (alternating turns, P2 on joystick port 2)",
        sram: "none - core exposes no SAVE_RAM region (in-session hi-score)",
        mechanics: ["gravity + Q4.4 jump", "one-way platforms", "pits + patrolling spikes", "coin + traversal scoring", "2P alternating turns (per-player score/lives)", "session hi-score", "title/play/game-over state machine"],
        techniques: [
          "screen-2 per-row color (3 color thirds + per-8x1-row color bytes)",
          "single-tile 8-color horizon gradient",
          "fixed-screen level (no screen-2 hardware scroll)",
          "interrupt-free vsync via VDP S#0 poll",
          "sprite Y=208 terminator + offscreen parking",
          "dual joystick ports via GTSTCK/GTTRIG",
        ],
      },
      puzzle: {
        ...mk("puzzle", "STOKE STACK - complete MSX falling-trio match-3 (screen 2): title shell with 1P-marathon / 2P-simultaneous-versus select (P2 = joystick port 2) and session hi-score, levels that speed the fall, cascade-chain scoring, 2P garbage attacks, PSG tune-table music + SFX, and the MSX signature - screen-2 per-row color (three distinct gem patterns with stable colors across thirds and a one-tile ember gradient seam). Hi-score is in-session only (bundled bluemsx build exposes no SAVE_RAM - noted in-file)."),
        players: "1-2 (simultaneous versus, P2 on joystick port 2)",
        sram: "none - core exposes no SAVE_RAM region (in-session hi-score)",
        mechanics: ["falling-trio match-3", "4-direction runs", "cascade chains", "levels (1P speed-up)", "2P versus garbage rows", "session hi-score", "title/play/game-over state machine"],
        techniques: [
          "screen-2 per-row color (3 thirds + per-8x1-row bytes)",
          "stable gem colours across three banks and per-row ember gradient",
          "single-tile ember gradient seam",
          "interrupt-free vsync via VDP S#0 poll",
          "sprite Y=208 terminator + offscreen parking",
          "dual joystick ports via GTSTCK/GTTRIG",
        ],
      },
      sports: {
        ...mk("sports", "SPARK SWAT - complete MSX head-to-head court sports (screen 2): title shell with 1P-vs-beatable-CPU / 2P-simultaneous-versus select (P2 = joystick port 2), first-to-5 match flow into a result screen, longest-win-streak record, PSG tune-table music + SFX, and the MSX signature - screen-2 per-row color (banded court + a one-tile net 'pulse' gradient). A +/-1 PRNG deflection spin guarantees idle 1P rallies END. Record is in-session only (bundled bluemsx build exposes no SAVE_RAM - noted in-file)."),
        players: "1-2 (1P vs beatable CPU, or 2P simultaneous versus, P2 on joystick port 2)",
        sram: "none - core exposes no SAVE_RAM region (in-session win-streak record)",
        mechanics: ["paddle/ball court physics", "edge-deflection angle", "beatable chase-AI CPU", "2P simultaneous versus", "first-to-5 match + result screen", "PRNG rally spin (idle matches end)", "in-session win-streak record"],
        techniques: [
          "screen-2 per-row color (banded court + one-tile net pulse gradient)",
          "interrupt-free vsync via VDP S#0 poll",
          "sprite Y=208 terminator + offscreen parking",
          "dual joystick ports via GTSTCK/GTTRIG",
          "PSG tune-table music + SFX",
        ],
      },
      racing: {
        ...mk("racing", "TURBO TANGLE - complete MSX top-down four-lane road racer (screen 2): title shell with 1P / 2P-split-lane-versus select, 1P speed control (UP/A gas, DOWN/B brake, speed 1-4) banking DISTANCE, 3 crashes end the run; 2P versus shares one road (P1 left two lanes / P2 right two, P2 on port 2), first to wreck out loses. Per-row color signature (depth-banded thirds + a one-tile shimmer divider gradient), PSG music + SFX. NOTE: screen 2 has no scroll register, so the road motion is the marching lane-dash + roadside columns redrawn one phase-step per frame (static asphalt painted once) - taught against the NES's true BG scroll. Best distance is in-session only (bluemsx exposes no SAVE_RAM - stated in-file)."),
        players: "1-2 (2P split-lane versus, P2 on joystick port 2)",
        sram: "none - core exposes no SAVE_RAM region (in-session best distance)",
        mechanics: ["lane steering", "speed control 1-4", "best-distance persistence (in-session)", "obstacle pool + AABB crashes", "crash lives", "2P split-lane versus"],
        techniques: [
          "software road scroll (no screen-2 hw scroll - redraw dashes/tufts per phase step)",
          "screen-2 per-row color (banded thirds + one-tile shimmer divider)",
          "interrupt-free vsync via VDP S#0 poll",
          "dual joystick ports via GTSTCK/GTTRIG",
          "PSG tune-table music + SFX",
        ],
      },
    };
  })(),

  // ── PlayStation (mips-elf-gcc R3000) - 3D helper lib (psx.{h,c}) + five 3D genre examples ──
  // The helper lib is a small real PS1 renderer: 16.16 front end, GTE transform, packets
  // linked into an ordering table, DMA to the GPU, textures in VRAM, double buffering.
  ps1: (() => {
    const RUNTIME = [
      { src: "lib/c/psx.h", dst: "psx.h" },
      { src: "lib/c/psx.c", dst: "psx.c" },
    ];
    const mk = (name, describe) => ({ main: `${name}/main.c`, runtime: RUNTIME, lang: "C (mips-elf-gcc)", ext: ".exe", describe });
    return {
      sprite_move: mk("sprite_move", "Bounce a two-tone robot with a motion trail. Cross reverses its direction. Uses HUD rectangles and an SPU melody."),
      default: mk("racing", "POLE BENDER - race the clock along a neon harbour route. Hold Cross for throttle, Square to brake and Circle for boost. Pass rivals cleanly to refill the gauge. Alias of ps1/racing."),
      racing: {
        ...mk("racing", "POLE BENDER - race the clock along a neon harbour route. Hold Cross for throttle, Square to brake and Circle for boost. Pass rivals cleanly to refill the gauge."),
        players: "1",
        sram: "none (best distance is kept in-session; Memory Card (BIOS) is the real-hardware save path).",
        mechanics: ["checkpoint timer", "traffic and collision penalties", "clean passes recharge boost", "best distance"],
        techniques: ["procedural rolling road", "illuminated skyline", "jet exhaust animation", "chase camera", "GTE vertex transforms", "ordering table and GPU DMA", "SPU music and effects"],
      },
      platformer: {
        ...mk("platformer", "BLOCK HOP - cross the skyline on moving platforms, collect coins and reach the beacon. Jump with Cross, then hold Square while falling to glide. Land to recharge the jet suit."),
        players: "1",
        sram: "none (score is in-session; Memory Card (BIOS) is the real-hardware save path).",
        mechanics: ["variable jump height", "rechargeable glide", "moving platforms", "edge grace period", "coin pickups", "respawn at last landing", "progressively longer courses"],
        techniques: ["16.16 fixed-point gravity", "projected landing shadow", "animated jet suit", "follow camera", "GTE vertex transforms", "ordering table and GPU DMA", "SPU music and effects"],
      },
      shmup: {
        ...mk("shmup", "STARFALL - bank a twin-engine fighter beneath a ringed planet. Hold Cross to fire and Square to focus your movement and guide shots. Chain quick kills for up to five times the points."),
        players: "1",
        sram: "none (best score is in-session; Memory Card (BIOS) is the real-hardware save path).",
        mechanics: ["three enemy types", "tracking shots", "precision movement", "timed chain multiplier", "shield and waves"],
        techniques: ["rolling triangle mesh", "scrolling tiled surface", "translucent explosions", "pooled projectiles", "GTE vertex transforms", "ordering table and GPU DMA", "SPU music and effects"],
      },
      sports: {
        ...mk("sports", "SLAM COURT - face the CPU in rooftop air hockey. Press Cross just before contact to smash the puck, or hold Square to widen your guard at the cost of speed. First to seven wins."),
        players: "1 (vs computer; a second pad could drive the far mallet)",
        sram: "none (match score is in-session).",
        mechanics: ["timed smash", "wide guard", "swing velocity affects rebounds", "computer opponent", "first to seven"],
        techniques: ["fixed-point circle collisions", "lit arena", "puck trail", "attract mode", "GTE vertex transforms", "ordering table and GPU DMA", "SPU music and effects"],
      },
      puzzle: {
        ...mk("puzzle", "DROP GRID - match the shapes on falling gems across rows, columns or diagonals. Cross cycles the trio, Square drops it and Circle holds it for later. Set up a second match as the gems fall to score a chain."),
        players: "1",
        sram: "none (best score is in-session; Memory Card (BIOS) is the real-hardware save path).",
        mechanics: ["trio rotation", "soft and hard drops", "one reserve swap per landing", "four-direction match scan", "cascade scoring", "speed increases"],
        techniques: ["procedural symbol textures for colour-independent matching", "bevelled gems", "smooth falling and board animation", "separate grid and rendering state", "GTE vertex transforms", "ordering table and GPU DMA", "SPU music and effects"],
      },
    };
  })(),

  // ── Nintendo 64 (mips-elf-gcc R4300) - 3D helper lib (n64.{h,c}) + five 3D genre examples ──
  // The helper lib builds an F3DEX2 display list each frame (what glide64 renders):
  // hardware matrices, Z-buffer, TMEM textures, fog, textured-rectangle HUD text.
  n64: (() => {
    const RUNTIME = [
      { src: "lib/c/n64.h", dst: "n64.h" },
      { src: "lib/c/n64.c", dst: "n64.c" },
    ];
    const mk = (name, describe) => ({ main: `${name}/main.c`, runtime: RUNTIME, lang: "C (mips-elf-gcc)", ext: ".z64", describe });
    return {
      default: mk("racing", "ALPINE RUSH - steer through alpine bends, slip past traffic and beat the checkpoint clock. Hold A to accelerate, B to brake and Z while accelerating for turbo. Clean passes replenish fuel. Alias of n64/racing."),
      racing: {
        ...mk("racing", "ALPINE RUSH - steer through alpine bends, slip past traffic and beat the checkpoint clock. Hold A to accelerate, B to brake and Z while accelerating for turbo. Clean passes replenish fuel."),
        players: "1",
        sram: "none (best distance is kept in-session; Controller Pak / EEPROM is the real-hardware save path).",
        mechanics: ["throttle, brake and steering", "off-road drag", "turbo fuel from clean passes", "traffic collisions", "checkpoint time bonuses", "best distance"],
        techniques: ["procedural hills and bends", "fog and textured road strips", "chase camera", "layered vehicle models", "F3DEX2 display lists", "hardware depth buffer", "AI stereo DMA music and effects"],
      },
      platformer: {
        ...mk("platformer", "CORAL HOP - collect coins on a trail of moving islands above the sea. Hold A for a higher jump and hold B on the way down to unfold the glider. Find the beacon to advance to a longer course."),
        players: "1",
        sram: "none (score is in-session; Controller Pak / EEPROM is the real-hardware save path).",
        mechanics: ["buffered jumping", "glider descent", "moving islands", "coin pickups", "respawn at last landing", "procedural courses"],
        techniques: ["16.16 fixed-point physics", "animated glider", "textured islands", "landing shadow", "follow camera", "F3DEX2 display lists", "hardware depth buffer", "AI stereo DMA music and effects"],
      },
      shmup: {
        ...mk("shmup", "SUN RAPTOR - skim the water between sunlit mesas in a banking fighter. Hold A to shoot. Press B to clear nearby enemies with a rechargeable pulse and keep it held for precise steering."),
        players: "1",
        sram: "none (best score is in-session; Controller Pak / EEPROM is the real-hardware save path).",
        mechanics: ["rechargeable pulse", "precision steering", "three enemy types", "shield and wave progression"],
        techniques: ["banked triangle mesh", "water reflections", "layered mesa geometry", "pooled shots and explosions", "F3DEX2 display lists", "hardware depth buffer", "AI stereo DMA music and effects"],
      },
      sports: {
        ...mk("sports", "FROST CUP - play air hockey beneath the aurora. Press A to lunge at the puck, or hold B for a wider, slower guard. Beat the CPU to seven points."),
        players: "1 (vs computer; a second pad could drive the far mallet)",
        sram: "none (match score is in-session).",
        mechanics: ["lunge with cooldown", "wide guard", "rebound velocity follows the mallet", "first to seven"],
        techniques: ["mallet and puck collisions", "gradient aurora", "snow-covered scenery", "textured rink", "F3DEX2 display lists", "hardware depth buffer", "AI stereo DMA music and effects"],
      },
      puzzle: {
        ...mk("puzzle", "GEM GROVE - set up cascades in a bamboo grove at sunset. Press A to cycle the gems, B to hard drop and Z to swap a trio into reserve. Line up three matching colours horizontally, vertically or diagonally."),
        players: "1",
        sram: "none (best score is in-session; Controller Pak / EEPROM is the real-hardware save path).",
        mechanics: ["trio rotation", "hard drop", "one swap per landing", "chain scoring", "speed increases"],
        techniques: ["faceted gem models", "layered bamboo backdrop", "drifting camera", "separate board and draw logic", "F3DEX2 display lists", "hardware depth buffer", "AI stereo DMA music and effects"],
      },
    };
  })(),

  // ── Sega Dreamcast (sh-elf-gcc SH-4) - bare PowerVR2 framebuffer via the bundled
  // dc.h helper; the output ELF boots DIRECTLY on Flycast's reios HLE BIOS (no GD-ROM
  // image, no firmware) and renders on the real GPU through native-gles. dc.h is
  // auto-bundled by the toolchain, so the example is a single main.c. No KallistiOS
  // is needed. The genre games also copy arcade.h for video, input and sound. ──
  dreamcast: {
    shmup: { main: "shmup/main.c", runtime: [], extraSources: [{ src: "arcade.h", dst: "arcade.h" }],
      lang: "C (sh-elf-gcc)", ext: ".elf", players: "1",
      describe: "STAR WAKE - fly through an orbital dock. Hold A to fire and chain three kills to split the beam. Press X when the nova gauge is full to clear the screen.",
      mechanics: ["chain multiplier", "twin fire", "rechargeable nova", "brief damage immunity"],
      techniques: ["pooled shots and drones", "projected dock geometry", "glowing engine trails", "Maple DMA input", "RGB565 page flipping", "AICA PCM voices"] },
    sports: { main: "sports/main.c", runtime: [], extraSources: [{ src: "arcade.h", dst: "arcade.h" }],
      lang: "C (sh-elf-gcc)", ext: ".elf", players: "1",
      describe: "ION RALLY - guard the left side of a rooftop court against the CPU. Move up and down, hit off-centre to aim and hold A at contact for a charged return. First to seven wins.",
      mechanics: ["recharging power return", "angle from impact position", "rally acceleration", "CPU tracking", "first to seven"],
      techniques: ["perspective court projection", "court-space collisions", "city skyline", "Maple DMA input", "RGB565 page flipping", "AICA PCM voices"] },
    puzzle: { main: "puzzle/main.c", runtime: [], extraSources: [{ src: "arcade.h", dst: "arcade.h" }],
      lang: "C (sh-elf-gcc)", ext: ".elf", players: "1",
      describe: "PRISM - arrange falling jewels on a tilted board. Cycle the trio in either direction with A or B. Press Up to hard drop or hold Down to descend faster. Match three or more in any line and chain the falls.",
      mechanics: ["bidirectional rotation", "hard drop", "next trio preview", "diagonal matches", "cascade scoring"],
      techniques: ["faceted jewel models", "projected grid", "shared clear mask for intersecting matches", "Maple DMA input", "RGB565 page flipping", "AICA PCM voices"] },
    platformer: { main: "platformer/main.c", runtime: [], extraSources: [{ src: "arcade.h", dst: "arcade.h" }],
      lang: "C (sh-elf-gcc)", ext: ".elf", players: "1",
      describe: "SKYBOUND - leap across floating islands and collect every gem for a bonus. Move left and right, press A to jump and tap it again in the air for a second jump.",
      mechanics: ["double jump", "buffered jumps", "edge grace period", "respawn at last landing", "gem bonus"],
      techniques: ["world-space collisions", "side-scrolling camera", "projected platforms", "Maple DMA input", "RGB565 page flipping", "AICA PCM voices"] },
    racing: { main: "racing/main.c", runtime: [], extraSources: [{ src: "arcade.h", dst: "arcade.h" }],
      lang: "C (sh-elf-gcc)", ext: ".elf", players: "1",
      describe: "SUNSET GT - weave between rivals on a coastal causeway. Tap left or right to switch lanes and hold A to boost. Close passes refill the tank and build a score multiplier.",
      mechanics: ["lane changes", "boost management", "near misses", "streak multiplier", "three lives"],
      techniques: ["depth projection along a shared road curve", "faceted cars and trackside lamps", "layered sunset scenery", "Maple DMA input", "RGB565 page flipping", "AICA PCM voices"] },
    default: { main: "hello/main.c", runtime: [], lang: "C (sh-elf-gcc)", ext: ".elf",
      describe: "DCHELLO - the canonical Dreamcast starter: bring up the PowerVR2 640x480 RGB565 framebuffer (via the auto-bundled dc.h: FB_R_CTRL/SIZE/SOF1 + SPG) and paint a test pattern (dark-blue field, red/green/blue bars, white frame). Proves the SH-4 build → Flycast reios HLE boot → native-gles GPU render pipeline end-to-end. The base to grow your own DC graphics from. Same as 'hello'." },
    hello: { main: "hello/main.c", runtime: [], lang: "C (sh-elf-gcc)", ext: ".elf",
      describe: "DCHELLO - a minimal Dreamcast homebrew. dc_video_init() programs the PowerVR2 framebuffer registers for 640x480 RGB565 at VRAM 0xA5000000; then dc_clear/dc_rect paint a recognizable pattern. Boots directly on Flycast's reios HLE BIOS (no firmware) and presents through native-gles with flycast_emulate_framebuffer - use Left, Right and the face buttons to light up the input indicators.",
      players: "1",
      sram: "none in this starter - DC saves go to the VMU via the Maple bus; not wired in the bare path.",
      mechanics: ["direct framebuffer paint (clear + solid rects)", "recognizable test pattern"],
      techniques: ["PowerVR2 framebuffer bring-up (FB_R_CTRL/FB_R_SIZE/FB_R_SOF1 + SPG)", "640x480 RGB565 at VRAM 0xA5000000", "SH-4 bare crt0 (stack + .bss + main)", "boots on Flycast reios HLE - no firmware"] },
  },
  // PICO-8 (FAKE-08): the "source" IS a complete .p8 cart (Lua + __gfx__/__sfx__/__music__
  // sections), so there's no crt0/runtime/linker - fork copies the .p8 and
  // build({platform:'pico8', source:<the .p8 text>}) packages it. Each is a real playable
  // game: hand-authored pixel-art sprites, looping music + SFX, title/play/over states,
  // full genre mechanics. Fork one and reshape a single thing at a time.
  pico8: {
    shmup: { main: "templates/shmup.p8", runtime: [], lang: "Lua (FAKE-08)", ext: ".p8",
      describe: "STAR SWEEPER - a vertical shooter. Ship sprite w/ thruster animation + i-frame blink, two enemy sprite types, projectile pool, ramping wave spawner, AABB collision, explosion sprites, score + session record, looping score and a triple shot earned with quick kills.",
      players: "1", mechanics: ["projectile pool", "wave spawner", "AABB collision", "i-frames", "title/play/over state machine"],
      techniques: ["hand-authored __gfx__ sprites drawn with spr()", "__music__ + __sfx__ banks (three music voices plus a dedicated effects channel)", "sprite animation via frame flip", "scrolling starfield"] },
    platformer: { main: "templates/platformer.p8", runtime: [], lang: "Lua (FAKE-08)", ext: ".p8",
      describe: "HOP QUEST - a platformer. Hero sprite with idle/walk/jump frames (h-flipped by facing), one-way platforms + jump buffering, variable-height jump, animated spinning-coin sprites to collect, a goal flag, drifting clouds, best-time tracking. Fork the movement/level and go.",
      players: "1", mechanics: ["one-way platforms + jump buffering", "variable jump", "coin pickups", "goal + win state", "coyote time"],
      techniques: ["hand-authored hero + coin sprites", "spr() h-flip by facing", "walk-cycle animation", "__music__ loop + jump/coin SFX", "layered backdrop"] },
    puzzle: { main: "templates/puzzle.p8", runtime: [], lang: "Lua (FAKE-08)", ext: ".p8",
      describe: "COLOR DROP - a falling-gem match puzzle. Five faceted gem sprites, an 8×13 well, slide + soft/hard drop, landing preview and four-direction match-3 clears with a flash then gravity-settle + combo scoring, next-gem preview, game-over on stack-out. Looping music + drop/slide/match SFX.",
      players: "1", mechanics: ["grid + falling piece", "match-3 clears", "gravity settle", "combo scoring", "next preview", "stack-out game over"],
      techniques: ["procedural gem shapes", "flash-then-clear timing (state machine on a flash queue)", "column gravity compaction", "__music__ loop + SFX"] },
    sports: { main: "templates/sports.p8", runtime: [], lang: "Lua (FAKE-08)", ext: ".p8",
      describe: "RALLY VOLLEY - a 2-player paddle sports game. Neon court and ball trail, angle-off-paddle physics, ball speed-up per rally, 1P-vs-CPU (tracking AI) or 2P couch mode toggled on the title, first-to-5 scoring. Looping music + wall/paddle/point SFX. The classic 2P scaffold.",
      players: "1-2 (vs CPU or couch 2P)", mechanics: ["paddle + ball physics", "angle off paddle", "rally speed-up", "AI opponent", "first-to-5 match"],
      techniques: ["paddle and trail drawing", "mode toggle on title screen", "simple tracking AI", "__music__ loop + bounce/point SFX"] },
    racing: { main: "templates/racing.p8", runtime: [], lang: "Lua (FAKE-08)", ext: ".p8",
      describe: "LANE RUNNER - a top-down endless racer. Player + rival car sprites, 3-lane snap-steer dodging, scrolling road with animated lane dashes + shoulders, speed that ramps with distance, screen-shake on crash, distance score + best. Curves, turbo pickups, three-part music and swerve/crash effects.",
      players: "1", mechanics: ["lane-snap steering", "rival spawner", "speed ramp", "crash + game over", "distance score"],
      techniques: ["hand-authored car sprites", "scrolling-road illusion (moving dashes)", "camera() screen-shake", "__music__ loop + SFX"] },
  },
};
// GBC has its own scaffold tree at examples/gbc/templates/ +
// src/platforms/gbc/lib/c/. Same runtime files as GB (the APU + Z80 +
// most VRAM layout are identical) but the scaffolds add visible
// CGB-mode color via BCPS/BCPD palette writes. Output ext is .gbc so
// patchGbHeader flips $0143 = $80 → CGB-enhanced mode.
const GBC_RUNTIME = [
  { src: "lib/c/gb_hardware.h", dst: "gb_hardware.h" },
  { src: "lib/c/gb_runtime.h",  dst: "gb_runtime.h" },
  { src: "lib/c/gb_runtime.c",  dst: "gb_runtime.c" },
  { src: "lib/c/gb_crt0.s",     dst: "gb_crt0.s" },
  { src: "lib/c/patch-header.js", dst: "patch-header.js" },
  { src: "lib/c/font.h", dst: "font.h" },  /* digits+A-Z 2bpp glyphs; every gbc example #includes it */
];
const GBC_LANG = "C (SDCC sm83, GBC color)";
TEMPLATES.gbc = {
  default: {
    main: "templates/default.c", runtime: GBC_RUNTIME,
    lang: GBC_LANG, ext: ".gbc",
    describe: "Pulse Wall. A and B reverse the bouncing orb. Each rebound plays a note. The .gbc header patch sets $0143=$80 for CGB mode.",
  },
  hello_sprite: {
    main: "templates/hello_sprite.c", runtime: GBC_RUNTIME,
    lang: GBC_LANG, ext: ".gbc",
    describe: "Star Hopper. Fly over a night skyline with the D-pad, hold B for boost and tap A to chirp. Uses BCPS/BCPD for CGB color.",
  },
  tile_engine: {
    main: "templates/tile_engine.c", runtime: GBC_RUNTIME,
    lang: GBC_LANG, ext: ".gbc",
    describe: "Sun Vault. Collect three suns across connected 20×18 rooms on GBC. BG palette upload via BCPS/BCPD and sprite palette via OCPS/OCPD.",
  },
  shmup: {
    main: "templates/shmup.c", runtime: GBC_RUNTIME,
    lang: GBC_LANG, ext: ".gbc",
    describe: "PHOTON DRIFT - Game Boy Color vertical shooter to the full contract: press-start title shell with battery-persistent hi-score (MBC1+RAM+BATTERY crt0 header, $0A enable dance, magic+checksum, survives power cycles), object-pool ship/bullets/enemies + wave spawner + AABB collision, GB-signature window-layer fixed HUD over an SCY-scrolled starfield - and the GBC SIGNATURE on top: TRUE per-tile color, a 4-band nebula starfield (blue/teal/green/magenta) as real CGB palettes (BCPS/BCPD) assigned per BG cell through the VRAM bank-1 attribute map, plus cyan ship / gold bullet / red enemy OBJ palettes (OCPS) - not colorized mono. GB APU music + SFX. KEY GOTCHA: HUD/text commits write bank-0 tiles only and stage text out of the vblank slice. Statics need dataLoc 0xC200. 1P by design (link-cable 2P not emulatable single-instance).",
    players: "1 (handheld - link-cable 2P not emulatable single-instance)",
    sram: "MBC1+RAM+BATTERY, 8KB at $A000 ($0A-gated, magic+checksum), verified across hardReset",
    mechanics: ["projectile pools", "wave spawner", "AABB collision", "title/play/game-over state machine", "battery hi-score"],
    techniques: [
      "CGB per-tile color (4-band nebula starfield via bank-1 attribute map)",
      "OBJ palettes (OCPS) for ship/bullet/enemy",
      "window-layer fixed HUD over SCY starfield",
      "two-phase vblank commit (bank-0-only HUD + pre-staged text)",
      "battery SRAM save ($0A enable dance)",
    ],
  },
  platformer: {
    main: "templates/platformer.c", runtime: GBC_RUNTIME,
    extraSources: [
      { src: "templates/platformer-game.h", dst: "game.h" },
      { src: "templates/platformer-art.h", dst: "art.h" },
      { src: "templates/platformer-audio.h", dst: "audio.h" },
    ],
    lang: GBC_LANG, ext: ".gbc",
    describe: "SPECTRA BOUND - jump, collect and return home. Edit game.h for PICKUP_NAME and PICKUP_GOAL (1-5). Set 0 for the Game Boy Color side-scrolling platformer to the full contract: the GB runner core (Q4.4 sub-pixel gravity/jump, one-way platforms, lethal pits, drifting spikes, coins + distance scoring, one-way scroll-wall camera, seamlessly looping SCX 256-px column-map level, window-layer fixed HUD, divide-free math) with the GBC SIGNATURE on top - TRUE per-tile color: sky/grass/dirt/platform/HUD are 5 real CGB palettes (BCPS/BCPD) assigned per BG cell through the VRAM bank-1 attribute map, plus colorful player/coin/spike OBJ palettes (OCPS) - not colorized mono. Press-start title, persistent battery hi-score (MBC1+RAM+BATTERY SRAM, magic+checksum, verified across power cycles), GB APU music + SFX. KEY GOTCHA: HUD/text commits write bank-0 tiles only and stage text out of the vblank slice - per-cell VBK toggles or in-vblank char_tile overrun mode 3 and drop writes. Statics need dataLoc 0xC200. 1P by design (link-cable 2P not emulatable single-instance).",
    players: "1 (handheld - link-cable 2P not emulatable single-instance)",
    sram: "MBC1+RAM+BATTERY, 8KB at $A000 ($0A-gated, magic+checksum), verified across hardReset",
    mechanics: ["gravity + Q4.4 jump physics", "one-way platforms (6-px landing window)", "pits + spikes + coins", "distance + coin scoring", "one-way scroll-wall camera", "lives + respawn breather", "battery-persistent hi-score"],
    techniques: [
      "CGB palette RAM (BCPS/BCPD + OCPS/OCPD, mode-3 write constraint)",
      "VRAM bank-1 attribute map (VBK per-tile palettes)",
      "window-layer HUD",
      "SCX seamless looping scroll (uint8 wrap)",
      "two-phase vblank commit (bank-0-only HUD + pre-staged text)",
      "battery SRAM save ($0A enable dance)",
    ],
  },
  puzzle: {
    main: "templates/puzzle.c",
    runtime: GBC_RUNTIME,
    lang: GBC_LANG, ext: ".gbc",
    describe: "CHROMA WELL - falling-jewel matcher, to the full contract: 8x15 well, 6 jewel colors as 6 REAL CGB palettes (BCPS/BCPD + the VRAM bank-1 attribute map - true per-tile color, not colorized mono), 4-direction matches with gravity cascades + chain scoring, magic jewel every 18th piece, window-layer HUD strip, persistent battery hi-score (MBC1+RAM+BATTERY SRAM, magic+checksum, verified across power cycles), title/play/game-over shell, ch1 music + ch2 SFX. The locked well paints via the COLLECT/FLUSH vblank queue (writes outside vblank silently drop - never bypass it). Statics need dataLoc 0xC200 (the project recipe sets it).",
    players: "1 (handheld - link-cable 2P not emulatable single-instance)",
    sram: "MBC1+RAM+BATTERY, 8KB at $A000 ($0A-gated), verified across hardReset",
    mechanics: ["grid logic", "falling-piece matching", "gravity + cascade chains", "scoring/levels", "battery hi-score", "title/play/game-over state machine"],
    techniques: [
      "CGB palette RAM (BCPS/BCPD + OCPS/OCPD, mode-3 write constraint)",
      "VRAM bank-1 attribute map (VBK per-tile palettes)",
      "window-layer HUD",
      "vblank COLLECT/FLUSH queue + idle scrub",
      "OAM DMA HRAM stub",
      "battery SRAM save ($0A enable dance)",
    ],
  },
  sports: {
    main: "templates/sports.c", runtime: GBC_RUNTIME,
    lang: GBC_LANG, ext: ".gbc",
    describe: "HUE HUSTLE - Game Boy Color versus court game (paddle-and-ball lineage) to the full contract: press-start title, 1P vs a beatable chase-AI CPU, first-to-5 match flow into a result screen, a PRNG +/-1 rally spin so an idle match provably ENDS, GB APU ch1 music + ch2 SFX, window-layer fixed HUD - and the GBC SIGNATURE: TRUE per-tile color. The two paddles are told apart by distinct CGB OBJ PALETTE (azure you / red CPU via OCPS), not DMG shade; the court is a real color scene (teal floor / gold rails / violet net) as CGB palettes assigned per BG cell through the VRAM bank-1 attribute map. Longest 1P win streak persists to battery SRAM (MBC1+RAM+BATTERY, magic+checksum, verified across power cycles). HUD/result commits write bank-0 tiles only and stage text out of the vblank slice. dataLoc 0xC200. 1P by design (link-cable 2P not emulatable single-instance).",
    players: "1 (handheld - link-cable 2P not emulatable single-instance)",
    sram: "MBC1+RAM+BATTERY, 8KB at $A000 ($0A-gated, magic+checksum), verified across hardReset",
    mechanics: ["paddle/ball physics with edge-deflection", "beatable chase-AI CPU", "first-to-5 match flow", "PRNG rally spin (idle match ends)", "battery win-streak record", "title/play/result state machine"],
    techniques: [
      "CGB OBJ palettes (OCPS) for distinct team paddles",
      "CGB per-tile color court (bank-1 attribute map)",
      "window-layer fixed HUD",
      "two-phase vblank commit (bank-0-only HUD + pre-staged result text)",
      "battery SRAM save ($0A enable dance)",
      "xorshift16 PRNG for deterministic-versus rally break",
    ],
  },
  racing: {
    main: "templates/racing.c", runtime: GBC_RUNTIME,
    lang: GBC_LANG, ext: ".gbc",
    describe: "TWILIGHT LANE - Game Boy Color top-down road racer to the full contract: press-start title (no 2P), the road scrolls via SCY into a 256-px map (seamless uint8 wrap - contrast vs NES 240 / SMS 224 garbage-row / Genesis hardware-masked plane), four lanes, A/UP accelerate + B/DOWN brake (speed 1-4), LEFT/RIGHT lane tilt, 6-slot traffic pool, crash + 3 lives with invuln blink, window-layer HUD, best distance to battery SRAM (verified across power cycles). The GBC SIGNATURE: 5 real CGB BG palettes (violet dusk asphalt / evening grass / pine trees / cyan-glow dividers / HUD) assigned per cell via the bank-1 attribute map, plus cyan-car / red-traffic OBJ palettes (OCPS) - not colorized mono. GB APU music + SFX, two-phase vblank commit, dataLoc 0xC200.",
    players: "1 (handheld - link-cable 2P not emulatable single-instance)",
    sram: "MBC1+RAM+BATTERY, 8KB at $A000 ($0A-gated, best-distance magic+checksum), verified across hardReset",
    mechanics: ["lane steering", "speed control 1-4", "best-distance persistence", "traffic pool + AABB crashes", "crash lives + invuln blink"],
    techniques: [
      "CGB per-tile color road (5 palettes via bank-1 attribute map)",
      "OBJ palettes (OCPS) for car + traffic",
      "SCY vertical road scroll (256-px seamless uint8 wrap)",
      "window-layer fixed HUD",
      "two-phase vblank commit (bank-0-only HUD + streamed roadside restamp)",
      "battery SRAM best-distance ($0A enable dance)",
    ],
  },
  /* same hUGEDriver music_demo as GB, with BCPS/BCPD palette
   * writes so it boots in CGB mode (gambatte flips on .gbc + $0143=$80).
   * The APU is identical between DMG and CGB so the driver code is
   * unchanged - only the visual palette path differs. */
  music_demo: {
    main: "templates/music_demo.c",
    runtime: [
      { src: "lib/c/gb_hardware.h",          dst: "gb_hardware.h" },
      { src: "lib/c/gb_runtime.h",           dst: "gb_runtime.h" },
      { src: "lib/c/gb_runtime.c",           dst: "gb_runtime.c" },
      { src: "lib/c/gb_crt0.s",              dst: "gb_crt0.s" },
      { src: "lib/c/patch-header.js",        dst: "patch-header.js" },
      { src: "lib/c/hUGEDriver.h",           dst: "hUGEDriver.h" },
      { src: "lib/c/hUGEDriver.c",           dst: "hUGEDriver.c" },
      { src: "lib/c/song_data.c",            dst: "song_data.c" },
      { src: "lib/c/hUGEDriver.upstream.asm",dst: "hUGEDriver.upstream.asm" },
      { src: "lib/c/LICENSE-HUGEDRIVER",     dst: "LICENSE-HUGEDRIVER" },
    ],
    lang: GBC_LANG, ext: ".gbc",
    describe: "Step Lights on GBC. A and B mute melody and bass. Left/right cue patterns. Bundled hUGEDriver sample song with a sixteen-step display and noise percussion.",
  },
};

// ── SDCC z80 platforms (SMS / GG / MSX / Coleco) ─────────────────────
// They share the same hardware-port idiom (__sfr __at) but differ in
// register addresses / cart layout. SMS has a fleshed-out lib/c/sms_hw.h
// + working main.c we use directly; the other three reuse the same
// example main.c shape and get a minimal __sfr declaration sketch.
// the modular SMS runtime under src/platforms/sms/lib/c/ is what
// hello_sprite + tile_engine + shmup + platformer + puzzle templates link
// against. Factored to a constant so adding a new template is a one-line
// change at the bottom.
const SMS_RUNTIME = [
  // The crt0 ships IN the project (like GG/MSX) so the dir is genuinely
  // self-contained: build({output:'project'}) routes it via the crt0 channel
  // (projectBuildRecipe), and an external stock-SDCC rebuild has the real
  // boot stub on disk instead of silently linking SDCC's non-booting one.
  { src: "lib/c/sms_crt0.s",      dst: "sms_crt0.s" },
  { src: "lib/c/sms_hw.h",        dst: "sms_hw.h" },
  { src: "lib/c/vdp_init.c",      dst: "vdp_init.c" },
  { src: "lib/c/load_palette.c",  dst: "load_palette.c" },
  { src: "lib/c/load_tiles.c",    dst: "load_tiles.c" },
  { src: "lib/c/vblank_wait.c",   dst: "vblank_wait.c" },
  { src: "lib/c/joypad_read.c",   dst: "joypad_read.c" },
  { src: "lib/c/sprite_table.c",  dst: "sprite_table.c" },
  // PSG sound wrapper (SN76489 - same chip as Genesis PSG).
  { src: "lib/c/sms_sfx.h",       dst: "sms_sfx.h" },
  { src: "lib/c/sms_sfx.c",       dst: "sms_sfx.c" },
  // 3-voice tracker on top of the PSG (continuous music).
  { src: "lib/c/sms_music.h",     dst: "sms_music.h" },
  { src: "lib/c/sms_music.c",     dst: "sms_music.c" },
];
const SMS_LANG = "C (SDCC z80)";

TEMPLATES.sms = {
  default: {
    // Backward-compat: old `main.c` lives at the top of examples/sms/.
    // New templates use the examples/sms/templates/ tree.
    main: "main.c",
    runtime: [
      { src: "lib/c/sms_hw.h", dst: "sms_hw.h" },
    ],
    lang: SMS_LANG,
    ext: ".sms",
    describe: "Sunset Express. Hold B1 or B2 to scroll the sunset skyline in either direction. Every column plays a note. Self-contained VDP and PSG helpers.",
  },
  hello_sprite: {
    main: "templates/hello_sprite.c",
    runtime: SMS_RUNTIME,
    lang: SMS_LANG,
    ext: ".sms",
    describe: "Fly with the D-pad and play notes with buttons 1 and 2. Uses bundled SMS runtime helpers (sms_vdp_init, sms_load_tiles, sms_sprite_*, sms_vblank_wait, sms_joypad_read). Multi-file project.",
  },
  tile_engine: {
    main: "templates/tile_engine.c",
    runtime: SMS_RUNTIME,
    lang: SMS_LANG,
    ext: ".sms",
    describe: "Find the beacons in a 32×24 tile world with AABB collision against solid tiles. Demonstrates sms_set_tilemap_cell + the BG-plane name-table at $3800.",
  },
  shmup: {
    main: "templates/shmup.c",
    runtime: SMS_RUNTIME,
    lang: SMS_LANG,
    ext: ".sms",
    describe: "ASTRO PICKET - complete SMS vertical shooter: title shell with 1P/2P select and hi-score, simultaneous 2-ship co-op (P2 on port 1), PSG music + SFX, and the SMS signature LINE-INTERRUPT split (VDP register-10 line counter: fixed HUD strip over a scrolling starfield - the programmable cousin of the NES sprite-0 trick). Hi-score persists to Sega-mapper cart RAM on 64KB+ builds (verified); 32KB builds are in-session only.",
    players: "1-2 (simultaneous co-op)",
    sram: "Sega-mapper cart RAM at $8000 ($FFFC bit 3) on 64KB+ builds; in-session at 32KB (gpgx maps mapper RAM only above 48KB - documented in-file)",
    mechanics: ["projectile pools", "wave spawner", "AABB collision", "2P simultaneous co-op", "title/play/game-over state machine"],
    techniques: [
      "VDP line-interrupt split (fixed HUD over scrolling field)",
      "Sega-mapper cart RAM persistence ($FFFC control)",
      "PSG tune-table music + noise SFX",
      "SAT slot pre-allocation (no flicker)",
      "IM1 interrupt handshake (VDP status ack discipline)",
    ],
  },
  platformer: {
    main: "templates/platformer.c",
    runtime: SMS_RUNTIME,
    lang: SMS_LANG,
    ext: ".sms",
    describe: "GULLY VAULT - side-scrolling platformer: gravity + Q4.4 sub-pixel jump physics, one-way platforms, pits and spikes, coins + distance scoring, PSG music + SFX. 2P is classic alternating turns (P2 on port B) with per-player score and lives. The SMS signature LINE-INTERRUPT split holds a fixed HUD over the scrolling level, and the 32-cell name table wraps at exactly 256 px - the level loops seamlessly with no second nametable or column streaming. Hi-score persists to Sega-mapper cart RAM on 64KB+ builds (verified incl. power-cycle); 32KB builds are in-session only.",
    players: "1-2 (alternating turns, P2 on port B)",
    sram: "Sega-mapper cart RAM at $8000 ($FFFC bit 3) on 64KB+ builds (verified across soft reset AND power-cycle); in-session at 32KB",
    mechanics: ["gravity-jump physics (Q4.4 fixed point)", "one-way platform collision", "one-way camera with scroll wall", "pits + spike hazards", "coin + distance scoring", "alternating 2P turns with per-player lives"],
    techniques: [
      "VDP line-interrupt split (fixed HUD over scrolling level)",
      "hardware-wrapping 256-px name table as a seamless looping world (R8 = -scroll_x)",
      "Sega-mapper cart RAM persistence ($FFFC control)",
      "PSG tune-table music + voice-2 SFX arbitration",
      "IM1 interrupt handshake (VDP status ack discipline)",
    ],
  },
  puzzle: {
    main: "templates/puzzle.c",
    runtime: SMS_RUNTIME,
    lang: SMS_LANG,
    ext: ".sms",
    describe: "GEODE GAMBIT - falling-trio match-3 to the full contract: 1P marathon with levels and cascade chains; 2P simultaneous split-board versus where chains send garbage rows (both wells update every frame). The board is BG tiles via sms_set_tilemap_cell - a whole well repaints in one vblank (Mode-4 has the VDP bandwidth; taught against the NES's 16-entry vblank budget). Fixed HUD under the line-IRQ split, Sega-mapper cart-RAM hi-score (verified across power-cycle on 64KB), PSG music + SFX.",
    players: "1-2 (2P = simultaneous versus, split boards with garbage attacks)",
    sram: "Sega-mapper cart RAM at $8000 ($FFFC bit 3) on 64KB+ builds (verified across hardReset); in-session at 32KB (gpgx maps mapper RAM only above 48KB - documented in-file)",
    mechanics: ["falling-trio control", "match-3 in 4 directions", "cascade chains with multipliers", "garbage attack rows", "levels", "split-board simultaneous versus"],
    techniques: [
      "whole-well repaint via sms_set_tilemap_cell (one vblank)",
      "VDP line-interrupt split (fixed HUD strip)",
      "Sega-mapper cart RAM persistence ($FFFC control)",
      "PSG music + voice-0 SFX arbitration",
      "IM1 interrupt handshake (VDP status ack discipline)",
    ],
  },
  sports: {
    main: "templates/sports.c",
    runtime: SMS_RUNTIME,
    lang: SMS_LANG,
    ext: ".sms",
    describe: "DEUCE DASH - head-to-head court sports to the full contract: title shell with 1P-vs-CPU / 2P-versus select, a beatable chase-AI CPU, 2P simultaneous versus (P2 on PORT B via sms_joypad_read_p2), first-to-5 match flow into a result screen, PSG music + SFX. A +/-1 PRNG deflection spin guarantees idle rallies END (no infinite limit cycle). Longest 1P win streak persists to Sega-mapper cart RAM (verified across power-cycle on 64KB; in-session only at 32KB). Fixed HUD under the SMS line-IRQ split.",
    players: "1-2 (1P = vs beatable CPU; 2P = simultaneous versus, P2 on port B)",
    sram: "Sega-mapper cart RAM at $8000 ($FFFC bit 3) on 64KB+ builds (verified across soft reset AND power-cycle); in-session at 32KB",
    mechanics: ["paddle vs ball court play", "position-based deflection angle", "beatable chase-AI CPU", "simultaneous 2P versus", "first-to-5 match flow + result screen", "PRNG rally spin (no limit cycle)", "longest-win-streak record"],
    techniques: [
      "VDP line-interrupt split (fixed HUD over the court)",
      "split static/dynamic HUD to fit the vblank VRAM budget",
      "Sega-mapper cart RAM persistence ($FFFC control)",
      "PSG tune-table music + voice-0/1 SFX arbitration",
      "PORT B P2 reassembly (sms_joypad_read_p2)",
      "IM1 interrupt handshake (VDP status ack discipline)",
    ],
  },
  racing: {
    main: "templates/racing.c",
    runtime: SMS_RUNTIME,
    lang: SMS_LANG,
    ext: ".sms",
    describe: "FENDER FURY - top-down vertical road racer to the full contract: 1P endless race with speed control (button1/UP gas, button2/DOWN brake, speed 1-4) and persistent best DISTANCE; 2P simultaneous split-lane VERSUS (both cars on screen, P2 on port B), solid center divider splitting territories, first to wreck out loses. The road is the BG scrolled vertically by R9 (whole-plane, latched once per frame) - the SMS twist on the Genesis full-plane VSCROLL, with the 224-px name-table Y-wrap footgun handled (vs NES 240 / Genesis 256). Streamed roadside rows, line-IRQ-split fixed HUD (sprite-digit HUD on the fixed top line + per-strip R8 road sway below), Sega-mapper cart-RAM best (verified across power-cycle on 64KB; in-session at 32KB), PSG music + SFX.",
    players: "1-2 (2P = simultaneous split-lane versus, P2 on port B)",
    sram: "Sega-mapper cart RAM at $8000 ($FFFC bit 3) on 64KB+ builds (verified across soft reset AND power-cycle); in-session at 32KB",
    mechanics: ["lane steering (edge-detected)", "1P speed control 1-4", "best-distance persistence", "traffic object pool + AABB crashes", "crash lives + invuln grace", "2P split-lane versus with shared road"],
    techniques: [
      "whole-plane R9 vertical road scroll (224-px Y-wrap)",
      "streamed roadside rows",
      "line-IRQ split: fixed sprite HUD + per-strip R8 road sway",
      "Sega-mapper cart RAM persistence ($FFFC)",
      "PSG music + multi-channel SFX",
      "IM1 interrupt handshake (VDP status ack discipline)",
    ],
  },
  shmup_2p: {
    main: "templates/shmup_2p.c",
    runtime: SMS_RUNTIME,
    lang: SMS_LANG,
    ext: ".sms",
    describe: "Two-player competitive shmup on SMS via PORT_JOY_A + PORT_JOY_B (the new sms_joypad_read_p2 helper reassembles P2's split-port bits). Each player owns a 4-bullet pool + score; enemies are shared, first to hit scores.",
  },
  music_demo: {
    main: "templates/music_demo.c",
    runtime: SMS_RUNTIME,
    lang: SMS_LANG,
    ext: ".sms",
    describe: "Choose among six SN76489 loops with left/right. The first uses melody, harmony and bass. The game tracks leave channel 0 free for effects.",
  },
};
// GG is tier-1 - full runtime + scaffolds + PSG sound, mirrors SMS.
// The genesis_plus_gx core handles GG natively. GG's visible viewport
// is 160×144 (centered in a 256×192 framebuffer); scaffolds render to
// the whole framebuffer but content positioning targets the center.
const GG_RUNTIME = [
  { src: "lib/c/gg_crt0.s",       dst: "gg_crt0.s" },
  { src: "lib/c/gg_hw.h",         dst: "gg_hw.h" },
  { src: "lib/c/vdp_init.c",      dst: "vdp_init.c" },
  { src: "lib/c/load_palette.c",  dst: "load_palette.c" },
  { src: "lib/c/load_tiles.c",    dst: "load_tiles.c" },
  { src: "lib/c/vblank_wait.c",   dst: "vblank_wait.c" },
  { src: "lib/c/joypad_read.c",   dst: "joypad_read.c" },
  { src: "lib/c/sprite_table.c",  dst: "sprite_table.c" },
  { src: "lib/c/gg_sfx.h",        dst: "gg_sfx.h" },
  { src: "lib/c/gg_sfx.c",        dst: "gg_sfx.c" },
  { src: "lib/c/gg_music.h",      dst: "gg_music.h" },
  { src: "lib/c/gg_music.c",      dst: "gg_music.c" },
];
/* For the single-file `default` template - it inlines its own VDP
 * helpers, but it still needs gg_crt0.s for the boot vectors. SDCC's
 * stock z80 crt0 traps rst $08 (used by its host runtime) which would
 * halt any GG cartridge as soon as the VDP fires its first IRQ. */
const GG_DEFAULT_RUNTIME = [
  { src: "lib/c/gg_crt0.s",       dst: "gg_crt0.s" },
];
const GG_LANG = "C (SDCC z80)";

TEMPLATES.gg = {
  default: {
    main: "templates/default.c",
    runtime: GG_DEFAULT_RUNTIME,
    lang: GG_LANG,
    ext: ".gg",
    describe: "Sunset Express. Hold B1 or B2 to scroll the sunset skyline in either direction. Every column plays a note. Self-contained VDP and PSG helpers with bundled gg_crt0.s.",
  },
  hello_sprite: {
    main: "templates/hello_sprite.c",
    runtime: GG_RUNTIME,
    lang: GG_LANG,
    ext: ".gg",
    describe: "Fly with the D-pad and play notes with buttons 1 and 2. Uses bundled GG runtime helpers (gg_vdp_init, gg_load_tiles, gg_sprite_*, gg_vblank_wait, gg_joypad_read). Multi-file project. Boot chime via the bundled gg_sfx PSG wrapper.",
  },
  tile_engine: {
    main: "templates/tile_engine.c",
    runtime: GG_RUNTIME,
    lang: GG_LANG,
    ext: ".gg",
    describe: "Find the beacons in a 32×24 tile world with AABB collision against solid tiles. BG name-table at $3800.",
  },
  shmup: {
    main: "templates/shmup.c",
    runtime: GG_RUNTIME,
    lang: GG_LANG,
    ext: ".gg",
    describe: "PRISM PATROL - complete GG vertical shooter: press-START title shell with hi-score, PSG music + SFX, and the GG/SMS signature LINE-INTERRUPT split (fixed HUD over a scrolling starfield) taught against the GG's #1 footgun - the 160x144 window centered in the 256x192 frame (VIS_* offsets; line-counter values are FULL-frame scanlines, so the split lands at 47, not the SMS's 23). 12-bit CRAM palette shows the 4096 colors. Hi-score persists to Sega-mapper cart RAM on 64KB+ builds (verified incl. power-cycle); 32KB builds are in-session only.",
    players: "1 (one controller; Gear-to-Gear link 2P can't be emulated single-instance - noted in-file)",
    sram: "Sega-mapper cart RAM at $8000 ($FFFC bit 3) on 64KB+ builds (verified across soft reset AND power-cycle); in-session at 32KB",
    mechanics: ["projectile pools", "wave spawner", "AABB collision", "title/play/game-over state machine", "persistent hi-score"],
    techniques: [
      "VDP line-interrupt split with GG-window scanline math",
      "GG 160x144 visible-window placement (VIS_* offset idiom)",
      "GG 12-bit CRAM palette (2-byte entries vs SMS 1-byte)",
      "Sega-mapper cart RAM persistence ($FFFC control)",
      "PSG note-table music + noise SFX",
      "IM1 handshake + DI/EI repaint bracket (line-IRQ ack races the VDP address latch)",
    ],
  },
  platformer: {
    main: "templates/platformer.c",
    runtime: GG_RUNTIME,
    lang: GG_LANG,
    ext: ".gg",
    describe: "SCARP SPRINT - side-scrolling platformer for the Game Gear: gravity + Q4.4 sub-pixel jump physics, one-way platforms, pits and spikes, coins + distance scoring, PSG music + SFX. The GG twin of the SMS platformer, fitted to the 160x144 visible window (VIS_* offsets; the line-IRQ split lands at full-frame scanline 47, not the SMS's 23). 2P is classic alternating turns (P2 on port B) with per-player score and lives. The GG/SMS signature LINE-INTERRUPT split holds a fixed HUD over the scrolling level, and the 32-cell name table wraps at exactly 256 px - the level loops seamlessly with no second nametable or column streaming. GG 12-bit CRAM palette. Hi-score persists to Sega-mapper cart RAM on 64KB+ builds (verified incl. power-cycle); 32KB builds are in-session only.",
    players: "1-2 (alternating turns, P2 on port B; GG has 2 controller ports - not the link cable)",
    sram: "Sega-mapper cart RAM at $8000 ($FFFC bit 3) on 64KB+ builds (verified across soft reset AND power-cycle); in-session at 32KB",
    mechanics: ["gravity-jump physics (Q4.4 fixed point)", "one-way platform collision", "one-way camera with scroll wall", "pits + spike hazards", "coin + distance scoring", "alternating 2P turns with per-player lives"],
    techniques: [
      "VDP line-interrupt split with GG-window scanline math (split at 47)",
      "GG 160x144 visible-window placement (VIS_* offset idiom)",
      "GG 12-bit CRAM palette (2-byte entries vs SMS 1-byte)",
      "hardware-wrapping 256-px name table as a seamless looping world (R8 = -scroll_x)",
      "Sega-mapper cart RAM persistence ($FFFC control)",
      "IM1 handshake + DI/EI repaint bracket (line-IRQ ack races the VDP address latch)",
    ],
  },
  puzzle: {
    main: "templates/puzzle.c",
    runtime: GG_RUNTIME,
    lang: GG_LANG,
    ext: ".gg",
    describe: "SLUICE STACK - falling-gem versus match-3 to the full contract, fit to the GG's 160x144 visible window (VIS_* offset idiom): title shell, 1P MARATHON (levels speed the fall as you clear) and 2P SIMULTANEOUS versus (P2 on PORT B via gg_joypad_read_p2 - gpgx wires the SMS second pad for GG) on two narrow side-by-side wells where cascade chains lay garbage rows on your rival. The GG-window adaptation: wells are 5 cells wide (vs the SMS's 6) so two + a centre gutter fit the 20-col window - documented in-file. Move/cycle-colour/soft-drop/hard-drop, 3+ clears in all 4 directions, gravity cascades chain for multiplied score. Fixed HUD under the GG line-IRQ split (split at full-frame scanline 47, not the SMS's 23). 12-bit CRAM palette. Hi-score persists to Sega-mapper cart RAM (verified across power-cycle on 64KB; in-session only at 32KB).",
    players: "1-2 (1P marathon; 2P = simultaneous split-board versus, P2 on port B)",
    sram: "Sega-mapper cart RAM at $8000 ($FFFC bit 3) on 64KB+ builds (verified across soft reset AND power-cycle); in-session at 32KB",
    mechanics: ["falling-trio match-3", "3+ clears in 4 directions", "gravity cascade chains (multiplied score)", "1P marathon with levels", "simultaneous 2P versus with garbage-row attacks", "persistent hi-score"],
    techniques: [
      "GG 160x144 visible-window placement (VIS_* offset idiom)",
      "narrow-well geometry to fit two boards in 20 cols",
      "VDP line-interrupt split with GG-window scanline math (split at 47)",
      "whole-well repaint in one vblank (vs NES per-row queue)",
      "GG 12-bit CRAM palette (2-byte entries vs SMS 1-byte)",
      "PORT B P2 reassembly (gg_joypad_read_p2)",
    ],
  },
  sports: {
    main: "templates/sports.c",
    runtime: GG_RUNTIME,
    lang: GG_LANG,
    ext: ".gg",
    describe: "BAFFLE BOUNCE - head-to-head court sports to the full contract, fit to the GG's 160x144 visible window (VIS_* offset idiom): title shell with 1P-vs-CPU / 2P-versus select, a beatable chase-AI CPU, 2P SIMULTANEOUS versus (P2 on PORT B via gg_joypad_read_p2 - gpgx wires the SMS second pad for GG), first-to-5 match flow into a result screen, PSG music + SFX. A +/-1 PRNG deflection spin guarantees idle rallies END. Longest 1P win streak persists to Sega-mapper cart RAM (verified across power-cycle on 64KB; in-session only at 32KB). Fixed HUD under the GG line-IRQ split (split at full-frame scanline 47, not the SMS's 23). 12-bit CRAM palette.",
    players: "1-2 (1P = vs beatable CPU; 2P = simultaneous versus, P2 on port B)",
    sram: "Sega-mapper cart RAM at $8000 ($FFFC bit 3) on 64KB+ builds (verified across soft reset AND power-cycle); in-session at 32KB",
    mechanics: ["paddle vs ball court play", "position-based deflection angle", "beatable chase-AI CPU", "simultaneous 2P versus", "first-to-5 match flow + result screen", "PRNG rally spin (no limit cycle)", "longest-win-streak record"],
    techniques: [
      "GG 160x144 visible-window placement (VIS_* offset idiom)",
      "VDP line-interrupt split with GG-window scanline math (split at 47)",
      "split static/dynamic HUD to fit the vblank VRAM budget",
      "GG 12-bit CRAM palette (2-byte entries vs SMS 1-byte)",
      "di/ei repaint bracket (IRQ address-latch race)",
      "Sega-mapper cart RAM persistence ($FFFC control)",
      "PORT B P2 reassembly (gg_joypad_read_p2)",
    ],
  },
  racing: {
    main: "templates/racing.c",
    runtime: GG_RUNTIME,
    lang: GG_LANG,
    ext: ".gg",
    describe: "CHICANE DASH - top-down vertical road racer to the full contract, the GG twin of the SMS FENDER FURY fitted to the 160x144 visible window (VIS_* offsets; line-IRQ split at full-frame scanline 47). 1P endless race with speed control (button1/UP gas, button2/DOWN brake, speed 1-4) + persistent best DISTANCE; 2P simultaneous split-lane VERSUS (both cars on screen, P2 on port B), center divider, first to wreck out loses. R9 whole-plane vertical road (224-px Y-wrap), streamed roadside rows, fixed sprite-digit HUD + per-strip R8 road sway (the chicane curve), GG 12-bit CRAM palette, Sega-mapper cart-RAM best (verified across power-cycle on 64KB; in-session at 32KB), PSG music + SFX.",
    players: "1-2 (2P = simultaneous split-lane versus, P2 on port B)",
    sram: "Sega-mapper cart RAM at $8000 ($FFFC bit 3) on 64KB+ builds (verified across soft reset AND power-cycle); in-session at 32KB",
    mechanics: ["lane steering", "speed control 1-4", "best-distance persistence", "traffic + AABB crashes", "crash lives", "2P split-lane versus"],
    techniques: [
      "GG 160x144 visible-window placement (VIS_* offset idiom)",
      "whole-plane R9 vertical road scroll (224-px Y-wrap)",
      "line-IRQ split at GG scanline 47: fixed sprite HUD + per-strip R8 road sway",
      "GG 12-bit CRAM palette",
      "Sega-mapper cart RAM persistence ($FFFC control)",
      "streamed roadside rows (verge cols only, off the centered title)",
    ],
  },
  music_demo: {
    main: "templates/music_demo.c",
    runtime: GG_RUNTIME,
    lang: GG_LANG,
    ext: ".gg",
    describe: "Per-frame PSG music driver (gg_music) with lead on channel 2, bass on 1 and gg_sfx effects on 0. LEFT/RIGHT switches between three bundled songs, UP stops, DOWN restarts, B1 fires sfx. UI centered in the 160×144 visible viewport.",
  },
};

// ── C64: cc65 + SID sound (tier-1 parity) ────────────────────────
const C64_RUNTIME = [
  { src: "lib/c64_registers.h", dst: "c64_registers.h" },
  { src: "lib/c/c64_sfx.h",     dst: "c64_sfx.h" },
  { src: "lib/c/c64_sfx.c",     dst: "c64_sfx.c" },
];
// ship cc65 C64 libsrc into project. Joystick driver,
// VIC-II / SID / CIA helpers, conio, header builder - all readable.
const C64_VENDOR_DIRS = [
  { src: "lib/cc65-src", dst: "vendor/cc65/libsrc/c64" },
];
// music_demo gets its own 3-voice SID music driver instead of the
// one-shot sfx wrapper. Note table IS the song - open c64_music.c.
const C64_MUSIC_RUNTIME = [
  { src: "lib/c64_registers.h", dst: "c64_registers.h" },
  { src: "lib/c/c64_music.h",   dst: "c64_music.h" },
  { src: "lib/c/c64_music.c",   dst: "c64_music.c" },
];
const C64_LANG = "C (cc65)";
TEMPLATES.c64 = {
  default: {
    main: "main.c", runtime: [{ src: "lib/c64_registers.h", dst: "c64_registers.h" }], runtimeDirs: C64_VENDOR_DIRS,
    lang: C64_LANG, ext: ".prg",
    describe: "Animated PETSCII color waves synced to a SID triangle melody. Shows screen RAM, color RAM and raster polling.",
  },
  hello_sprite: {
    main: "templates/hello_sprite.c", runtime: [{ src: "lib/c64_registers.h", dst: "c64_registers.h" }], runtimeDirs: C64_VENDOR_DIRS,
    lang: C64_LANG, ext: ".prg",
    describe: "Move the multicolor VIC-II sprite with joystick port 2. Fire changes its color and plays a SID note.",
  },
  tile_engine: {
    main: "templates/tile_engine.c", runtime: [{ src: "lib/c64_registers.h", dst: "c64_registers.h" }], runtimeDirs: C64_VENDOR_DIRS,
    lang: C64_LANG, ext: ".prg",
    describe: "Navigate a 40×25 character map with joystick port 2. Collect stars using a multicolor sprite, per-axis wall collision and SID cues.",
  },
  shmup: {
    main: "templates/shmup.c", runtime: C64_RUNTIME, runtimeDirs: C64_VENDOR_DIRS,
    lang: C64_LANG, ext: ".prg",
    describe: "ION SQUALL - complete horizontal shooter: title shell (port-2 fire = 1P, port-1 fire = 2P co-op), shared-lives co-op, bullet/enemy pools, score + session hi-score, 2-voice SID music with the signature filter sweep + voice-2 SFX, and the C64 signature raster-IRQ split (fixed score bar over a fine-scrolling starfield). Hi-score persists via a 1541 DISK SAVE when run from a .d64 (KERNAL write to drive 8, committed to the live disk; in-session only as a bare .prg) - documented in-file.",
    players: "1-2 (simultaneous co-op; P1 on joystick port 2, P2 on port 1)",
    sram: "1541 DISK SAVE - the real C64 medium (no battery SRAM): the game writes a 2-byte record to a SEQ file 'HI' on drive 8 via the KERNAL (cbm_open/read/write), VICE commits it into the live .d64 (true-drive write-back). Requires running from a .d64 (state({op:exportDisk}) captures the save; reload restores it); as a bare .prg the save is a silent no-op (in-session only).",
    mechanics: ["projectile pools", "altitude-seeking enemy spawner", "AABB collision", "shared-lives co-op", "title/play/game-over state machine"],
    techniques: [
      "raster-IRQ split (mid-frame $D016 rewrite: fixed bar over scrolling field)",
      "dual joystick-port reads with keyboard-conflict awareness ($DC00/$DC01)",
      "9th-X-bit sprite staging ($D010 batch commit)",
      "SID filter sweep (11-bit cutoff LFO; shared volume/mode register)",
      "beam-racing coarse scroll scheduled off the bottom IRQ",
      "transition repaints budgeted to text bands (full 880-cell paints freeze ~50 frames)",
    ],
  },
  platformer: {
    main: "templates/platformer.c", runtime: C64_RUNTIME, runtimeDirs: C64_VENDOR_DIRS,
    lang: C64_LANG, ext: ".prg",
    describe: "TALUS TROT - complete C64 side-scrolling platformer: title shell (port-2 fire = 1P, port-1 fire = 2P alternating turns, per-player score/lives), gravity + Q4.4 sub-pixel jump physics, one-way platforms, pits + spikes, coins + distance scoring, raster-IRQ split (fixed score bar over a fine ($D016) + coarse (screen-RAM shift) hardware-scrolled level), 2-voice SID music with the filter sweep + SFX. Hi-score persists via 1541 disk save when run from a .d64 (in-session as a bare .prg). KEY SCROLL FINDING: shifting both screen AND color RAM per coarse step crawls cc65; a STATIC row-based color texture + screen-RAM-only shift keeps the coarse scroll real-time (taught in-file).",
    players: "1-2 (alternating turns; P1 on joystick port 2, P2 on port 1)",
    sram: "1541 DISK SAVE - the real C64 medium (no battery SRAM): the game writes a 2-byte record to a SEQ file 'HI' on drive 8 via the KERNAL (cbm_open/read/write), VICE commits it into the live .d64 (true-drive write-back). Requires running from a .d64 (state({op:exportDisk}) captures the save; reload restores it); as a bare .prg the save is a silent no-op (in-session only).",
    mechanics: ["gravity + Q4.4 sub-pixel jump", "one-way platforms", "pits + spikes (lethal)", "coins + distance scoring", "alternating-turns 2P", "title/play/game-over state machine"],
    techniques: [
      "raster-IRQ split (fixed bar over scrolling level)",
      "fine ($D016) + coarse (screen-RAM shift) hardware scroll",
      "two-layer static-color-texture trick (keeps coarse scroll real-time)",
      "9th-X-bit sprite staging",
      "SID filter sweep",
      "dual joystick-port reads with keyboard-conflict idiom",
    ],
  },
  puzzle: {
    main: "templates/puzzle.c", runtime: C64_RUNTIME, runtimeDirs: C64_VENDOR_DIRS,
    lang: C64_LANG, ext: ".prg",
    describe: "MAGMA MATCH - complete C64 falling-trio versus puzzle: title/1P-marathon/2P-simultaneous-versus shell, falling-trio match-3 (4-direction clears, per-column gravity, cascade chains, 9 levels), hi-score persisted via 1541 disk save when run from a .d64 (in-session as a bare .prg), 2-voice SID music with the filter sweep + SFX, raster-IRQ split fixed HUD. The board is screen RAM ($0400) chars + color RAM ($D800) repainted via a CELL-DIFF (shadow buffers; only changed cells touch RAM) - dodging the C64 full-repaint freeze (taught in-file, the inverse of the NES vblank-queue famine). Real 2P simultaneous versus with garbage: a cascade chain erupts garbage rows into your rival's well; P1 on control port 2, P2 on control port 1.",
    players: "1-2 (2P = simultaneous versus, split boards; P1 port 2, P2 port 1)",
    sram: "1541 DISK SAVE - the real C64 medium (no battery SRAM): the game writes a 2-byte record to a SEQ file 'HI' on drive 8 via the KERNAL (cbm_open/read/write), VICE commits it into the live .d64 (true-drive write-back). Requires running from a .d64 (state({op:exportDisk}) captures the save; reload restores it); as a bare .prg the save is a silent no-op (in-session only).",
    mechanics: ["falling-trio control", "match-3 in 4 directions", "cascade chains with multipliers", "garbage attack rows", "soft/hard drop + levels", "simultaneous split-board versus"],
    techniques: [
      "cell-diff screen/color-RAM repaint (shadow buffers; only changed cells)",
      "raster-IRQ split fixed HUD",
      "dual joystick-port reads with keyboard-conflict idiom",
      "SID filter sweep",
      "coloured border for render-health without a full-screen repaint freeze",
    ],
  },
  sports: {
    main: "templates/sports.c", runtime: C64_RUNTIME, runtimeDirs: C64_VENDOR_DIRS,
    lang: C64_LANG, ext: ".prg",
    describe: "DELTA DUEL - complete C64 head-to-head court sports (paddle-and-ball lineage): title shell with 1P-vs-beatable-CPU / 2P-SIMULTANEOUS-versus select (P1 control port 2, P2 control port 1), first-to-5 match flow into a result screen, beatable chase-AI CPU, a +/-1 PRNG deflection spin so idle 1P rallies provably END, best 1P-vs-CPU win-streak record persisted via 1541 disk save when run from a .d64 (in-session as a bare .prg), 2-voice SID music with the filter sweep + SFX, raster-IRQ split fixed HUD. Paddles + ball are VIC-II HARDWARE SPRITES (9th-X-bit staging for the right paddle past X=255); the court is static screen-RAM chars painted once per match (no per-frame repaint).",
    players: "1-2 (2P = simultaneous versus; P1 control port 2, P2 control port 1)",
    sram: "1541 DISK SAVE - the real C64 medium (no battery SRAM): the game writes a 2-byte record to a SEQ file 'HI' on drive 8 via the KERNAL (cbm_open/read/write), VICE commits it into the live .d64 (true-drive write-back). Requires running from a .d64 (state({op:exportDisk}) captures the save; reload restores it); as a bare .prg the save is a silent no-op (in-session only). (record = longest 1P win streak vs the CPU).",
    mechanics: ["1P vs beatable chase-AI CPU", "2P simultaneous versus", "first-to-5 match flow + result screen", "PRNG deflection spin (rallies END)", "longest-win-streak record", "title/play/result state machine"],
    techniques: [
      "VIC-II hardware sprites (paddles + ball) with 9th-X-bit batch staging ($D010)",
      "raster-IRQ split fixed HUD over a static court",
      "dual joystick-port reads with keyboard-conflict idiom ($DC00/$DC01)",
      "SID filter sweep (11-bit cutoff LFO; shared volume/mode register)",
      "static char court (no per-frame repaint; dodges the full-repaint freeze)",
    ],
  },
  racing: {
    main: "templates/racing.c", runtime: C64_RUNTIME, runtimeDirs: C64_VENDOR_DIRS,
    lang: C64_LANG, ext: ".prg",
    describe: "VAPOR VECTOR - complete C64 top-down vertical road racer: title/1P-race/2P-split-lane-versus shell, vertical hardware scroll via $D011 YSCROLL fine-Y + software coarse row-shift with the static-color-texture trick (coarse shift touches only screen RAM → real-time), raster-IRQ split fixed HUD over the moving road, player cars as VIC-II hardware sprites. 1P: four lanes, UP/FIRE accelerate + DOWN brake (speed 1-5), 3 crashes end the run, best DISTANCE; 2P: real simultaneous split-lane versus (P1 control port 2 left two lanes / P2 control port 1 right two), first to wreck out loses. Best DISTANCE persists via 1541 disk save when run from a .d64 (KERNAL write to drive 8, committed to the live disk; in-session only as a bare .prg). SID music + filter sweep + SFX.",
    players: "1-2 (2P = simultaneous split-lane versus; P1 control port 2, P2 control port 1)",
    sram: "1541 DISK SAVE - the real C64 medium (no battery SRAM): the game writes a 2-byte record to a SEQ file 'HI' on drive 8 via the KERNAL (cbm_open/read/write), VICE commits it into the live .d64 (true-drive write-back). Requires running from a .d64 (state({op:exportDisk}) captures the save; reload restores it); as a bare .prg the save is a silent no-op (in-session only). (record = best distance).",
    mechanics: ["lane steering", "speed control 1-5 (1P)", "best-distance (in-session)", "traffic dodging + crashes", "crash lives", "2P split-lane versus"],
    techniques: [
      "vertical hardware scroll ($D011 fine-Y + coarse row-shift, static-color-texture trick)",
      "raster-IRQ split fixed HUD over the moving road",
      "VIC-II hardware sprite player cars ($D000+)",
      "dual joystick-port reads with keyboard-conflict idiom ($DC00/$DC01)",
      "SID filter sweep + multi-voice music/SFX",
    ],
  },
  music_demo: {
    main: "templates/music_demo.c", runtime: C64_MUSIC_RUNTIME, runtimeDirs: C64_VENDOR_DIRS,
    lang: C64_LANG, ext: ".prg",
    describe: "Continuous 3-voice SID music demo. Per-frame note-table sequencer (c64_music.c IS the song - edit it). Melody / bass / harmony over an Am-F-C-G loop; FIRE on joy port 2 toggles playback.",
  },
};
// SNES audio assets shared by all C-mode genre scaffolds. The
// SPC700 driver source + sample BRR files are visible alongside the
// prebuilt apu_blob.bin (which gets .incbin'd into the ROM via
// snes_sfx_data.asm). User can rebuild apu_blob with asar - see
// src/platforms/snes/lib/audio/apu_blob.asm.
const SNES_SFX_RUNTIME = [
  { src: "lib/c/snes_sfx.h",      dst: "snes_sfx.h" },
  { src: "lib/c/snes_sfx.c",      dst: "snes_sfx.c" },
  { src: "lib/c/snes_sfx_data.asm", dst: "snes_sfx_data.asm" },
  { src: "lib/audio/apu_blob.bin",  dst: "apu_blob.bin" },
  { src: "lib/audio/spc_driver.asm", dst: "spc_driver.asm" },
  { src: "lib/audio/apu_blob.asm",   dst: "apu_blob.asm" },
  { src: "lib/audio/shoot.brr",      dst: "shoot.brr" },
  { src: "lib/audio/explosion.brr",  dst: "explosion.brr" },
  { src: "lib/audio/sample_bank.bin", dst: "sample_bank.bin" },
];

// ship the full PVSnesLib source tree into every SNES C
// project so the agent can grep snes/sound.h, consoleDrawText,
// setMode, padsCurrent, etc. instead of stabbing at the precompiled
// .obj. Same rationale as the Lynx cc65-src bundling - the agent
// debugs faster when they can read what the library actually does.
const SNES_PVSNESLIB_VENDOR_DIRS = [
  { src: "lib/pvsneslib/include", dst: "vendor/pvsneslib/include" },
  { src: "lib/pvsneslib/source",  dst: "vendor/pvsneslib/source" },
];

TEMPLATES.snes = {
  // C is the SNES default. PVSnesLib gives a clean C API (oamSet,
  // padsCurrent, WaitForVBlank, etc.) instead of raw 65816 - same
  // ergonomics as every other platform's C-mode default. Renders a
  // movable ship over scrolling stars, no font dependency.
  default: {
    main: "templates/default.c",
    extraSources: [
      { src: "templates/default-data.asm", dst: "data.asm" },
    ],
    runtime: SNES_SFX_RUNTIME,
    runtimeDirs: SNES_PVSNESLIB_VENDOR_DIRS,
    lang: "C (tcc-65816 + PVSnesLib)",
    ext: ".sfc",
    describe: "Minimal SNES C starter: movable scout ship, scrolling stars and an SPC melody using PVSnesLib (oamSet, padsCurrent, WaitForVBlank). Includes the SPC sound runtime.",
  },
  // Raw 65816 path - kept for cycle-accurate work, IRQ-driven raster
  // effects, etc. Same content as the pre-2026-05-27 `default`.
  asm: {
    main: "main.asm",
    runtime: [
      { src: "lib/lorom_header.asm", dst: "lorom_header.asm" },
      { src: "lib/cgram_upload.asm", dst: "cgram_upload.asm" },
      { src: "lib/reset_init.asm", dst: "reset_init.asm" },
    ],
    lang: "65816 assembly (asar)",
    ext: ".sfc",
    describe: "Raw 65816 asar starter: scroll a starry ocean, hold A to accelerate, upload a looping BRR triangle to the SPC700. Use when you need cycle-accurate control (raster splits, mid-frame DMA, etc.). For most game work prefer template:\"default\" (PVSnesLib C).",
  },
  // Text-mode console hello-world. Useful for status displays /
  // debug overlays / tutorial-style text adventures.
  c_hello: {
    main: "templates/c-hello.c",
    extraSources: [
      { src: "templates/c-hello-data.asm", dst: "data.asm" },
    ],
    runtime: SNES_SFX_RUNTIME,
    runtimeDirs: SNES_PVSNESLIB_VENDOR_DIRS,
    lang: "C (tcc-65816 + PVSnesLib)",
    ext: ".sfc",
    describe: "PVSnesLib text-mode starter: consoleDrawText writes ASCII into a tile-mapped BG0. Shaded font in data.asm, scrolling starfield and a custom SPC song.",
  },
  // parity templates with NES + Genesis. tcc-65816 is C89, so all
  // declarations live at block top. Two-file projects (.c + .asm) because
  // PVSnesLib's runtime expects tilfont/palfont symbols to be linkable;
  // sprite templates also ship tilsprite + palsprite hand-authored bytes.
  hello_sprite: {
    main: "templates/hello_sprite.c",
    extraSources: [
      { src: "templates/hello_sprite-data.asm", dst: "data.asm" },
    ],
    runtime: SNES_SFX_RUNTIME,
    runtimeDirs: SNES_PVSNESLIB_VENDOR_DIRS,
    lang: "C (tcc-65816 + PVSnesLib)",
    ext: ".sfc",
    describe: "One 8×8 sprite + d-pad. oamSet/oamUpdate canonical loop, hand-authored sprite tile + palette in data.asm. Press START to recenter the ship and trigger a sound.",
  },
  shmup: {
    main: "templates/shmup.c",
    extraSources: [
      { src: "templates/shmup-data.asm", dst: "data.asm" },
      { src: "templates/shmup-hdr.asm", dst: "hdr.asm" },  /* battery-SRAM cart header */
    ],
    runtime: SNES_SFX_RUNTIME,
    runtimeDirs: SNES_PVSNESLIB_VENDOR_DIRS,
    lang: "C (tcc-65816 + PVSnesLib)",
    ext: ".sfc",
    describe: "SOLAR BULWARK - complete SNES vertical shooter: title shell with 1P/2P co-op select, 2P SIMULTANEOUS co-op (P2 on controller 2, port-isolated), bullet/enemy pools, wave spawner, battery-SRAM hi-score at $70:0000 (bundled hdr.asm), SPC music + SFX with the init-race idiom, Mode 1 scrolling starfield.",
    players: "1-2 (simultaneous co-op; P2 on controller 2)",
    sram: "battery SRAM at $70:0000 (CARTRIDGETYPE $02 via bundled hdr.asm; magic+checksum), verified across hardReset",
    mechanics: ["projectile pools", "wave spawner", "AABB collision", "2P simultaneous co-op", "battery hi-score", "title/play/game-over state machine"],
    techniques: [
      "battery SRAM at $70:0000 (long-addressed asm helpers)",
      "SPC700 init-race avoidance",
      "Mode 1 BG scroll + BG text HUD",
      "oamSet/oamUpdate sprite pooling",
    ],
  },
  platformer: {
    main: "templates/platformer.c",
    extraSources: [
      { src: "templates/platformer-data.asm", dst: "data.asm" },
      { src: "templates/platformer-hdr.asm", dst: "hdr.asm" },  /* battery-SRAM cart header */
    ],
    runtime: SNES_SFX_RUNTIME,
    runtimeDirs: SNES_PVSNESLIB_VENDOR_DIRS,
    lang: "C (tcc-65816 + PVSnesLib)",
    ext: ".sfc",
    describe: "CRAG CAPER - side-scrolling platformer to the full contract: subpixel gravity/jump physics, one-way platforms, pits + spikes, coins + distance scoring, alternating 2P turns (P2 on controller 2, per-player score and lives, GO-banner handoffs), battery-SRAM hi-score at $70:0000 (bundled hdr.asm, survives power cycles), SPC music + SFX, two-layer split (fixed HUD text layer over the scrolling level - no raster tricks needed on SNES, taught vs the NES sprite-0 idiom).",
    players: "1-2 (alternating turns; P2 on controller 2)",
    sram: "battery SRAM at $70:0000 (CARTRIDGETYPE $02 via bundled hdr.asm; magic+checksum), verified across hardReset",
    mechanics: ["gravity-jump physics (sub-pixel)", "one-way platform collision", "one-way camera + world scroll", "pits + spike hazards", "coins + distance scoring", "alternating 2P turns"],
    techniques: [
      "two-layer split (fixed HUD BG over scrolling level)",
      "battery SRAM at $70:0000 (long-addressed asm helpers)",
      "SPC700 init-race avoidance",
      "telemetry block for headless verification",
    ],
  },
  puzzle: {
    main: "templates/puzzle.c",
    extraSources: [
      { src: "templates/puzzle-data.asm", dst: "data.asm" },
      { src: "templates/puzzle-hdr.asm", dst: "hdr.asm" },  /* battery-SRAM cart header */
    ],
    runtime: SNES_SFX_RUNTIME,
    runtimeDirs: SNES_PVSNESLIB_VENDOR_DIRS,
    lang: "C (tcc-65816 + PVSnesLib)",
    ext: ".sfc",
    describe: "JEWEL JOUST - falling-trio match-3 to the full contract: 1P marathon + 2P SIMULTANEOUS split-board versus with garbage attacks (random matchable rows with one gap - a skilled victim digs out), 4-direction clears with cascade chains, battery-SRAM hi-score at $70:0000 (bundled hdr.asm, survives power cycles), SPC music + SFX, animated title jewel stripe.",
    players: "1-2 (2P = simultaneous versus, split boards with garbage attacks)",
    sram: "battery SRAM at $70:0000 (CARTRIDGETYPE $02 via bundled hdr.asm; magic+checksum), verified across hardReset",
    mechanics: ["falling-trio control", "match-3 in 4 directions", "cascade chains", "garbage attack rows", "split-board versus", "battery hi-score"],
    techniques: [
      "battery SRAM at $70:0000 (long-addressed asm helpers)",
      "SPC700 init-race avoidance",
      "BG tilemap board repaints + frozen-board game-over",
      "telemetry block for headless verification",
    ],
  },
  sports: {
    main: "templates/sports.c",
    extraSources: [
      { src: "templates/sports-data.asm", dst: "data.asm" },
      { src: "templates/sports-hdr.asm", dst: "hdr.asm" },  /* battery-SRAM cart header */
    ],
    runtime: SNES_SFX_RUNTIME,
    runtimeDirs: SNES_PVSNESLIB_VENDOR_DIRS,
    lang: "C (tcc-65816 + PVSnesLib)",
    ext: ".sfc",
    describe: "NET SURGE - complete versus court game: title shell with 1P-vs-CPU and 2P simultaneous versus (padsCurrent(0)/(1)), first to 5 with a result screen, beatable CPU, PRNG rally spin (deterministic rallies provably end), battery-SRAM best-CPU-win-streak record, SPC music + SFX with the init-race idiom.",
    players: "1-2 (1P vs CPU / 2P simultaneous versus)",
    sram: "battery SRAM at $70:0000 (CARTRIDGETYPE $02 via bundled hdr.asm; magic+checksum), verified across hardReset",
    mechanics: ["versus match flow (first-to-5, result screen)", "beatable CPU", "2P simultaneous input on both pads", "PRNG rally spin", "persistent best streak"],
    techniques: [
      "battery SRAM at $70:0000 (long-addressed asm helpers)",
      "SPC700 init-race avoidance (WaitForVBlank before first command)",
      "BG text HUD",
      "PRNG tick to break deterministic-rally limit cycles",
    ],
  },
  racing: {
    main: "templates/racing.c",
    extraSources: [
      { src: "templates/racing-data.asm", dst: "data.asm" },
      { src: "templates/racing-hdr.asm", dst: "hdr.asm" },  /* battery-SRAM cart header - without it saves silently don't persist */
    ],
    runtime: SNES_SFX_RUNTIME,
    runtimeDirs: SNES_PVSNESLIB_VENDOR_DIRS,
    lang: "C (tcc-65816 + PVSnesLib)",
    ext: ".sfc",
    describe: "EMBER CIRCUIT - the Mode 7 racer: a rotating-perspective ground plane (per-scanline matrix via 5 HDMA channels + a hardware-multiply table builder rebuilt every frame) - steer to yaw the camera and the whole world swings around your car. Ring circuit with lap timing, 1P time trial, 2P relay duel (P2 on controller 2), battery-SRAM best time (header-declared, survives power cycles), SPC music + surface SFX, Mode-1 HUD strip split above the Mode 7 ground.",
    players: "1-2 (relay duel - P1 laps, then P2 on controller 2; lower time wins)",
    sram: "battery SRAM at $70:0000 (CARTRIDGETYPE $02 via the bundled hdr.asm; magic+checksum, magic written last), verified across hardReset",
    mechanics: ["heading+speed driving model (fixed-point sin table)", "ring-track surface model (per-row half-width tables)", "quadrant lap counter", "lap timing + DNF cap", "persistent best time (torn-write-safe)", "title/ready/race/result state machine"],
    techniques: [
      "Mode 7 rotating perspective (HDMA matrix per 2-line band)",
      "BGMODE mid-frame split (Mode 1 HUD over Mode 7 ground)",
      "double-buffered HDMA tables flipped in vblank",
      "S-CPU hardware multiplier from asm",
      "Mode 7 VMAIN low/high byte streams (dmaCopyVram7)",
      "write-twice M7 register protocol",
      "HDMA-vs-OAM-DMA channel budgeting (PVSnesLib NMI owns ch 7)",
      "SPC700 driver init-race avoidance",
    ],
  },
  // continuous-music demo on the SPC700 driver. Showcases
  // sfx_music_play / sfx_music_stop alongside the existing sfx_play
  // path - the SPC walks a song table autonomously while the 65816
  // just polls input.
  music_demo: {
    main: "templates/music_demo.c",
    extraSources: [
      { src: "templates/music_demo-data.asm", dst: "data.asm" },
    ],
    runtime: SNES_SFX_RUNTIME,
    runtimeDirs: SNES_PVSNESLIB_VENDOR_DIRS,
    lang: "C (tcc-65816 + PVSnesLib)",
    ext: ".sfc",
    describe: "Continuous SPC700 music + SFX demo. Auto-plays a looping arpeggio on voice 1; B = shoot sfx (voice 0), A = stop music, START = resume. Starting point for adding music to any SNES C scaffold.",
  },
};
// All SGDK Genesis C templates share the same runtime bundle: crt0 (sega.s +
// cpp-expanded sega.preprocessed.s for the bare WASM `as`), linker script, ROM
// header source, MIT license, and the full include tree. SGDK itself is
// compiled from source by the build (its source is vendored via
// SGDK_RUNTIME_DIRS) - no prebuilt libmd.a is copied in.
const SGDK_RUNTIME = [
  { src: "lib/sgdk/sega.s",              dst: "sega.s" },
  { src: "lib/sgdk/sega.preprocessed.s", dst: "sega.preprocessed.s" },
  { src: "lib/sgdk/rom_header.c",        dst: "rom_header.c" },
  { src: "lib/sgdk/md.ld",               dst: "md.ld" },
  { src: "lib/sgdk/LICENSE",             dst: "LICENSE-SGDK" },
  { src: "lib/sgdk/COPYING.RUNTIME",     dst: "COPYING-SGDK-RUNTIME" },
  // minimal PSG sound-effects wrapper. 3 functions matching the
  // NES/GB/GBA scaffold sound shape.
  { src: "lib/c/genesis_sfx.h",          dst: "genesis_sfx.h" },
  { src: "lib/c/genesis_sfx.c",          dst: "genesis_sfx.c" },
];
const SGDK_RUNTIME_DIRS = [
  { src: "lib/sgdk/include", dst: "include" },
  // ship the full SGDK src tree into the project. Agent can grep
  // it directly instead of guessing what SPR_addSprite / VDP_drawText /
  // JOY_readJoypad / XGM2_play actually do. SGDK is compiled FROM this
  // source by the build (no prebuilt libmd.a).
  { src: "lib/sgdk/src", dst: "vendor/sgdk/src" },
  // res/: the generated libres (default font/logo) + its source (.res + PNGs)
  // and the regen recipe - so the resource blobs are reproducible, not opaque.
  { src: "lib/sgdk/res", dst: "vendor/sgdk/res" },
];
const SGDK_LANG = "C (m68k-elf-gcc + SGDK)";

// XGM2 music runtime - adds the demo .vgm source + compiled .xgc blob
// alongside the standard SGDK headers/libmd. .vgm is the human-editable
// chiptune (regen via scripts/build-genesis-demo-vgm.js + xgm2tool); .xgc
// is what gets .incbin'd into ROM via the data.s sibling.
const SGDK_XGM2_RUNTIME = [
  ...SGDK_RUNTIME,
  { src: "lib/sgdk/music/demo.vgm", dst: "demo.vgm" },
  { src: "lib/sgdk/music/demo.xgc", dst: "demo.xgc" },
];

TEMPLATES.genesis = {
  // C via SGDK is the Genesis default. SGDK gives a clean C API
  // (VDP_drawText, SYS_doVBlankProcess, SPR_addSprite, etc.) and
  // builds in <2s. Same ergonomics as every other platform's C
  // default - agent ships a game in one session, not 10.
  default: {
    main: "templates/sgdk_hello.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: SGDK_RUNTIME,
    runtimeDirs: SGDK_RUNTIME_DIRS,
    lang: SGDK_LANG,
    ext: ".bin",
    describe: "Genesis C default using SGDK: VDP_drawText shows 'HELLO SEGA GENESIS'. #include <genesis.h>, SYS_doVBlankProcess, full SGDK API. For raw 68k asm see template:\"asm\".",
  },
  // Kept for cycle-accurate work / IRQ-driven raster effects.
  asm: {
    main: "main.s",
    runtime: [
      { src: "lib/header.s", dst: "header.s" },
      { src: "lib/vdp_init.s", dst: "vdp_init.s" },
      { src: "lib/vblank_wait.s", dst: "vblank_wait.s" },
    ],
    lang: "68k assembly (Motorola syntax, m68k-elf-as)",
    ext: ".bin",
    describe: "Raw 68k Genesis starter (Motorola-syntax assembly): header + VDP init + vblank wait. Use when you need cycle-accurate control (raster splits, mid-frame DMA). For most game work prefer template:\"default\" (SGDK C).",
  },
  sgdk_hello: {
    main: "templates/sgdk_hello.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: SGDK_RUNTIME,
    runtimeDirs: SGDK_RUNTIME_DIRS,
    lang: SGDK_LANG,
    ext: ".bin",
    describe: "Alias of template:\"default\" (kept for backward-compat with earlier scripts that named it explicitly).",
  },
  // XGM2 music playback - counterpart to the PSG sfx wrapper.
  // Two-file project (main.c + data.s sibling); data.s does the .incbin
  // of demo.xgc, matching the snes_sfx_data.asm pattern. The compiled
  // .xgc plus its source .vgm both ship in the project tree so users can
  // regen with xgm2tool.
  xgm2_demo: {
    main: "templates/xgm2_demo.c",
    extraSources: [
      { src: "templates/xgm2_demo_data.s", dst: "data.s" },
    ],
    runtime: SGDK_XGM2_RUNTIME,
    runtimeDirs: SGDK_RUNTIME_DIRS,
    lang: SGDK_LANG,
    ext: ".bin",
    describe: "XGM2 music playback demo. XGM2_loadDriver + XGM2_play, music blob incbin'd via data.s sibling. Ships a tiny CC0 PSG arpeggio (demo.vgm source + demo.xgc compiled) - regen with SGDK's xgm2tool. SYS_doVBlankProcess drives the Z80 driver tick.",
  },
  hello_sprite: {
    main: "templates/hello_sprite.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: SGDK_RUNTIME,
    runtimeDirs: SGDK_RUNTIME_DIRS,
    lang: SGDK_LANG,
    ext: ".bin",
    describe: "Single sprite + d-pad. Uploads one 8×8 tile via VDP_loadTileData, places one VDP sprite, reads JOY_1 each frame, calls VDP_updateSprites + SYS_doVBlankProcess. The minimum-viable input-driven scaffold - fork from here to add more sprites, palettes, sound.",
  },
  tile_engine: {
    main: "templates/tile_engine.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: SGDK_RUNTIME,
    runtimeDirs: SGDK_RUNTIME_DIRS,
    lang: SGDK_LANG,
    ext: ".bin",
    describe: "40×28 tile world on plane B with a walking player + AABB collision against solid tile IDs. Demonstrates VDP_setTileMapXY / VDP_fillTileMapRect / two-plane composition. Single-screen - extend with VDP_setHorizontalScroll for scrolling worlds.",
  },
  shmup: {
    main: "templates/shmup.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: SGDK_RUNTIME,
    runtimeDirs: SGDK_RUNTIME_DIRS,
    lang: SGDK_LANG,
    ext: ".bin",
    describe: "PULSAR RAMPART - complete vertical shooter: title shell (1P/2P co-op select), 2P SIMULTANEOUS co-op (P2 on controller 2, palette-swap ship, shared lives + score), bullet/enemy pools on fixed SAT slots, wave spawner, SRAM hi-score, PSG music + SFX, and the Genesis vertical-shooter signature: VSCROLL_COLUMN per-column scroll - a three-depth falling starfield from one plane, under a hardware-fixed WINDOW-plane HUD.",
    players: "1-2 (simultaneous co-op; P2 on controller 2, shared lives + score)",
    sram: "header-declared cartridge SRAM at $200000 odd bytes (hi-score magic+checksum record), verified across hardReset",
    mechanics: ["object pools (bullets/enemies)", "wave spawner", "autofire cooldown", "2P simultaneous co-op", "shared-lives arcade scoring", "SRAM hi-score save"],
    techniques: [
      "per-column vertical scroll (VSCROLL_COLUMN three-depth starfield)",
      "window-plane fixed HUD",
      "sprite palette-swap second player",
      "cartridge SRAM via the $A130F1 mapper gate",
      "DMA_QUEUE vblank batching",
      "fixed SAT slot pooling (VDP_linkSprites chain)",
    ],
  },
  platformer: {
    main: "templates/platformer.c",
    extraSources: [
      { src: "templates/platformer-game.h", dst: "game.h" },
      { src: "templates/platformer-art.h", dst: "art.h" },
      { src: "templates/arcade.h", dst: "arcade.h" },
    ],
    runtime: SGDK_RUNTIME,
    runtimeDirs: SGDK_RUNTIME_DIRS,
    lang: SGDK_LANG,
    ext: ".bin",
    describe: "CINDER SPRINT - jump, collect and return home. Edit game.h for PICKUP_NAME and PICKUP_GOAL (1-5). Set 0 for the complete side-scrolling platformer: title/1P/2P-alternating-turns shell, coins + distance scoring, SRAM hi-score, PSG music + SFX, and the Genesis signature dual-plane parallax (HSCROLL_TILE strip bands: plane A 1:1, plane B sky 1/8 + mountains 1/2) under a hardware-fixed WINDOW-plane HUD. Endless 512-px looping world, zero per-frame tilemap writes.",
    players: "1-2 (alternating turns; P2 on controller 2)",
    sram: "header-declared cartridge SRAM at $200000 odd bytes (hi-score magic+checksum record)",
    mechanics: ["scrolling camera", "gravity + one-way platform collision", "coin pickups + hazards", "distance scoring", "2P alternating turns", "SRAM hi-score save"],
    techniques: [
      "dual-plane parallax (HSCROLL_TILE strip bands)",
      "window-plane fixed HUD",
      "cartridge SRAM via the $A130F1 mapper gate",
      "DMA_QUEUE vblank batching",
      "SAT link-chain sprites (VDP_linkSprites)",
      "seamless 512-px plane-wrap camera",
    ],
  },
  two_plane_parallax: {
    main: "templates/two_plane_parallax.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: SGDK_RUNTIME,
    runtimeDirs: SGDK_RUNTIME_DIRS,
    lang: SGDK_LANG,
    ext: ".bin",
    describe: "Two-plane parallax SCROLLING scaffold - the smooth-feel starting point for a parallax side-scroller. Plane A = a painted foreground world (ground + platform blocks), Plane B = a repeated starfield, one player sprite. The frame loop does HARDWARE SCROLL ONLY (two VDP_setHorizontalScroll writes + one VDP_updateSprites) - ZERO tilemap writes per frame, which is what keeps movement smooth (rewriting a plane each frame is the #1 'choppy horizontal movement' bug). Plane B scrolls at 1/4 speed for depth. Exposes volatile g_player_x / g_cam_x so you can motion-trace it headlessly (symbols->memory->recordSession). Extend by streaming one offscreen column per 8-px camera step for worlds wider than 512 px - see Genesis MENTAL_MODEL.md 'Scrolling, parallax & the feel trap'.",
  },
  puzzle: {
    main: "templates/puzzle.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: SGDK_RUNTIME,
    runtimeDirs: SGDK_RUNTIME_DIRS,
    lang: SGDK_LANG,
    ext: ".bin",
    describe: "SHARD SIEGE - falling-trio match-3 to the full contract: 1P marathon with levels and cascade chains; 2P simultaneous split-board versus where chains send garbage rows (both wells update every frame - the Genesis has the VDP bandwidth, taught against the NES's 16-entry vblank budget). Whole-well repaints go as ONE DMA-queued rect. Battery-SRAM hi-score under a WINDOW-plane HUD, PSG music + SFX.",
    players: "1-2 (2P = simultaneous versus, split boards with garbage attacks)",
    sram: "header-declared cartridge SRAM at $200000 odd bytes (hi-score magic+checksum), verified across hardReset",
    mechanics: ["falling-trio control", "match-3 in 4 directions", "cascade chains with multipliers", "garbage attack rows", "levels", "split-board versus"],
    techniques: [
      "whole-well repaint as one DMA-queued tilemap rect",
      "window-plane fixed HUD (layout-change row clear)",
      "cartridge SRAM via the $A130F1 mapper gate",
      "PSG music + SFX",
    ],
  },
  sports: {
    main: "templates/sports.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: SGDK_RUNTIME,
    runtimeDirs: SGDK_RUNTIME_DIRS,
    lang: SGDK_LANG,
    ext: ".bin",
    describe: "VOLT VOLLEY - complete versus court game: title shell with 1P-vs-CPU and 2P simultaneous versus (P2 on controller 2), first to 5 with a result screen, beatable half-speed CPU, PRNG spin so rallies never loop, battery-SRAM best-CPU-win-streak record under a hardware-fixed WINDOW-plane HUD, PSG music + SFX.",
    players: "1-2 (1P vs CPU / 2P simultaneous versus)",
    sram: "header-declared cartridge SRAM at $200000 odd bytes (best win streak vs CPU, magic+checksum), verified across hardReset",
    mechanics: ["versus match flow (first-to-5, result screen)", "beatable CPU (speed-capped, dead zone, edge-deflection counterplay)", "2P simultaneous input", "PRNG rally spin + random serve angle", "persistent best streak"],
    techniques: [
      "window-plane fixed HUD over a plane-B band",
      "cartridge SRAM via the $A130F1 mapper gate",
      "SAT link-chain sprites + the sprite-mask x=0 footgun",
      "PRNG tick to break deterministic-rally limit cycles",
      "PSG music + SFX",
    ],
  },
  racing: {
    main: "templates/racing.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: SGDK_RUNTIME,
    runtimeDirs: SGDK_RUNTIME_DIRS,
    lang: SGDK_LANG,
    ext: ".bin",
    describe: "MIRAGE MILE - complete top-down road racer: VSCROLL road plane (hardware scroll - contrast with the NES 240-wrap taught in-file), a LIVE per-scanline HSCROLL_LINE heat-haze band (the only live line-scroll demo in the example set), WINDOW HUD, 1P speed control with best-distance battery SRAM (survives power cycles), 2P simultaneous split-lane versus on controller 2, PSG music + SFX.",
    players: "1-2 (2P = simultaneous versus, split lanes)",
    sram: "header-declared cartridge SRAM at $200000 odd bytes (best distance, magic+checksum), verified across hardReset",
    mechanics: ["lane steering", "speed control (1P)", "traffic dodging", "crash lives", "distance scoring", "split-lane versus"],
    techniques: [
      "vertical plane scroll (hardware VSCROLL)",
      "per-scanline HSCROLL_LINE heat-haze band (live line scroll)",
      "window-plane fixed HUD",
      "cartridge SRAM via the $A130F1 mapper gate",
      "PSG music + SFX",
    ],
  },
  shmup_2p: {
    main: "templates/shmup_2p.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: SGDK_RUNTIME,
    runtimeDirs: SGDK_RUNTIME_DIRS,
    lang: SGDK_LANG,
    ext: ".bin",
    describe: "Two-player competitive shmup via JOY_1 + JOY_2. Each player has their own ship + 4-bullet pool + score. Enemies shared - first to hit scores 10 points and first to 100 wins. Designed for the romdev playtest window with two hot-plugged controllers.",
  },
};

// Simpler one-file platforms - no runtime/template variants, just a seed source.
// These platforms don't yet have a per-platform lib/ runtime to bundle.
// Empty today; every supported platform now has a full TEMPLATES entry.
const SIMPLE_STARTERS = {};

// Lynx tier-1 with full template set + MIKEY sound + tgi graphics.
// music_demo template - cc65's lynx_snd_play streaming music engine.
// ship the cc65 Lynx libsrc INTO each project so the agent can
//   grep the TGI driver / lynx_snd engine / joystick driver without
//   leaving their project dir. Debugging the TGI driver as a black
//   box is slow; with the source in the project it can be read and
//   searched like the game's own code.
const LYNX_VENDOR_DIRS = [
  { src: "lib/cc65-src", dst: "vendor/cc65/libsrc/lynx" },
];
const LYNX_RUNTIME = [
  { src: "lib/c/lynx_sfx.h", dst: "lynx_sfx.h" },
  { src: "lib/c/lynx_sfx.c", dst: "lynx_sfx.c" },
];
const LYNX_MUSIC_RUNTIME = [
  { src: "lib/c/lynx_music.h", dst: "lynx_music.h" },
  { src: "lib/c/lynx_music.c", dst: "lynx_music.c" },
];
const LYNX_LANG = "C (cc65 + tgi)";
TEMPLATES.lynx = {
  default: {
    main: "templates/default.c", runtime: LYNX_RUNTIME, runtimeDirs: LYNX_VENDOR_DIRS,
    lang: LYNX_LANG, ext: ".lnx",
    describe: "A cycling diamond and greeting drawn with TGI, plus a MIKEY boot chime. Includes cc65 driver source in vendor/cc65/libsrc/lynx/.",
  },
  hello_sprite: {
    main: "templates/hello_sprite.c", runtime: LYNX_RUNTIME, runtimeDirs: LYNX_VENDOR_DIRS,
    lang: LYNX_LANG, ext: ".lnx",
    describe: "Steer with the d-pad to collect the moving target. Demonstrates TGI double buffering, joystick input and MIKEY sound effects.",
  },
  music_demo: {
    main: "templates/music_demo.c", runtime: LYNX_MUSIC_RUNTIME, runtimeDirs: LYNX_VENDOR_DIRS,
    lang: LYNX_LANG, ext: ".lnx",
    describe: "Stream lead and harmony with lynx_snd_play and add a third rhythmic part using direct MIKEY writes. Edit the note tables in main.c. Press A to restart.",
  },
  shmup: {
    main: "templates/shmup.c", runtime: LYNX_RUNTIME, runtimeDirs: LYNX_VENDOR_DIRS,
    lang: LYNX_LANG, ext: ".lnx",
    describe: "VOID PLUNGE - complete Lynx depth-dive shooter: title shell with attract demo, in-session hi-score, and the Lynx signature - Suzy HARDWARE sprite scaling: divers grow 2px to 20px as they approach (HSIZE/VSIZE recomputed per frame from depth, hitbox tracking the hardware scale, far kills pay more). MIKEY 4-voice music + SFX. 1P only (ComLynx needs a second Lynx); no save (handy's libretro build exposes no SAVE_RAM - probed; cart 93Cxx EEPROM is the real-hardware path, future core round).",
    players: "1 (handheld - ComLynx multiplayer needs a second physical Lynx)",
    sram: "none - probe: regionSize(save_ram)=0, retro_get_memory(SAVE_RAM)=NULL; cart EEPROM named in-file as the real path (future core round)",
    mechanics: ["depth-corridor enemy dives (screen-Y as depth)", "scaled collision boxes (hitbox = hardware sprite size)", "range-weighted scoring", "projectile pool", "level ramp", "title/play/game-over state machine", "attract-mode demo"],
    techniques: [
      "Suzy hardware sprite scaling (SCB HSIZE/VSIZE 8.8, per-frame rescale)",
      "raw SCB authoring (literal 4bpp data, penpal remap) via tgi_ioctl(0)",
      "canonical TGI full-redraw loop (tgi_busy wait → draw → updatedisplay)",
      "vblank-deferred MIKEY voice writes",
    ],
  },
  platformer: {
    main: "templates/platformer.c", runtime: LYNX_RUNTIME, runtimeDirs: LYNX_VENDOR_DIRS,
    lang: LYNX_LANG, ext: ".lnx",
    describe: "RIDGE ROMP - complete Lynx side-scrolling platformer: title shell with breathing-gem attract, gravity + Q4.4 sub-pixel jump physics, one-way platforms, lethal pits, spikes, coins + distance scoring, in-session hi-score, MIKEY 4-voice music + SFX. The Lynx signature - Suzy HARDWARE sprite scaling - runs throughout: collectible gems pulse 0.75x to 1.75x every frame (HSIZE/VSIZE in the SCB, grab box tracking the live scale) and the hero rides the same scaling SCB path. Scrolling is a software camera over a looping 384px column map (the Lynx has no hardware tilemap/scroll), redrawing the visible slice each frame. 1P only (ComLynx needs a second Lynx); no save (handy's libretro build exposes no SAVE_RAM - probed; cart 93Cxx EEPROM is the real-hardware path, future core round).",
    players: "1 (handheld - ComLynx multiplayer needs a second physical Lynx)",
    sram: "none - probe: regionSize(save_ram)=0, retro_get_memory(SAVE_RAM)=NULL; cart EEPROM named in-file as the real path (future core round)",
    mechanics: ["gravity + Q4.4 sub-pixel jump physics", "one-way platforms (4-px landing window)", "lethal pits + spikes", "coins + scaling gems (live-size grab box)", "distance scoring", "software-camera scrolling over a looping column map", "title/play/game-over state machine"],
    techniques: [
      "Suzy hardware sprite scaling (SCB HSIZE/VSIZE 8.8, per-frame rescale - hero + pulsing gems)",
      "raw SCB authoring (literal 4bpp data, penpal remap) via tgi_ioctl(0)",
      "software-camera scrolling (no hardware tilemap - redraw visible slice per frame)",
      "canonical TGI full-redraw loop (tgi_busy wait -> draw -> updatedisplay)",
      "vblank-deferred MIKEY voice writes",
    ],
  },
  puzzle: {
    main: "templates/puzzle.c", runtime: LYNX_RUNTIME, runtimeDirs: LYNX_VENDOR_DIRS,
    lang: LYNX_LANG, ext: ".lnx",
    describe: "QUARRY QUELL - complete Lynx falling-trio match-3: 1P marathon with cascade chains + ramping levels (29->5 frames/row), a 6x12 well + slim HUD fit into 160x102, 4-direction 3+ clears with multiplied cascade scoring, in-session hi-score, MIKEY 4-voice music + SFX. The Lynx signature Suzy HARDWARE sprite scaling is woven in: the trio renders as scaling SCB sprites and every match fires a clear-pop scale flash (well gems swell >1.0x then ease back). One 8x8 gem art recoloured per-draw via the SCB penpal (1 art block, 3 colours); the well repaints cell-by-cell each frame (no hardware tilemap). 1P only (ComLynx needs a 2nd Lynx); no save (handy exposes no SAVE_RAM - probed; cart EEPROM is the real path).",
    players: "1 (handheld - ComLynx multiplayer needs a second physical Lynx)",
    sram: "none - probe: regionSize(save_ram)=0, retro_get_memory(SAVE_RAM)=NULL; cart EEPROM named in-file as the real path",
    mechanics: ["falling-trio match-3", "4-direction 3+ clears", "gravity + cascade chains (multiplied score)", "ramping levels", "session hi-score", "title/play/game-over state machine"],
    techniques: [
      "Suzy hardware sprite scaling (SCB clear-pop flash on every match)",
      "one art block, 3 colours via SCB penpal recolour",
      "cell-by-cell well repaint (no hardware tilemap)",
      "canonical TGI full-redraw loop (tgi_busy -> draw -> updatedisplay)",
      "vblank-deferred MIKEY voice writes",
    ],
  },
  sports: {
    main: "templates/sports.c", runtime: LYNX_RUNTIME, runtimeDirs: LYNX_VENDOR_DIRS,
    lang: LYNX_LANG, ext: ".lnx",
    describe: "PULSE PARRY - complete Lynx versus court game fit to 160x102: 1P vs a beatable chase-AI CPU (deflect at the paddle edge to out-angle it), first-to-5 -> result screen, a PRNG +/-1 rally spin so an idle match provably ENDS, in-session win-streak record, MIKEY 4-voice music + SFX. The Lynx signature Suzy HARDWARE sprite scaling is woven in two ways: the ball is a scaling SCB sprite whose HSIZE/VSIZE tracks its speed (fast volleys loom larger), and the result screen pops the winner glyph to ~2.0x then eases back. 1P only (ComLynx needs a second physical Lynx); no save (handy exposes no SAVE_RAM - probed; cart EEPROM is the real path).",
    players: "1 (handheld - ComLynx multiplayer needs a second physical Lynx)",
    sram: "none - probe: regionSize(save_ram)=0, retro_get_memory(SAVE_RAM)=NULL; in-session win-streak; cart EEPROM named in-file as the real path",
    mechanics: ["paddle vs ball court play", "edge-deflection angle", "beatable chase-AI CPU", "first-to-5 match flow + result screen", "PRNG rally spin (no limit cycle)", "in-session win-streak record"],
    techniques: [
      "Suzy hardware sprite scaling (ball scales with speed + result-screen pop)",
      "raw SCB authoring via tgi_ioctl(0)",
      "canonical TGI full-redraw loop (tgi_busy -> draw -> updatedisplay)",
      "xorshift16 PRNG to break deterministic-rally limit cycles",
      "vblank-deferred MIKEY voice writes",
    ],
  },
  racing: {
    main: "templates/racing.c", runtime: LYNX_RUNTIME, runtimeDirs: LYNX_VENDOR_DIRS,
    lang: LYNX_LANG, ext: ".lnx",
    describe: "DEPTH DODGE - complete Lynx top-down vertical road racer fit to 160x102: title shell with an approaching-car attract, 1P endless run with LEFT/RIGHT lane steering + UP/DOWN speed control (1-5), 3 lives, best-distance record, MIKEY 4-voice music + SFX. The Lynx signature Suzy HARDWARE sprite scaling is the CORE mechanic - obstacle cars enter tiny at the horizon and SWELL toward you as they approach (HSIZE/VSIZE recomputed per frame from screen-Y, the hitbox tracking the live hardware scale), an arcade-racer pseudo-3D depth built from real sprite scaling, NOT Mode-7. Result screen pops the glyph to ~2.0x then eases back. The road has no hardware tilemap/scroll: the full-redraw loop repaints it each frame and the lane-dash phase animation IS the scroll. 1P only (ComLynx needs a second physical Lynx); no save (handy exposes no SAVE_RAM - probed; cart EEPROM is the real path).",
    players: "1 (handheld - ComLynx multiplayer needs a second physical Lynx)",
    sram: "none - probe: regionSize(save_ram)=0, retro_get_memory(SAVE_RAM)=NULL; in-session best distance; cart EEPROM named in-file as the real path",
    mechanics: ["3-lane top-down racing", "lane steering + speed control (1-5)", "depth-scaled approaching obstacles (hitbox = hardware sprite size)", "distance scoring", "3 crashes end the run", "in-session best-distance record", "attract-mode demo"],
    techniques: [
      "Suzy hardware sprite scaling for pseudo-3D depth (SCB HSIZE/VSIZE 8.8, per-frame rescale from screen-Y)",
      "raw SCB authoring (literal 4bpp data, penpal recolour) via tgi_ioctl(0)",
      "phase-animated road scroll (no hardware tilemap/scroll - redraw + dash phase per frame)",
      "canonical TGI full-redraw loop (tgi_busy wait -> draw -> updatedisplay)",
      "vblank-deferred MIKEY voice writes",
    ],
  },
};

// Game Boy Advance C tier-1 via arm-none-eabi-gcc + EITHER
// libtonc (default, Tonc-tutorial-aligned) OR libgba (devkitPro
// official). Same self-containment policy as Genesis SGDK - the
// entire runtime bundle gets copied INTO the user's project so they
// can rebuild on any machine with devkitARM installed.
//
// Why libtonc is the default: the Tonc tutorial at gbadev.net/tonc is
// THE GBA C corpus the LLM has been trained on. Agent-generated code
// matches Tonc idioms naturally (tte_write, tonccpy, OBJ_ATTR, etc.).
// libgba stays available via `runtime:"libgba"` or `template:"gba_hello"`.
//
// One caveat shared by both runtimes: the libsysbase-backed iprintf
// bridge (tte_iohook in libtonc, console.c in libgba) is NOT bundled.
// Use tte_printf directly with libtonc - that's the Tonc-tutorial
// pattern and works without the libsysbase header chain.
const GBA_LIBTONC_RUNTIME = [
  // libtonc itself is compiled from source by the build (its source is vendored
  // via GBA_LIBTONC_RUNTIME_DIRS), so no prebuilt libtonc.a is copied in.
  { src: "lib/libtonc/gba_crt0.s",   dst: "gba_crt0.s" },
  { src: "lib/libtonc/gba_cart.ld",  dst: "gba_cart.ld" },
  { src: "lib/libtonc/crti.o",       dst: "crti.o" },
  { src: "lib/libtonc/crtn.o",       dst: "crtn.o" },
  { src: "lib/libtonc/crtbegin.o",   dst: "crtbegin.o" },
  { src: "lib/libtonc/crtend.o",     dst: "crtend.o" },
  // Minimal sfx wrapper around the GBA's DMG-compatible APU. Matches
  // the NES/GB scaffold sound shape - sfx_init + sfx_tone + sfx_noise.
  { src: "lib/c/gba_sfx.h",          dst: "gba_sfx.h" },
  { src: "lib/c/gba_sfx.c",          dst: "gba_sfx.c" },
];
const GBA_LIBTONC_RUNTIME_DIRS = [
  { src: "lib/libtonc/include",    dst: "include" },
  { src: "lib/libgba/sysinclude",  dst: "sysinclude" },   // shared with libgba
  // ship the FULL libtonc source tree INTO the project so the
  // agent can grep/read every implementation (TTE, OAM helpers, IRQ
  // setup, etc.) instead of stabbing in the dark against libtonc.a.
  // The 1500-frame Lynx wedge took 5 rounds partly because cc65 TGI
  // source wasn't in the project tree. Don't repeat that for libtonc.
  { src: "lib/libtonc/src",        dst: "vendor/libtonc/src" },
  { src: "lib/maxmod",             dst: "vendor/maxmod" },
];
const GBA_LIBGBA_RUNTIME = [
  // libgba is compiled from source by the build (source vendored via
  // GBA_LIBGBA_RUNTIME_DIRS); no prebuilt libgba.a copied in.
  { src: "lib/libgba/gba_crt0.s",   dst: "gba_crt0.s" },
  { src: "lib/libgba/gba_cart.ld",  dst: "gba_cart.ld" },
  { src: "lib/libgba/crti.o",       dst: "crti.o" },
  { src: "lib/libgba/crtn.o",       dst: "crtn.o" },
  { src: "lib/libgba/crtbegin.o",   dst: "crtbegin.o" },
  { src: "lib/libgba/crtend.o",     dst: "crtend.o" },
];
const GBA_LIBGBA_RUNTIME_DIRS = [
  { src: "lib/libgba/include",    dst: "include" },
  { src: "lib/libgba/sysinclude", dst: "sysinclude" },
  // ship full libgba source so the agent can grep irqInit /
  // irqSet / VBlankIntrWait / GBA register defines directly.
  { src: "lib/libgba/src",        dst: "vendor/libgba/src" },
];
const GBA_TONC_LANG  = "C (arm-none-eabi-gcc + libtonc)";
const GBA_LIBGBA_LANG = "C (arm-none-eabi-gcc + libgba)";

TEMPLATES.gba = {
  // Tonc is the default - first key + canonical for new projects.
  tonc_hello: {
    main: "templates/tonc_hello.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: GBA_LIBTONC_RUNTIME,
    runtimeDirs: GBA_LIBTONC_RUNTIME_DIRS,
    lang: GBA_TONC_LANG,
    ext: ".gba",
    describe: "Idiomatic Tonc-tutorial GBA C starter. #include <tonc.h>, MODE_0 scrolling stars on BG0, TTE text on BG1, custom OBJ lettering and playable notes. Matches what every published GBA C tutorial at gbadev.net teaches. libtonc is compiled from its vendored source by the build (a fast prebuilt seed by default; pass rebuildSdk:true if you edit the SDK source) - the project gets the headers + gba_crt0 + linker script. Build with build({output:'run', platform:'gba', language:'c'}) - defaults to runtime:'libtonc'.",
  },
  tonc_hello_sprite: {
    main: "templates/tonc_hello_sprite.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: GBA_LIBTONC_RUNTIME,
    runtimeDirs: GBA_LIBTONC_RUNTIME_DIRS,
    lang: GBA_TONC_LANG,
    ext: ".gba",
    describe: "One 8x8 sprite driven by the d-pad. Canonical Tonc sprite-chapter pattern: OBJ_ATTR shadow buffer + oam_copy DMA flush + key_poll/key_held input + 4bpp sprite tile + sprite palette setup. Forks well to multi-sprite scaffolds.",
  },
  shmup: {
    main: "templates/shmup.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: GBA_LIBTONC_RUNTIME,
    runtimeDirs: GBA_LIBTONC_RUNTIME_DIRS,
    lang: GBA_TONC_LANG,
    ext: ".gba",
    describe: "GYRE GUNNER - vertical shooter built around the GBA's affine hardware: a rotating, zoom-pulsing vortex backdrop (affine BG2, Mode 1, the 8.8 matrix + reference-point pivot taught register-by-register) and a spinning, scale-pulsing 32x32 boss (OAM affine slot 0, double-size flag). Waves gate the boss fight; hi-score persists in cartridge SRAM ('SRAM_V' marker, byte-wide bus discipline), verified across power cycles. 1P (handheld - link-cable 2P not emulatable single-instance).",
    players: "1 (handheld; link-cable 2P not emulatable single-instance)",
    sram: "cartridge SRAM at 0x0E000000 ('SRAM_V' ROM marker for save-type detection; magic+checksum record), verified across hardReset",
    mechanics: ["projectile pools", "wave spawner", "AABB collision", "affine boss with HP + sine strafe + minions", "SRAM-persistent hi-score", "title/play/game-over state machine"],
    techniques: [
      "affine background (BG2PA-PD 8.8 matrix + BG2X/Y centered pivot, Mode 1)",
      "affine sprite (OAM affine slots, double-size flag)",
      "8bpp BG tiles + 1-byte affine map via VRAM-safe staging",
      "TTE palbank-15 coexistence (8bpp palette footgun)",
      "PSG music loop + SFX channel discipline",
      "lu_sin/lu_cos fixed-point math",
    ],
  },
  platformer: {
    main: "templates/platformer.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: GBA_LIBTONC_RUNTIME,
    runtimeDirs: GBA_LIBTONC_RUNTIME_DIRS,
    lang: GBA_TONC_LANG,
    ext: ".gba",
    describe: "GEAR GROTTO - complete GBA side-scrolling platformer: press-start title with battery-persistent cartridge-SRAM hi-score ('SRAM_V' marker, byte-wide bus, magic+checksum, verified across power cycles), gravity + Q.4 sub-pixel jump physics, one-way platforms, lethal pits, coins + distance scoring, DMA/PSG music + SFX. The GBA signature is an AFFINE OBJ hazard - a spinning, scale-pulsing 32x32 gear (OAM affine slot 0, double-size, 8.8 matrix taught register-by-register). The scrolling tile level is a Mode-0 64x32 BG that wraps in hardware at 512 px (cam & 511 / col & 63) for a seamlessly looping endless run under a fixed TTE HUD. 1P by design - link-cable 2P can't be emulated single-instance (noted in-file).",
    players: "1 (handheld - link-cable 2P not emulatable single-instance)",
    sram: "cartridge SRAM hi-score at 0x0E000000 ('SRAM_V' marker, byte-wide bus, magic+checksum; survives power cycles)",
    mechanics: ["gravity-jump physics (Q.4 fixed point)", "one-way platform collision via column map", "endless one-way runner camera", "lethal pits", "coin pickup + distance scoring", "spinning affine gear hazard"],
    techniques: [
      "OAM affine sprite (slot 0, double-size, 8.8 matrix)",
      "hardware-wrapping 64x32 BG as a seamless looping world (cam & 511)",
      "world-anchored sprite objects recycled ahead of the camera",
      "cartridge SRAM hi-score (SRAM_V marker + byte-wide bus)",
      "TTE HUD on a fixed second BG",
    ],
  },
  puzzle: {
    main: "templates/puzzle.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: GBA_LIBTONC_RUNTIME,
    runtimeDirs: GBA_LIBTONC_RUNTIME_DIRS,
    lang: GBA_TONC_LANG,
    ext: ".gba",
    describe: "FACET FALL - complete GBA falling-jewel match-3: press-start title, 1P marathon (handheld - link-cable 2P not emulatable single-instance), falling-trio with 4-direction clears, cascade chains, levels that speed the fall, vivid faceted jewels (15-bit palette, one shape remapped to 3 colour slices), DMA/PSG music + SFX, persistent cartridge-SRAM hi-score ('SRAM_V' marker, byte-wide bus, magic+checksum, verified across power cycles). Teaches the BG0-tilemap well + the no-vblank-queue-famine repaint contrast vs the NES.",
    players: "1 (handheld - link-cable 2P not emulatable single-instance)",
    sram: "cartridge SRAM hi-score at 0x0E000000 ('SRAM_V' marker, byte-wide bus, magic+checksum; survives power cycles)",
    mechanics: ["falling-trio control", "match-3 in 4 directions", "cascade chains with multipliers", "levels that speed the fall", "battery hi-score"],
    techniques: [
      "BG0 tilemap board (faceted jewels via 15-bit palette slices)",
      "full-tilemap repaint (no vblank queue needed - GBA bandwidth)",
      "cartridge SRAM hi-score (SRAM_V marker + byte-wide bus)",
      "libtonc key_hit/key_held edge input",
      "headless decode from VRAM/OAM/save_ram (GBA C globals not host-readable)",
    ],
  },
  sports: {
    main: "templates/sports.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: GBA_LIBTONC_RUNTIME,
    runtimeDirs: GBA_LIBTONC_RUNTIME_DIRS,
    lang: GBA_TONC_LANG,
    ext: ".gba",
    describe: "RALLY ROVER - complete GBA versus court game (paddle-and-ball lineage): press-start title, 1P vs a beatable CPU (chases at a third your speed with a dead-zone - steep edge-deflections beat it), first-to-5 match flow into a result screen, a PRNG +/-1 rally spin so an idle match provably ENDS (the deterministic-versus footgun, taught in-file), DMA/PSG music + SFX, vivid 15-bit court (blue vs red teams via OBJ palbank, white net/rails/ball). Persistent RECORD = longest win streak vs the CPU in cartridge SRAM ('SRAM_V' marker, byte-wide bus, magic+checksum, verified across power cycles). KEY IDIOM: the score is surfaced onto hardware as BG score-pip tiles so headless verification reads it from VRAM (GBA C globals are not host-readable). 1P by design - link-cable 2P not emulatable single-instance (noted in-file).",
    players: "1 (handheld - link-cable 2P not emulatable single-instance)",
    sram: "cartridge SRAM record at 0x0E000000 - longest CPU-mode win streak ('SRAM_V' marker, byte-wide bus, magic+checksum; survives power cycles)",
    mechanics: ["versus match flow (first-to-5, result screen)", "beatable CPU opponent (speed-capped ball chase with dead zone)", "edge-hit ball deflection with PRNG spin", "serve pause + alternating serve angle", "battery win-streak record"],
    techniques: [
      "BG0 score-pip HUD (score surfaced to VRAM for headless decode)",
      "one paddle tile, two team colours via OBJ palbank",
      "xorshift16 PRNG spin to break deterministic-rally limit cycles",
      "cartridge SRAM record (SRAM_V marker + byte-wide bus)",
      "TTE HUD/labels on a fixed second BG",
      "headless decode from OAM/VRAM/save_ram (GBA C globals not host-readable)",
    ],
  },
  racing: {
    main: "templates/racing.c",
    extraSources: [{ src: "templates/arcade.h", dst: "arcade.h" }],
    runtime: GBA_LIBTONC_RUNTIME,
    runtimeDirs: GBA_LIBTONC_RUNTIME_DIRS,
    lang: GBA_TONC_LANG,
    ext: ".gba",
    describe: "VERGE PILOT - complete GBA top-down road racer: press-start title, 1P endless race (handheld - link-cable 2P not emulatable single-instance, noted in-file), lane steering + A/B throttle, traffic dodging with crash/lives, vivid 15-bit colour, DMA/PSG music + SFX, persistent best distance in cartridge SRAM ('SRAM_V' marker, byte-wide bus, magic+checksum, verified across power cycles). The GBA signature is an AFFINE BG2 ROAD (Mode 1, the console's Mode-7 trick) that recedes/scrolls, scales with speed, and banks as you steer - the 8.8 matrix taught register-by-register (a single-matrix demo; a full per-scanline perspective floor is noted as the heavier next step).",
    players: "1 (handheld - link-cable 2P not emulatable single-instance)",
    sram: "cartridge SRAM best distance at 0x0E000000 ('SRAM_V' marker, byte-wide bus, magic+checksum; survives power cycles)",
    mechanics: ["lane steering", "A/B throttle", "traffic dodging", "crash + lives", "best-distance persistence"],
    techniques: [
      "affine BG2 road (Mode 1, 8.8 matrix: recede + scale-with-speed + bank)",
      "cartridge SRAM best-distance (SRAM_V marker + byte-wide bus)",
      "OBJ car steering across lanes",
      "DMA/PSG music + SFX",
      "headless decode from OAM/VRAM/save_ram (GBA C globals not host-readable)",
    ],
  },
  // Opt-in libgba path for users who prefer the devkitPro SDK or are
  // porting an existing libgba codebase.
  gba_hello: {
    main: "templates/gba_hello.c",
    runtime: GBA_LIBGBA_RUNTIME,
    runtimeDirs: GBA_LIBGBA_RUNTIME_DIRS,
    lang: GBA_LIBGBA_LANG,
    ext: ".gba",
    describe: "Alternate GBA C starter using devkitPro's libgba SDK. MODE_3 framebuffer, sunset skyline, D-pad flight and PSG music. Pass runtime:'libgba' to build({output:'run'}) - or just use the Tonc path (gba_hello_tonc) which is better aligned with what published tutorials teach.",
  },
  // maxmod music demo. Ships a hand-authored CC0 chiptune.xm +
  // its pre-built soundbank.bin. build({output:'run'}) must be called with
  // `maxmod: true` AND binaryIncludes:{ "soundbank.bin": <bytes> } -
  // the buildGbaC layer auto-emits a `.incbin "soundbank.bin"` asm
  // stub exposing the soundbank under the global symbol soundbank_bin.
  // The .xm source ships alongside so users can regenerate the
  // soundbank with mmutil after editing the tune.
  maxmod_demo: {
    main: "templates/maxmod_demo.c",
    runtime: [
      ...GBA_LIBTONC_RUNTIME,
      // maxmod compiled from source by the build - no prebuilt libmm.a.
      { src: "lib/maxmod/music/chiptune.xm",             dst: "chiptune.xm" },
      { src: "lib/maxmod/music/chiptune_soundbank.bin",  dst: "soundbank.bin" },
      { src: "lib/maxmod/music/chiptune_soundbank.h",    dst: "soundbank.h" },
      { src: "lib/maxmod/music/make_chiptune_xm.js",     dst: "make_chiptune_xm.js" },
      { src: "lib/maxmod/LICENSE-MAXMOD",                dst: "LICENSE-MAXMOD" },
    ],
    runtimeDirs: [
      ...GBA_LIBTONC_RUNTIME_DIRS,
      // Adds maxmod.h + mm_types.h next to the libtonc headers.
      { src: "lib/maxmod/include",  dst: "include" },
    ],
    lang: GBA_TONC_LANG,
    ext: ".gba",
    maxmod: true,
    binaryIncludes: ["soundbank.bin"],
    describe: "Maxmod music demo (Tonc + libmm). Plays a CC0 chiptune.xm soundbank via mmInitDefault + mmStart + mmFrame, with START toggling pause. Pass `maxmod:true` AND `binaryIncludes:{\"soundbank.bin\": <bytes>}` to build({output:'run'}). The .xm source + generator script + pre-built soundbank.bin all ship in the project - edit and re-run mmutil to swap the tune.",
  },
};

// Atari 2600 promoted to multi-template platform. The 2600 has no
// C compiler (asm only via dasm) and the genre-shmup/platformer/puzzle
// scaffolds from other platforms don't map cleanly - its hardware
// forces "race the beam" rendering. Three templates here that ARE
// idiomatic 2600:
//   default        - single sprite, blue background, joystick movement
//   paddle         - paddle-and-ball: two paddles + ball + walls
//   single_screen  - dodge-the-falling-pixels using P0 + M0
//   music_demo     - two-voice TIA chiptune
//   gallery_shooter - gallery shooter via P0 cannon + P1/NUSIZ1 invaders + M0 shot
TEMPLATES.atari2600 = {
  default: {
    main: "templates/default.asm",
    runtime: [],
    lang: "6507 assembly (dasm)",
    ext: ".a26",
    describe: "Steer a sprite across a layered gradient. Fire plays a short tone. Shows VSYNC, VBLANK, visible scanlines and overscan.",
  },
  paddle: {
    main: "templates/paddle.asm",
    runtime: [],
    lang: "6507 assembly (dasm)",
    ext: ".a26",
    describe: "Face a CPU opponent with joystick-controlled P0, P1 and a TIA ball. Demonstrates positioning, paddle contact and sound effects.",
  },
  single_screen: {
    main: "templates/single_screen.asm",
    runtime: [],
    lang: "6507 assembly (dasm)",
    ext: ".a26",
    describe: "Dodge the falling rock with the joystick. A TIA missile/player collision resets the survival streak. Shows hardware positioning and sound effects.",
  },
  music_demo: {
    main: "templates/music_demo.asm",
    runtime: [],
    lang: "6507 assembly (dasm)",
    ext: ".a26",
    describe: "Two TIA voices play a 32-note lead against a 16-note bass. The mirrored meter changes color on bass notes. Edit the pitch and duration pairs in the assembly source.",
  },
  gallery_shooter: {
    main: "templates/gallery_shooter.asm",
    runtime: [],
    lang: "6507 assembly (dasm)",
    ext: ".a26",
    describe: "Gallery-shooter (marching-formation) done with the RIGHT TIA objects, not playfield 'barcode' bars: P0 = double-width cannon, P1 + NUSIZ1=%011 = a row of THREE hardware-replicated invaders (one GRP1 write draws all three), M0 = the player shot. Aliens march left/right and drop a step at the edges; fire with the joystick button. The 2600-idiomatic way to do this genre - extend by reusing P1 lower for shields or adding M1 as an alien bomb. Verified: marches + renders cannon/aliens/shot.",
  },
  // ── Genre games (all five, complete to the contract) ───────────────
  // shmup + sports are the console's native idioms (gallery shooter /
  // paddle-and-ball); racing (top-down) and platformer (single-screen) are
  // period-correct fits. puzzle is a MEMORY MATCH-PAIRS game (TILE TWINS),
  // NOT match-3: a 6x12 multi-colour falling-block grid is not renderable
  // on a tilemap-less, one-COLUPF-per-line TIA - but a static, turn-based
  // match-pairs board drawn as full-width COLUPF bands IS a clean fit and
  // is a real puzzle. Genre id == template key (fork maps 1:1).
  shmup: {
    main: "templates/shmup.asm",
    runtime: [],
    lang: "6507 assembly (dasm)",
    ext: ".a26",
    describe: "FLAK FRENZY - Steer left or right and hold fire. Two ranks of three ships close ranks on each hit and advance faster each wave. Demonstrates NUSIZ copies, hardware collisions, buffered scanline graphics, TIA music and a session high score.",
    players: "1 (gallery-shooter kernel budget; 2P alternating turns left as a fork)",
    sram: "none - no persistent storage on real 2600 hardware; hi-score is in-session only",
    mechanics: ["player ship + shot", "NUSIZ-replicated invader formation", "TIA hardware-collision hit detection", "formation march + score", "session hi-score", "title/play/game-over state machine"],
    techniques: [
      "drawn asymmetric-playfield title banner (no text mode)",
      "P1 + NUSIZ replication (one write draws the row)",
      "SBC-#15 RESP/HMOVE fine positioning",
      "SWCHA per-check re-read discipline",
      "RIOT-timer frame pacing",
      "score-mode dual-color HUD + multi-voice TIA music/SFX",
    ],
  },
  sports: {
    main: "templates/sports.asm",
    runtime: [],
    lang: "6507 assembly (dasm)",
    ext: ".a26",
    describe: "RAPID RALLY - Play against the CPU or another player. Hold fire on contact for a power return. Includes rally records, score-mode digits, two-line rendering and TIA music.",
    players: "1-2 (1P vs AI / 2P simultaneous versus)",
    sram: "none - the 2600 has no persistent storage on real hardware; hi-score is in-session only",
    mechanics: ["paddle versus (1P AI / 2P)", "rally counter", "score-to-limit match flow", "auto title return", "session hi-score"],
    techniques: [
      "2-line kernel (racing the beam)",
      "RESP0/RESP1/RESBL coarse+HMxx fine positioning",
      "SWCHA per-check re-read (both sticks, one register)",
      "score-mode dual-color HUD",
      "TIA sound effects + title jingle",
    ],
  },
  racing: {
    main: "templates/racing.asm",
    runtime: [],
    lang: "6507 assembly (dasm)",
    ext: ".a26",
    describe: "SWERVE STREAK - Steer between rivals and hazards. Hold fire for a faster pass and more distance points. Includes a scrolling dash pattern, mirrored rails, collision latches, TIA music and a session distance record.",
    players: "1 (road kernel budget; 2P best-distance alternating runs left as a fork)",
    sram: "none - no persistent storage on real 2600 hardware; best distance is in-session only",
    mechanics: ["lane weaving", "descending traffic dodging", "TIA hardware-collision crash", "distance scoring + speed ramp", "session hi-score", "title/play/game-over state machine"],
    techniques: [
      "reflected-playfield road (PF0 rails + PF2 dash)",
      "dashed centre line scroll-phase (fake forward motion, no hw scroll)",
      "descending traffic objects (P1/M0)",
      "drawn asymmetric-playfield title banner",
      "SBC-#15 RESP/HMOVE positioning + SWCHA re-read discipline",
      "score-mode dual-color HUD + multi-voice TIA music/SFX",
    ],
  },
  platformer: {
    main: "templates/platformer.asm",
    runtime: [],
    lang: "6507 assembly (dasm)",
    ext: ".a26",
    describe: "PERCH PATROL - Catch a bouncing coin and avoid the patrolling spike. Jump with fire or up, then release early for a short hop. Uses a mirrored playfield, a two-line kernel, per-ledge collision, TIA music and session high scores.",
    players: "1 (single-screen kernel budget; an enemy/second hero is left as a fork)",
    sram: "none - no persistent storage on real 2600 hardware; hi-score is in-session only",
    mechanics: ["gravity + jump arc", "land-on-ledge collision in CODE (PF LEVEL table)", "coin pickup (BL) + spike dodge (M0) via TIA collision", "score + session hi-score", "title/play/game-over state machine"],
    techniques: [
      "per-row playfield LEVEL table as the level (code + picture share it)",
      "reflect-mode symmetric arena (author the left half only)",
      "drawn asymmetric-playfield title banner (no text mode)",
      "SBC-#15 RESP/HMOVE fine positioning + SWCHA re-read discipline",
      "RIOT-timer frame pacing",
      "score-mode dual-color HUD + multi-voice TIA music/SFX",
    ],
  },
  puzzle: {
    main: "templates/puzzle.asm",
    runtime: [],
    lang: "6507 assembly (dasm)",
    ext: ".a26",
    describe: "TILE TWINS - Match four pairs in as few flips as possible. The up/down cursor wraps between ends of the board. Fire reveals a tile. Includes a shuffled board, cached band colors, TIA music and a session best.",
    players: "1 (turn-based memory puzzle; alternating-2P fewest-flips is left as a fork)",
    sram: "none - no persistent storage on real 2600 hardware; best is in-session only",
    mechanics: ["8-tile / 4-pair memory board", "cursor move + flip", "match-clear + mismatch flip-back", "Fisher-Yates board shuffle", "move counter + session best", "title/play/win state machine"],
    techniques: [
      "playfield BANDS as tiles (per-band COLUPF = per-tile color)",
      "separator-bar cursor highlight (lit gap line on the selected band)",
      "8-bit LFSR + Fisher-Yates shuffle",
      "drawn asymmetric-playfield title banner (no text mode)",
      "SWCHA active-low direction edge-detect (Up=bit4 Down=bit5)",
      "score-mode dual-color HUD + multi-voice TIA music/SFX",
    ],
  },
};

// Atari 7800 promoted to multi-template platform. Each template is
// a standalone .c file under examples/atari7800/templates/. The 7800's
// MARIA architecture (display lists, no traditional tilemap) makes the
// scaffolds work differently from the NES - see the comments in each
// template for the per-object-DL vs framebuffer trade-off.
// TIA sound wrapper for 7800 scaffolds. 2 voices (no noise channel
// per se - but distortion mode 8 = white noise). See atari7800_sfx.h.
const ATARI7800_SFX_RUNTIME = [
  { src: "lib/c/atari7800_sfx.h", dst: "atari7800_sfx.h" },
  { src: "lib/c/atari7800_sfx.c", dst: "atari7800_sfx.c" },
];
// TIA 2-voice music driver - separate runtime since music_demo
// pulls in the song-player tables (atari7800_music.*) instead of the
// one-shot sfx wrapper. Other scaffolds still use ATARI7800_SFX_RUNTIME.
const ATARI7800_MUSIC_RUNTIME = [
  { src: "lib/c/atari7800_music.h", dst: "atari7800_music.h" },
  { src: "lib/c/atari7800_music.c", dst: "atari7800_music.c" },
];

TEMPLATES.atari7800 = {
  default: {
    main: "templates/default.c",
    runtime: ATARI7800_SFX_RUNTIME,
    lang: "C (cc65)",
    ext: ".a78",
    describe: "A moving MARIA sprite and neon bands. Change horizontal position by editing the display-list X bytes while leaving the DLL intact.",
  },
  hello_sprite: {
    main: "templates/hello_sprite.c",
    runtime: ATARI7800_SFX_RUNTIME,
    lang: "C (cc65)",
    ext: ".a78",
    describe: "Steer a sprite with joystick port A. Edit display-list X bytes for horizontal movement and move row pointers in the DLL for vertical movement. Includes TIA tones.",
  },
  shmup: {
    main: "templates/shmup.c",
    runtime: ATARI7800_SFX_RUNTIME,
    lang: "C (cc65)",
    ext: ".a78",
    describe: "COMET FLURRY - dense-field meteor shooter built on MARIA's signature object quantity: 24 meteors + 2 ships + 4 shots = 30 independent display-list objects, beyond what the 2600 or stock NES can draw. 1P and 2P simultaneous co-op (shared life pool), score-scaled difficulty, two-voice TIA music with SFX voice-stealing, session hi-score (note: the bundled prosystem core has no High Score Cart support - comments wire the real HSC path for a future core round).",
    players: "1-2 (simultaneous co-op; port-1 fire starts it)",
    sram: "none - 7800 persistence is the High Score Cart, unimplemented in the bundled core (SAVE_RAM size 0); in-session hi-score with the HSC path documented",
    mechanics: ["dense-swarm dodging", "twin-ship co-op (shared life pool)", "shot/meteor scoring (fast rocks pay more)", "score-scaled difficulty", "spawn-shield shimmer invulnerability", "session hi-score"],
    techniques: [
      "per-scanline display-list pool (120 one-line zones, 3-objects-per-line DMA budget)",
      "DLL zone repointing under DMA-off for state transitions",
      "RAM-canvas text via wide DL entries (no text mode)",
      "#pragma optimize(on) as the cc65 frame budget",
      "two-voice TIA music with SFX voice arbitration",
      "SWCHA nibble-order input idiom",
    ],
  },
  platformer: {
    main: "templates/platformer.c",
    runtime: ATARI7800_SFX_RUNTIME,
    lang: "C (cc65)",
    ext: ".a78",
    describe: "STRATA STRIDE - complete Atari 7800 single-screen platformer built on MARIA's signature object quantity: a multi-tier arena (long floor + lethal pit + three one-way slabs) of ledges, coins and spikes all drawn as display-list objects - more than a 2600 draws. Title/1P/2P-alternating-turns shell (P2 on joystick port 1, per-player score + lives), gravity + sub-pixel jump physics, coins with an all-collected bonus, two-voice TIA music with SFX voice-stealing, session hi-score. CAVEATS: MARIA has no hardware scroll so the arena is fixed single-screen; the bundled prosystem core has no High Score Cart, so hi-score is in-session only (the real HSC path is documented in-file).",
    players: "1-2 (alternating turns; port-1 fire selects 2P, per-player score + lives)",
    sram: "none - 7800 persistence is the High Score Cart, unimplemented in the bundled core (SAVE_RAM size 0); in-session hi-score with the HSC path documented",
    mechanics: ["gravity + sub-pixel jump", "one-way ledges", "lethal pit + spikes", "coin + all-collected-bonus scoring", "2P alternating turns (per-player score/lives)", "session hi-score", "title/play/game-over state machine"],
    techniques: [
      "per-scanline display-list pool (120 one-line zones, 3-objects-per-line DMA budget)",
      "ledges-as-objects (no tilemap / no hardware scroll)",
      "DLL zone repointing under DMA-off for state transitions",
      "RAM-canvas text via wide DL entries (no text mode)",
      "#pragma optimize(on) as the cc65 frame budget",
      "two-voice TIA music with SFX voice arbitration",
      "SWCHA nibble-order input idiom (both ports for 2P)",
    ],
  },
  puzzle: {
    main: "templates/puzzle.c",
    runtime: ATARI7800_SFX_RUNTIME,
    lang: "C (cc65)",
    ext: ".a78",
    describe: "PIVOT PURGE - complete Atari 7800 falling-trio match-3: title/1P-marathon/2P-simultaneous-versus shell, 4-direction clears, cascade chains with multipliers, levels (1P speed-up), 2P split-board versus with capped garbage attacks (P1 port 0 / P2 port 1, both wells falling at once), two-voice TIA music with SFX voice-stealing, session hi-score. KEY MARIA IDIOM: a puzzle well is MARIA's worst case (6 cells = 6 objects on the same 8 scanlines, double the ~3/line DMA budget), so each well row is composited into a 14-byte RAM canvas and drawn as ONE wide 5-byte object per scanline - which is what lets TWO wells fit for 2P. Well DLs rebuilt on board-change, the trio overlaid per frame (naive per-frame re-emit overran 60Hz ~19x). CAVEATS: no hardware tilemap; prosystem has no HSC, so hi-score is in-session only (HSC path documented in-file). #pragma optimize(on) is load-bearing.",
    players: "1-2 (2P simultaneous split-board versus; P1 port 0 / P2 port 1)",
    sram: "none - prosystem has no High Score Cart (SAVE_RAM size 0); in-session hi-score with the HSC path documented",
    mechanics: ["falling-trio match-3", "4-direction clears", "cascade chains (multiplied score)", "levels (1P speed-up)", "2P simultaneous versus split board", "garbage-row attacks", "session hi-score"],
    techniques: [
      "one-wide-object-per-well-row (frame baked into the RAM canvas, trio overlaid)",
      "REBUILD-vs-PATCH (well DLs built on board-change, trio per frame)",
      "per-scanline display-list pool + RAM3 line pushing for RAM fit",
      "#pragma optimize(on) as the cc65 frame budget",
      "two-voice TIA music with SFX voice arbitration",
      "SWCHA nibble-order input (both ports for 2P)",
    ],
  },
  sports: {
    main: "templates/sports.c",
    runtime: ATARI7800_SFX_RUNTIME,
    lang: "C (cc65)",
    ext: ".a78",
    describe: "FLUX FENCE - complete Atari 7800 versus court game (paddle-and-ball lineage): title/1P-vs-beatable-CPU/2P-simultaneous-versus shell (P2 on joystick port 1), first-to-5 match flow with a result screen, PRNG rally spin so an idle match always ENDS, two-voice TIA music with SFX voice-stealing, in-session record (longest 1P-vs-CPU win streak). The two paddles, the ball, and the dashed centre net are all MARIA display-list objects emitted into the per-scanline pool - a court is the sparse/easy case of the same object budget the 7800 shmup spends on a swarm. CAVEATS: no hardware tilemap; prosystem has no HSC, so the record is in-session only (the HSC path is documented in-file). #pragma optimize(on) is load-bearing.",
    players: "1-2 (1P vs beatable CPU; 2P simultaneous versus, P1 port 0 / P2 port 1)",
    sram: "none - prosystem has no High Score Cart (SAVE_RAM size 0); in-session win-streak record with the HSC path documented",
    mechanics: ["1P vs beatable CPU", "2P simultaneous versus", "first-to-5 match -> result screen", "PRNG rally spin (idle match ends)", "angle-deflection paddle physics", "in-session win-streak record"],
    techniques: [
      "paddles/ball/net as per-scanline display-list objects",
      "per-scanline display-list pool (120 one-line zones, 3-objects-per-line DMA budget)",
      "DLL zone repointing under DMA-off for state transitions",
      "RAM-canvas text via wide DL entries (no text mode)",
      "#pragma optimize(on) as the cc65 frame budget",
      "two-voice TIA music with SFX voice arbitration",
      "SWCHA nibble-order input (both ports for 2P)",
    ],
  },
  racing: {
    main: "templates/racing.c",
    runtime: ATARI7800_SFX_RUNTIME,
    lang: "C (cc65)",
    ext: ".a78",
    describe: "PISTON PINCH - complete Atari 7800 top-down road racer built on MARIA's signature object quantity: a thick descending traffic stream (up to 10 cars) + player car(s), all display-list objects. Title/1P-race/2P-simultaneous-split-lane-versus shell (P2 on joystick port 1, P1 left two lanes / P2 right two), 1P speed control (UP/A gas, DOWN/B brake, speed 1-4) banking best DISTANCE, 3 crashes end the run; 2P shares one road, first to wreck out loses. Two-voice TIA music + SFX voice-stealing. KEY 7800 IDIOM: MARIA has NO scroll register, so vertical road motion is FAKED - the centre lane DASHES march downward (per-frame DLL phase repoint, no scroll) and traffic descends as objects. CAVEATS: prosystem has no High Score Cart, so best distance is in-session only (HSC path documented in-file). #pragma optimize(on) is load-bearing.",
    players: "1-2 (2P simultaneous split-lane versus; P1 port 0 / P2 port 1)",
    sram: "none - prosystem has no High Score Cart (SAVE_RAM size 0); in-session best distance with the HSC path documented",
    mechanics: ["top-down lane racing", "1P speed control (gas/brake)", "descending traffic dodging", "best-distance (in-session)", "2P simultaneous split-lane versus", "crash/lives rules", "title/play/game-over state machine"],
    techniques: [
      "marching-dash fake scroll (no MARIA scroll register)",
      "descending-traffic object stream (MARIA quantity signature)",
      "per-scanline display-list pool (cars-as-objects, <=3/line DMA budget)",
      "DLL zone repointing under DMA-off for state transitions",
      "RAM-canvas text via wide DL entries (no text mode)",
      "#pragma optimize(on) as the cc65 frame budget",
      "SWCHA nibble-order input (both ports for 2P)",
    ],
  },
  music_demo: {
    main: "templates/music_demo.c",
    runtime: ATARI7800_MUSIC_RUNTIME,
    lang: "C (cc65)",
    ext: ".a78",
    describe: "Two-voice TIA music with a pulsing MARIA banner. Fire toggles playback. Edit the melody and bass note tables in atari7800_music.c.",
  },
};

for (const plugin of plugins) {
  if (plugin.platform in TEMPLATES || plugin.platform in SIMPLE_STARTERS) throw new Error(`Reserved platform: ${plugin.platform}`);
  TEMPLATES[plugin.platform] = Object.fromEntries(Object.entries(plugin.templates).map(([id, t]) =>
    [id, { ...t, lang: t.language ?? plugin.language, ext: plugin.extension }]));
}

for (const [id, template] of Object.entries(foxTemplates)) TEMPLATES[id]["3d"] = template;

// Reuse each target's supported C runtime, including the installed DOS SDK.
// Keep the shared rules in the tools package so older SDKs can use them.
for (const platform of Object.keys(courts)) {
  const {runtime, runtimeDirs, crt0, linkerConfig, extraSources, lang, ext} = TEMPLATES[platform].shmup;
  TEMPLATES[platform].catch_game = {
    main:"main.c", orchard:true, runtime, runtimeDirs, crt0, linkerConfig, extraSources, lang, ext,
    describe:"Moon Harvest - catch golden fruit, dodge meteors and restart after losing three hearts. Edit game.h for speed, odds, lives, points and the opening pattern.",
    mechanics:["falling items","hazards","combo scoring","three lives","restart"],
    techniques:["shared C logic","native sprite art","seeded spawns"], players:"1",
  };
}

async function orchardSource(platform,file) {
  if (file==="art.h") return catchTiles(platform);
  const {readFile} = await import("node:fs/promises");
  return readFile(new URL("../starters/"+(file==="game.h" ? file : platform+".c"),import.meta.url),"utf8");
}

function pickRomExt(platform) {
  if (TEMPLATES[platform]) {
    // A template that declares its own extension is the authority (sync32
    // → .s32; the README/nextStep used to stamp `.bin` for it).
    const declared = Object.values(TEMPLATES[platform]).find((t) => t && t.ext)?.ext;
    if (declared) return declared;
    if (platform === "gbc") return ".gbc";
    if (platform === "gb")  return ".gb";
    if (platform === "nes") return ".nes";
    if (platform === "snes") return ".sfc";
    if (platform === "genesis") return ".bin";
    if (platform === "c64") return ".prg";
    if (platform === "sms") return ".sms";
    if (platform === "gg")  return ".gg";
    if (platform === "atari7800") return ".a78";
    if (platform === "atari2600") return ".a26";
    if (platform === "gba") return ".gba";
  }
  return SIMPLE_STARTERS[platform]?.ext ?? ".bin";
}

/**
 * Recursively copy every file in `srcDir` to `dstDir`, creating
 * subdirectories on demand. Each written file's project-relative path
 * is appended to `writtenFiles` (prefixed with `dstPrefix`, the
 * relative location under the project root where this subtree lives).
 *
 * Used by `runtimeDirs` template entries - currently the SGDK Genesis
 * template, which ships ~270 header files from src/platforms/genesis/
 * lib/sgdk/include into the user's project as include/.
 *
 * Header files are utf-8; everything else is read as raw bytes so
 * binary blobs (resource .pic / .pal data, archives) round-trip
 * unchanged.
 */
async function copyDirRecursive(fs, path, srcDir, dstDir, writtenFiles, dstPrefix) {
  await fs.mkdir(dstDir, { recursive: true });
  const entries = await fs.readdir(srcDir, { withFileTypes: true });
  for (const ent of entries) {
    const srcPath = path.join(srcDir, ent.name);
    const dstPath = path.join(dstDir, ent.name);
    const relPath = dstPrefix ? `${dstPrefix}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      await copyDirRecursive(fs, path, srcPath, dstPath, writtenFiles, relPath);
    } else if (ent.isFile()) {
      // Skip romdev-internal SDK build-cache artifacts - the .seed.a/.seed.hash
      // are how romdev's OWN build avoids recompiling the SDK; a user project
      // never builds the SDK itself, so shipping the prebuilt blob into the
      // project tree is just noise (and contradicts "everything here is source").
      if (/\.seed\.(a|hash)$/i.test(ent.name)) continue;
      const isText = /\.(h|c|s|asm|inc|ld|txt|md|cfg|json)$/i.test(ent.name);
      const contents = await fs.readFile(srcPath, isText ? "utf-8" : null);
      await fs.writeFile(dstPath, contents);
      writtenFiles.push(relPath);
    }
  }
}

/**
 * Programmatic equivalent of the createProject MCP tool. Lifted to a
 * standalone function so createGame can reuse it without going through
 * the SDK's tool-call surface.
 *
 * @param {{platform: string, name: string, path: string, title?: string,
 *   template?: string, overwrite?: boolean}} args
 * @returns {Promise<object>} the same JSON shape createProject's MCP
 *   handler returns: {path, platform, template, files, sourceFile,
 *   toolchain, nextStep}.
 */
export async function createProjectImpl({ platform, name, path: projPath, title, template, overwrite = false, withSnippets = false, verbose = false }) {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const { fileURLToPath } = await import("node:url");

  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const plugin = pluginFor(platform);
  const REPO_ROOT = plugin ? await ensureInstalled(plugin) : path.resolve(__dirname, "..", "..", "..");
  if (template === "3d" && Object.hasOwn(foxTemplates, platform)) {
    return forkFox(platform,projPath,title ?? name,REPO_ROOT,verbose);
  }
  // gbc gets its own tree now - color-aware scaffolds,
  // GBC-specific docs, distinct examples/gbc/templates/ + src/platforms/
  // gbc/lib/c/. Same Z80 + APU + most VRAM layout as GB, but BCPS/BCPD
  // palette setup and visibly colorful tile art make the difference.
  const EXAMPLES_DIR = path.join(REPO_ROOT, "examples", platform);
  // Most platforms keep their C-runtime lib tree under src/platforms/<p>/lib/,
  // so PLATFORM_LIB_DIR is that platform dir and templates reference `lib/...`.
  // GBA and Genesis moved their lib trees OUT to their binary packages' share/
  // (so a standalone SDK consumer doesn't drag the whole romdev install). The
  // inner `lib/` is preserved (share/<pkgdir>/lib/...), so pointing
  // PLATFORM_LIB_DIR at `share/<pkgdir>` keeps every template's `lib/...` src
  // valid with NO template changes. Resolve via the package (or dev-tree
  // fallback) so it works installed or in the monorepo.
  let PLATFORM_LIB_DIR = path.join(REPO_ROOT, "src", "platforms", platform);
  const SHARE_PLATFORMS = {
    gba:     { pkg: "romdev-platform-gba",        dir: "gba" },
    genesis: { pkg: "romdev-toolchain-m68k-gcc",  dir: "genesis" },
  };
  if (SHARE_PLATFORMS[platform]) {
    const { pkg, dir } = SHARE_PLATFORMS[platform];
    const { resolveToolBaseDir } = await import("../../toolchains/common/wasm-tool.js");
    const base = resolveToolBaseDir({
      pkg,
      sentinel: path.join("share", dir, "lib"),
      localDir: path.resolve(REPO_ROOT, "..", pkg),
      label: `${platform} lib tree (${pkg}/share)`,
    });
    PLATFORM_LIB_DIR = path.join(base, "share", dir);
  }
  const CC65_PRESETS_DIR = path.join(REPO_ROOT, "src", "toolchains", "cc65");

  const hasTemplates = !!TEMPLATES[platform];
  const isSimple = !!SIMPLE_STARTERS[platform];
  if (!hasTemplates && !isSimple) {
    throw new Error(`examples({op:'fork'}) doesn't yet support platform '${platform}'. Supported: ${[...Object.keys(TEMPLATES), ...Object.keys(SIMPLE_STARTERS)].sort().join(", ")}`);
  }

  /** @type {any} */
  let tmpl = null;
  let mainFilename;
  let lang;
  if (hasTemplates) {
    // No template given → prefer a "default" entry, else fall back to the FIRST
    // template the platform defines (e.g. GBA's first entry is `tonc_hello`, not
    // `default`). Only error when an explicit, unknown template was requested.
    const available = Object.keys(TEMPLATES[platform]);
    const tname = template ?? (TEMPLATES[platform].default ? "default" : available[0]);
    tmpl = TEMPLATES[platform][tname];
    if (!tmpl) {
      throw new Error(`Unknown template '${tname}' for platform '${platform}'. Available: ${available.join(", ")}`);
    }
    const mainExt = path.extname(tmpl.main);
    mainFilename = `main${mainExt}`;
    lang = tmpl.lang;
  } else {
    if (template) {
      throw new Error(`Platform '${platform}' has no template variants. Drop the template parameter.`);
    }
    mainFilename = SIMPLE_STARTERS[platform].filename;
    lang = SIMPLE_STARTERS[platform].lang;
  }

  try {
    const entries = await fs.readdir(projPath);
    if (entries.length > 0 && !overwrite) {
      throw new Error(`destination '${projPath}' is not empty. Pass overwrite:true to write anyway.`);
    }
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  await fs.mkdir(projPath, { recursive: true });

  const writtenFiles = [];
  const mainSrcPath = path.join(EXAMPLES_DIR, hasTemplates ? tmpl.main : mainFilename);
  const mainContents = tmpl?.orchard ? await orchardSource(platform,"main.c") : await fs.readFile(mainSrcPath, "utf-8");
  if (tmpl?.orchard) for (const file of ["game.h","art.h"]) {
    await fs.writeFile(path.join(projPath,file),await orchardSource(platform,file));
    writtenFiles.push(file);
  }
  await fs.writeFile(path.join(projPath, mainFilename), mainContents, "utf-8");
  writtenFiles.push(mainFilename);

  if (tmpl?.runtime) {
    for (const { src, dst } of tmpl.runtime) {
      // Detect binary archive files (.a, .o, .bin, .obj) - read as raw bytes,
      // not utf-8. SGDK's libmd.a is 2.6 MB of m68k object archive that
      // utf-8 would mangle on copy.
      const srcPath = path.join(PLATFORM_LIB_DIR, src);
      const isBinary = /\.(a|o|obj|bin|pic|pal|lib|xgc|xgm|vgm|brr)$/i.test(src);
      const contents = await fs.readFile(srcPath, plugin || isBinary ? null : "utf-8");
      if (plugin) await fs.mkdir(path.dirname(path.join(projPath, dst)), { recursive: true });
      await fs.writeFile(path.join(projPath, dst), contents);
      writtenFiles.push(dst);
    }
  }

  // runtimeDirs recursively copies a whole directory tree
  // (used by the SGDK Genesis template to ship the include/ header tree).
  if (tmpl?.runtimeDirs) {
    for (const { src, dst } of tmpl.runtimeDirs) {
      const srcDir = path.join(PLATFORM_LIB_DIR, src);
      const dstDir = path.join(projPath, dst);
      await copyDirRecursive(fs, path, srcDir, dstDir, writtenFiles, dst);
    }
  }

  // auto-vendor cc65 platform libsrc when present. Cheap blanket
  // policy - every cc65-using platform gets `vendor/cc65/libsrc/<p>/`
  // dropped into the project unless the template already wired it via
  // runtimeDirs. The TGI driver, joystick driver, conio, sound engine,
  // crt0 - all the things an agent would otherwise debug as a black
  // box - now live in their project tree, greppable.
  // Lynx already wires this via LYNX_VENDOR_DIRS, so the skip-if-present
  // check below avoids double-copying for it.
  const cc65SrcDir = path.join(PLATFORM_LIB_DIR, "lib", "cc65-src");
  const cc65SrcDst = path.join(projPath, "vendor", "cc65", "libsrc", platform);
  try {
    await fs.stat(cc65SrcDir);  // throws if missing - fine, skip
    try {
      await fs.stat(cc65SrcDst); // already copied by an explicit runtimeDir? skip
    } catch {
      await copyDirRecursive(fs, path, cc65SrcDir, cc65SrcDst, writtenFiles, `vendor/cc65/libsrc/${platform}`);
    }
  } catch {
    /* no cc65-src for this platform - fine */
  }

  // R19b: extraSources are additional files from EXAMPLES_DIR (typically
  // sibling .asm/.s files that the template's main.c references - like a
  // data.asm providing tilfont/palfont symbols for the SNES C starter).
  // Distinct from `runtime` (which sources from PLATFORM_LIB_DIR).
  if (tmpl?.extraSources) {
    for (const { src, dst } of tmpl.extraSources) {
      const contents = await fs.readFile(path.join(EXAMPLES_DIR, src), "utf-8");
      await fs.writeFile(path.join(projPath, dst), contents, "utf-8");
      writtenFiles.push(dst);
    }
  }

  if (tmpl?.crt0) {
    const srcPath = tmpl.crt0.presetSrc.startsWith("presets/")
      ? path.join(CC65_PRESETS_DIR, tmpl.crt0.presetSrc)
      : path.join(PLATFORM_LIB_DIR, tmpl.crt0.presetSrc);
    const contents = await fs.readFile(srcPath, "utf-8");
    await fs.writeFile(path.join(projPath, tmpl.crt0.dst), contents, "utf-8");
    writtenFiles.push(tmpl.crt0.dst);
  }

  if (tmpl?.linkerConfig) {
    const srcPath = path.join(CC65_PRESETS_DIR, tmpl.linkerConfig.presetSrc);
    const contents = await fs.readFile(srcPath, "utf-8");
    await fs.writeFile(path.join(projPath, tmpl.linkerConfig.dst), contents, "utf-8");
    writtenFiles.push(tmpl.linkerConfig.dst);
  }

  // ship MENTAL_MODEL.md + TROUBLESHOOTING.md from src/platforms/
  // <LIB_PLATFORM>/ into the project tree when they exist. Without this
  // copy, template comments like "see TROUBLESHOOTING.md" point at a
  // file the user can't find - they'd have to call getPlatformDoc.
  // Putting the files alongside the source makes the project a true
  // self-contained build (you can grep MENTAL_MODEL right next to main.c).
  for (const docFile of ["MENTAL_MODEL.md", "TROUBLESHOOTING.md"]) {
    // The SDK can live in another package. Guides always ship with romdevtools.
    const srcDocPath = path.join(REPO_ROOT, "src", "platforms", platform, docFile);
    try {
      const docContents = await fs.readFile(srcDocPath, "utf-8");
      await fs.writeFile(path.join(projPath, docFile), docContents, "utf-8");
      writtenFiles.push(docFile);
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      /* doc not shipped for this platform - skip */
    }
  }

  // README + .gitignore generation lives in the MCP handler for now;
  // both create* tools want the README content, so we duplicate the
  // small string-building bit here. To keep the diff tight we replicate
  // it; if we add a third caller we'll factor it out further.
  const romExt = pickRomExt(platform);
  const isCc65 = lang.startsWith("C (cc65)") || lang.startsWith("C (cc65 ");
  const isSdccSm83 = platform === "gb" || platform === "gbc";
  const isSdccZ80 = platform === "sms" || platform === "gg";

  const c89Note = (isCc65 || isSdccSm83 || isSdccZ80)
    ? `## ${isCc65 ? "cc65" : "SDCC"} is C89

Compiles **C89**, not C99/C11. Stick to:
- Declare loop variables at the top of blocks: \`uint8_t i; for (i = 0; ...) { ... }\`.
- All declarations at the top of every block - no mixed declarations + code.
- No designated initializers, no compound literals, no \`//\` line comments in some places.

`
    : "";
  const runtimeHeaders = [...(tmpl?.runtime ?? []), ...(tmpl?.extraSources ?? [])].filter((r) => /\.h$/i.test(r.dst));
  const runtimeAsmIncludes = (tmpl?.runtime ?? []).filter((r) => /\.(s|asm)$/i.test(r.dst));

  let buildBlock;
  if (plugin) {
    buildBlock = "~~~js\nbuild(" + JSON.stringify({ output: "run", platform, path: projPath, frames: previewFrames(platform) }) + ")\n~~~";
  } else if (tmpl?.linkerConfig) {
    // NES (cc65 / chr-ram-runtime preset). Build dynamic sourcesPaths so
    // templates that ship extra .s files (e.g. music_demo with FamiTone2)
    // get them listed too.
    const runtimeNonHeaders = (tmpl?.runtime ?? [])
      .filter((r) => /\.(c|s|asm)$/i.test(r.dst));
    const srcLines = [
      `    "main.c":         "${mainFilename}",`,
      ...runtimeNonHeaders.map((r) => `    "${r.dst}":  "${r.dst}",`),
      // Only when the template ships its OWN crt0. A platform whose linker
      // preset already carries one (GameTank's sdk.cfg) has no tmpl.crt0, and
      // this line used to dereference it unconditionally - which threw while
      // GENERATING THE README, after the project files were already written.
      ...(tmpl?.crt0 ? [`    "_preset_crt0.s": "${tmpl.crt0.dst}",`] : []),
    ].join("\n");
    const incLines = runtimeHeaders.length > 0
      ? runtimeHeaders.map((h) => `    "${h.dst}":  "${h.dst}",`).join("\n")
      : "";
    buildBlock = "```js\nbuild({\n  output: \"run\",\n  platform: \"" + platform + "\",\n  sourcesPaths: {\n" + srcLines + "\n  },\n" + (incLines ? "  includePaths: {\n" + incLines + "\n  },\n" : "") + "  linkerConfig: /* contents of " + tmpl.linkerConfig.dst + " */,\n  frames: 240,\n})\n```";
  } else if (isSdccSm83) {
    // GB / GBC (SDCC sm83). build({output:'run'}) BUILDS + RUNS + SCREENSHOTS
    // in one call AND auto-fixes the cartridge header (Nintendo logo, header +
    // global checksums, CGB flag on .gbc) - no manual header-patch step.
    // Derive sources/includes from the template's runtime list so extra
    // .c files (e.g. music_demo's hUGEDriver) are listed too.
    const runtimeCs = (tmpl?.runtime ?? []).filter((r) => /\.c$/i.test(r.dst));
    const srcLines = [`    "main.c":       "${mainFilename}",`]
      .concat(runtimeCs.map((r) => `    "${r.dst}": "${r.dst}",`))
      .join("\n");
    const incLines = runtimeHeaders.length > 0
      ? runtimeHeaders.map((h) => `    "${h.dst}": "${h.dst}",`).join("\n")
      : "";
    buildBlock =
      "```js\nbuild({\n  output: \"run\",\n" +
      "  platform: \"" + platform + "\",\n" +
      "  sourcesPaths: {\n" + srcLines + "\n  },\n" +
      (incLines ? "  includePaths: {\n" + incLines + "\n  },\n" : "") +
      "  crt0Path: \"gb_crt0.s\",\n" +
      "  codeLoc: 0x150,\n" +
      "  frames: 60,\n" +
      "})\n```\n\n" +
      "`build({output:\"run\"})` auto-fixes the GB/GBC cartridge header (logo, checksums, " +
      "CGB flag) - you do **not** call a header patch for a freshly built " +
      "ROM. Use `romPatch({op:'gbHeader'})` only to fix up an existing/external " +
      "ROM on disk or to override header fields (title, cart type, ROM/RAM size).";
  } else if (isSdccZ80) {
    // sourcePath compiles ONE translation unit. A template that ships runtime
    // .c files (gg: vdp_init.c, load_palette.c, load_tiles.c) needs every one
    // of them as a source or the link dies on unresolved symbols - so document
    // the multi-file form whenever there are any.
    const runtimeCs = (tmpl?.runtime ?? []).filter((r) => /\.c$/i.test(r.dst));
    if (runtimeCs.length > 0 && /\.c$/i.test(mainFilename)) {
      const srcLines = [`    "${mainFilename}": "${mainFilename}",`]
        .concat(runtimeCs.map((r) => `    "${r.dst}": "${r.dst}",`))
        .join("\n");
      const incLine = runtimeHeaders.length > 0
        ? `\n  includePaths: {\n${runtimeHeaders.map((h) => `    "${h.dst}": "${h.dst}",`).join("\n")}\n  },`
        : "";
      buildBlock = "```js\nbuild({\n  output: \"run\",\n  platform: \"" + platform + "\",\n  sourcesPaths: {\n" + srcLines + "\n  }," + incLine + "\n  frames: 240,\n})\n```";
    } else {
      const inc = runtimeHeaders.length > 0
        ? `\n  includePaths: { ${runtimeHeaders.map((h) => `"${h.dst}": "${h.dst}"`).join(", ")} },`
        : "";
      buildBlock = "```js\nbuild({\n  output: \"run\",\n  platform: \"" + platform + "\",\n  sourcePath: \"" + mainFilename + "\"," + inc + "\n  frames: 240,\n})\n```";
    }
  } else if (platform === "c64") {
    const inc = runtimeHeaders.length > 0
      ? `\n  includePaths: { ${runtimeHeaders.map((h) => `"${h.dst}": "${h.dst}"`).join(", ")} },`
      : "";
    buildBlock = "```js\nbuild({\n  output: \"run\",\n  platform: \"c64\",\n  sourcePath: \"" + mainFilename + "\"," + inc + "\n  frames: 240,\n})\n```";
  } else if (platform === "snes" && /\.c$/i.test(mainFilename)) {
    // R19b: SNES C-mode template (PVSnesLib runtime auto-linked). Multi-file
    // build with sibling .asm providing data symbols (tilfont/palfont).
    //
    // SFX-enabled scaffolds (shmup/platformer/puzzle/etc.) also ship the
    // SPC700 driver via SNES_SFX_RUNTIME. Those files split across THREE
    // build args, and getting the split wrong is the documented footgun:
    //   - snes_sfx_data.asm → a SOURCE (it .incbin's the apu blob; the build
    //     fails with unresolved `apu_blob_end` if it's missing)
    //   - apu_blob.bin      → a BINARY include (the .incbin'd payload)
    //   - snes_sfx.h, snes_sfx.c → includePaths; main.c does
    //     `#include "snes_sfx.c"`, so it is NOT a separately compiled source.
    // The remaining SNES_SFX_RUNTIME files (spc_driver.asm, apu_blob.asm,
    // *.brr, sample_bank.bin) are rebuild-only - not needed for the build.
    const rt = tmpl?.runtime ?? [];
    const has = (dst) => rt.some((r) => r.dst === dst);
    const sfxSourceAsm = has("snes_sfx_data.asm") ? ["snes_sfx_data.asm"] : [];
    const sfxIncludes = rt
      .filter((r) => r.dst === "snes_sfx.h" || r.dst === "snes_sfx.c")
      .map((r) => r.dst);
    const sfxBinary = has("apu_blob.bin") ? ["apu_blob.bin"] : [];

    const sourceNames = [mainFilename]
      .concat((tmpl?.extraSources ?? []).map((e) => e.dst))
      .concat(sfxSourceAsm);
    const sourceLines = sourceNames
      .map((n) => `    "${n}": "${n}",`)
      .join("\n");
    const incLines = sfxIncludes
      .map((n) => `    "${n}": "${n}",`)
      .join("\n");
    const binLines = sfxBinary
      .map((n) => `    "${n}": "${n}",`)
      .join("\n");

    buildBlock =
      "```js\nbuild({\n  output: \"run\",\n" +
      "  platform: \"snes\",\n" +
      "  language: \"c\",\n" +
      "  sourcesPaths: {\n" + sourceLines + "\n  },\n" +
      (incLines ? "  includePaths: {\n" + incLines + "\n  },\n" : "") +
      (binLines ? "  binaryIncludePaths: {\n" + binLines + "\n  },\n" : "") +
      "  frames: 120,\n" +
      "})\n```\n\n" +
      "PVSnesLib's runtime (crt0_snes, libm, libtcc, libc) is auto-linked. " +
      "`#include <snes.h>` works out of the box - consoleDrawText, setMode, " +
      "WaitForVBlank, etc." +
      (sfxSourceAsm.length
        ? " The SPC700 sound files are split across the three args above on " +
          "purpose: `snes_sfx_data.asm` is a SOURCE, `apu_blob.bin` is a " +
          "binary include, and `snes_sfx.{h,c}` are includes (main.c does " +
          "`#include \"snes_sfx.c\"`). Omit any one and the build fails."
        : "");
  } else if (platform === "snes" || platform === "genesis") {
    // Genesis SGDK templates ship genesis_sfx.{h,c} as runtime helpers.
    // If the template's runtime list includes .c files, emit a multi-file
    // sourcesPaths block; otherwise stick with the single-source form.
    //
    // BUT: some runtime .c files are compiled by the build pipeline itself,
    // NOT as user sources - listing them in sourcesPaths duplicates a symbol
    // and FAILS the link. The classic one is SGDK's `rom_header.c`: the
    // Genesis build assembles the ROM header as boot glue (Stage D) and the
    // SGDK runtime archive intentionally excludes it, so a snippet that lists
    // rom_header.c collides with that and the link dies on a duplicate header.
    // Exclude such build-internal files from the documented build command.
    const BUILD_INTERNAL_CS = new Set(["rom_header.c"]);
    const runtimeCs = (tmpl?.runtime ?? [])
      .filter((r) => /\.c$/i.test(r.dst))
      .filter((r) => !BUILD_INTERNAL_CS.has(r.dst));
    if (runtimeCs.length > 0 && /\.c$/i.test(mainFilename)) {
      const runtimeHs = runtimeHeaders;
      const srcLines = [`    "${mainFilename}": "${mainFilename}",`]
        .concat(runtimeCs.map((r) => `    "${r.dst}": "${r.dst}",`))
        .join("\n");
      const incLine = runtimeHs.length > 0
        ? `\n  includePaths: {\n${runtimeHs.map((r) => `    "${r.dst}": "${r.dst}",`).join("\n")}\n  },`
        : "";
      buildBlock = "```js\nbuild({\n  output: \"run\",\n  platform: \"" + platform + "\",\n  language: \"c\",\n  sourcesPaths: {\n" + srcLines + "\n  }," + incLine + "\n  frames: 240,\n})\n```";
    } else {
      const inc = runtimeAsmIncludes.length > 0
        ? `\n  includePaths: { ${runtimeAsmIncludes.map((r) => `"${r.dst}": "${r.dst}"`).join(", ")} },`
        : "";
      buildBlock = "```js\nbuild({\n  output: \"run\",\n  platform: \"" + platform + "\",\n  sourcePath: \"" + mainFilename + "\"," + inc + "\n  frames: 240,\n})\n```";
    }
  } else if (platform === "gba") {
    // GBA libtonc / libgba runtimes ship gba_sfx.{h,c} as a tiny DMG-APU
    // wrapper. Surface multi-file build: main.c + any runtime .c, with
    // runtime .h files in includePaths.
    const runtimeCs = (tmpl?.runtime ?? []).filter((r) => /\.c$/i.test(r.dst));
    const runtimeHs = runtimeHeaders;
    if (runtimeCs.length > 0) {
      const srcLines = [`    "${mainFilename}": "${mainFilename}",`]
        .concat(runtimeCs.map((r) => `    "${r.dst}": "${r.dst}",`))
        .join("\n");
      const incLine = runtimeHs.length > 0
        ? `\n  includePaths: {\n${runtimeHs.map((r) => `    "${r.dst}": "${r.dst}",`).join("\n")}\n  },`
        : "";
      buildBlock = "```js\nbuild({\n  output: \"run\",\n  platform: \"gba\",\n  language: \"c\",\n  sourcesPaths: {\n" + srcLines + "\n  }," + incLine + "\n  frames: 240,\n})\n```";
    } else {
      buildBlock = "```js\nbuild({ output: \"run\", platform: \"gba\", language: \"c\", sourcePath: \"" + mainFilename + "\", frames: 240 })\n```";
    }
  } else {
    // Catch-all (msx, ...). Same trap as above: msx ships msx_vdp.c as runtime,
    // so a sourcePath snippet compiles main.c alone - msx_hw.h is not found and
    // msx_vdp.c never links.
    const runtimeCs = (tmpl?.runtime ?? []).filter((r) => /\.c$/i.test(r.dst));
    if (runtimeCs.length > 0 && /\.c$/i.test(mainFilename)) {
      const srcLines = [`    "${mainFilename}": "${mainFilename}",`]
        .concat(runtimeCs.map((r) => `    "${r.dst}": "${r.dst}",`))
        .join("\n");
      const incLine = runtimeHeaders.length > 0
        ? `\n  includePaths: {\n${runtimeHeaders.map((h) => `    "${h.dst}": "${h.dst}",`).join("\n")}\n  },`
        : "";
      buildBlock = "```js\nbuild({\n  output: \"run\",\n  platform: \"" + platform + "\",\n  sourcesPaths: {\n" + srcLines + "\n  }," + incLine + "\n  frames: 240,\n})\n```";
    } else {
      const headers = Object.fromEntries(runtimeHeaders.map(({dst}) => [dst, dst]));
      const inc = runtimeHeaders.length ? ", includePaths: " + JSON.stringify(headers) : "";
      buildBlock = "```js\nbuild({ output: \"run\", platform: \"" + platform + "\", sourcePath: \"" + mainFilename + "\"" + inc + ", frames: 240 })\n```";
    }
  }

  let filesSection = `- \`${mainFilename}\` - the game. Title screen, game loop, all the GAME LOGIC clay.\n`;
  if (tmpl?.runtime) {
    for (const { dst } of tmpl.runtime) {
      if (dst === "patch-header.js") {
        // NOT game code - calling it a "runtime helper" implied it compiles
        // into the ROM and confused readers. It's a standalone sidecar tool.
        filesSection += `- \`${dst}\` - sidecar TOOL, not game code (never compiled into the ROM). ` +
          `Stamps the Nintendo logo + header/global checksums a GB ROM needs to boot ` +
          `(\`node patch-header.js game.gb\`) - a zero-install stand-in for RGBDS's rgbfix when you ` +
          `rebuild OUTSIDE romdev with stock SDCC. romdev's own builds fix the header automatically.\n`;
      } else if (dst.endsWith("_crt0.s")) {
        filesSection += `- \`${dst}\` - startup assembly (reset/interrupt vectors, RAM init; routed as the crt0 by the project build). **Load-bearing**: replacing a bundled crt0 once black-screened every project on a platform for a month. Edit with the platform TROUBLESHOOTING doc open.\n`;
      } else {
        filesSection += `- \`${dst}\` - runtime library (rendering/input/sound helpers the game calls). Yours to extend; the HARDWARE IDIOM markers inside say which parts are load-bearing.\n`;
      }
    }
  }
  if (tmpl?.crt0) {
    filesSection += `- \`${tmpl.crt0.dst}\` - startup code (reset vector, NMI handler, hardware vectors). **You own this.**\n`;
  }
  if (tmpl?.linkerConfig) {
    filesSection += `- \`${tmpl.linkerConfig.dst}\` - ld65 linker config (memory layout, segment placement). **You own this.**\n`;
  }
  for (const { dst } of tmpl?.extraSources ?? []) {
    filesSection += `- \`${dst}\` - companion source for the example. Keep this file beside the entry point.\n`;
  }
  filesSection += `\nBuild the directory with romdev to use the matching SDK and compiler. A successful project build or preview saves \`${deliveryPath(projPath,platform)}\` by default. Use \`outputPath\` for a chosen file or \`saveRom:false\` to skip the default export.\n\n`;

  // Lead with the project-dir build - ONE call, no manifest. The verbose
  // output:'run' + sourcesPaths form (buildBlock) is the "editing loose
  // source" variant, shown second.
  const projectBuildBlock =
    "```js\nbuild({\n  output: \"project\",\n  platform: \"" + platform + "\",\n  path: \"" + projPath + "\",\n  outputPath: \"" + name + romExt + "\",\n})\n```";
  const padGuide = {
    n64: "Use b for A, y for B and l2 for Z.",
    ps1: "Use b for Cross, y for Square, a for Circle and x for Triangle.",
    dreamcast: "Use b for A, a for B, y for X and x for Y.",
  }[platform];
  const controls = platform==="atari800" ? `## Play the game

Use the D-pad and b (Fire). Release and press Fire again to restart after a win or loss. Edit main.s for rules and arcade.inc for ANTIC, GTIA, joystick and POKEY routines.
` : platform==="atari5200" ? `## Play the game

Use the D-pad and a (Fire 1). Release and press a to restart after a win or loss. See main.s and arcade.inc for the game and the hardware routines.
` : platform==="mac" && template==="color" ? `## Play the game

Use the D-pad to move the light. Hold b (Space) for a warm glow. Aurora uses the 32-bit screen and Color QuickDraw. See MENTAL_MODEL.md for palette and direct pixel examples.
` : platform==="mac" && CANONICAL_GENRES.includes(template) ? `## Play the game

Use the D-pad and b (Space). See the first line of main.c for the objective and controls. Release b and press again after a win or loss. Edit main.c for rules and arcade.h for the 8-bit QuickDraw renderer.
` : platform==="mac" ? `## Play the game

Allow 120 frames to draw the sky. Use left/right and b (Space) to shoot. Hit seven comets before three escape. Release and press b after a win or loss to restart.
` : platform==="amiga" ? `## Play the game

Allow 850 PAL frames for floppy boot. Use the D-pad and b for joystick fire. See the top of main.c for the game controls. Press fire again after a win or loss to restart.

` : padGuide && (CANONICAL_GENRES.includes(template) || tmpl?.main === "racing/main.c")
    ? `## Play the game

After building with output "run", press Start. ${padGuide} The game reads the D-pad through up, down, left and right.

\`\`\`js
input({op:"press", button:"start", frames:8})
input({op:"layout", platform:"${platform}"})
\`\`\`

` : "";
  const readme = platform === "pico8" ? `# ${title ?? name}

${tmpl.describe}

Edit main.p8 directly. The Lua, art and sound banks travel together. See [the machine guide](MENTAL_MODEL.md) for controls and memory probes and [troubleshooting](TROUBLESHOOTING.md) for runtime issues.

${projectBuildBlock}

Use output "run" to load the game in FAKE-08 and inspect the first frames.
` : `# ${title ?? name}

**A working ${platform} starting point** (${lang}) - forked from the romdev \`${platform}/${template ?? "default"}\` example. It builds, runs, and renders RIGHT NOW, before you change a line.

Run the example once before editing it. Keep the platform setup intact while you try changing the controls, artwork or timing.

${tmpl?.describe ? tmpl.describe + "\n\n" : ""}${controls}## How to make it yours

Modify ONE thing at a time and re-run the build after each change - the working game is your regression oracle (it rendered before your edit; if it stops, your last edit broke it):

${projectBuildBlock}

Use \`output:"run"\` to build + load + run + screenshot in one round trip. Don't start over in a blank file - retro bring-up is a chain of fragile hardware init with no partial credit; evolve this game instead, even into a very different game.

## Marker legend (read before restructuring anything)

- \`/* ── HARDWARE IDIOM (load-bearing) ── */\` - this code dodges a documented hardware footgun (the comment says which). **Reshape your gameplay around these regions**; if you must change one, read the cited TROUBLESHOOTING entry first. Each block's header lists what it needs (interrupt hooks, memory regions, register modes) - that's also what a transplant into another game must satisfy.
- \`/* ── GAME LOGIC (clay) ── */\` - enemy patterns, scoring, art, tuning. **Reshape freely** - this is where your game happens.

Need a technique this game doesn't have (another example does)? \`examples({op:"show", example:"<platform>/<name>", technique:"..."})\` extracts that example's marked block with its dependency header - graft it here instead of rewriting it.

## Files

${filesSection}${c89Note}<details>
<summary>Alternative: build from a hand-specified source manifest (when compiling edited loose source, not a project dir)</summary>

${buildBlock}
</details>

## Inspecting + playtesting

- Byte level: \`memory({op:"read"})\`, \`sprites({op:"inspect"})\`, \`palette({source:"live"})\`, \`background({view:"rendered"})\`.
- No-vision render health: \`frame({op:"verify"})\` - "is the game actually rendering?" in one call.
- Human eyes: \`playtest({op:"open"})\` - a live window that follows your rebuilds; the emulator stays available to every other tool.
`;
  const testGameplay = starterTest(platform,template,projPath);
  // Keep a portable copy in source control. Preserve user edits on refork.
  const replayFile = "romdev-test.json";
  try {
    await fs.writeFile(path.join(projPath,replayFile), JSON.stringify({...testGameplay,path:"."},null,2)+"\n",{flag:"wx"});
    writtenFiles.push(replayFile);
  } catch (error) {
    if (error.code!=="EEXIST" || !overwrite) throw error;
  }
  const toolGuide = `
## Test the game

Pass the contents of [romdev-test.json](romdev-test.json) to romdev's build tool with the absolute project directory as its path.
${tmpl?.orchard ? "Press Start or A (Space on DOS). Move left and right to catch fruit and dodge meteors. Edit game.h first. The replay checks scoring, dodging, three hits and restart." :
  testGameplay.verify ? "The replay checks the original platformer's pickup, victory, defeat and restart routes." :
  "This smoke test checks screen changes during controls. Animation alone can pass it. Adapt the inputs and add checks for your game rules."}
Check \`${testGameplay.verify ? "gameplay" : "review"}.passed\`. To compare screens across builds set \`play.review.baseline\` to \`"record"\` on a custom replay and pass back the returned hashes on the next build.
For the final check use \`build({output:"verifyDelivery",platform:"${platform}",path:"/absolute/project",outputPath:"/absolute/game${romExt}"})\`.

## Capture and debug with romdev

Use the built-in compiler, emulator and debugger. Read [the ${platform} guide](MENTAL_MODEL.md) before editing.
After a run, use the same session for \`${nextActions.screenshot}\` or \`${nextActions.video}\`.
Replace the example path with an absolute output path. For debugger and asset tools, try
\`catalog({op:"search",query:"inspect variables",platform:"${platform}"})\` before writing a helper.
`;
  await fs.writeFile(path.join(projPath, "README.md"), readme + toolGuide, "utf-8");
  writtenFiles.push("README.md");

  const gitignore = `# Build outputs\n.romdev/\n*${romExt}\n${mainFilename.endsWith(romExt) ? "!" + mainFilename + "\n" : ""}*.o\n*.rel\n*.ihx\n*.lst\n*.map\n*.sym\n*.dbg\n\n# Editor\n.vscode/\n.idea/\n*.swp\n.DS_Store\n`;
  await fs.writeFile(path.join(projPath, ".gitignore"), gitignore, "utf-8");
  writtenFiles.push(".gitignore");

  // withSnippets: drop every vetted starter snippet for the platform
  // into the project dir alongside main.c. Replaces "createProject +
  // call getAllStarterSnippets + paste 11 files" with one shot.
  // Snippets that overlap with files we've already written (the
  // runtime tmpl.runtime list typically includes them) are skipped.
  const snippetFiles = [];
  if (withSnippets) {
    // Inline minimal duplicate of listSnippetsForPlatform since snippets.js
    // doesn't export it. Keep this in sync with snippets.js.
    const LIB_DIR = path.join(PLATFORM_LIB_DIR, "lib");
    let entries = [];
    try { entries = await fs.readdir(LIB_DIR); } catch { /* no lib/ */ }
    const written = new Set(writtenFiles);
    /** @type {Array<{srcPath: string, dst: string, language: string}>} */
    const candidates = [];
    for (const entry of entries.sort()) {
      if (entry.startsWith(".") || entry === "README.md") continue;
      const entryPath = path.join(LIB_DIR, entry);
      let s;
      try { s = await fs.stat(entryPath); } catch { continue; }
      if (s.isDirectory()) {
        const sub = await fs.readdir(entryPath).catch(() => []);
        for (const f of sub.sort()) {
          if (f.startsWith(".") || f === "README.md") continue;
          candidates.push({ srcPath: path.join(entryPath, f), dst: f, language: entry });
        }
      } else {
        const ext = path.extname(entry).toLowerCase();
        const lang = (ext === ".c" || ext === ".h") ? "c" : "asm";
        candidates.push({ srcPath: entryPath, dst: entry, language: lang });
      }
    }
    // For platforms that have a `lang` like "C (SDCC z80)" filter to C
    // snippets; for asm-only platforms fall through and ship both.
    const wantsC = /\bC\b/i.test(lang);
    const wantsAsm = /\b(asm|sdcc|dasm)\b/i.test(lang);  // best-effort
    const filtered = candidates.filter((c) => {
      if (c.language === "c") return wantsC || !wantsAsm;
      if (c.language === "asm") return wantsAsm || !wantsC;
      return true;
    });
    for (const c of filtered) {
      if (written.has(c.dst)) continue;  // already written by tmpl.runtime
      // Binary detection - same heuristic as the runtime copy above.
      const isBinary = /\.(a|o|obj|bin|pic|pal|lib|xgc|xgm|vgm|brr)$/i.test(c.dst);
      const contents = await fs.readFile(c.srcPath, isBinary ? null : "utf-8");
      await fs.writeFile(path.join(projPath, c.dst), contents);
      writtenFiles.push(c.dst);
      snippetFiles.push(c.dst);
    }
  }

  // Split the manifest: project-OWNED files (main.c, runtime helpers, crt0,
  // cfg, README...) are the only ones an agent touches; the rest are internal
  // toolchain copies on disk that never enter a decision. Echoing all of
  // them - 35/44 on NES (vendor/cc65/libsrc/*), 173/264 on GBA (libtonc
  // include/+sysinclude/), ~270 on SGDK Genesis - was pure context noise
  // across a matrix run. Default to a compact receipt (owned list + a
  // not-owned COUNT); `verbose:true` restores the full flat list.
  //
  // Classify NON-owned by what it actually is, NOT just a `vendor/` prefix:
  // the cc65 path lands under vendor/, but the GBA/Genesis SDKs drop their
  // header trees at include/ + sysinclude/ (no vendor/ prefix) and prebuilt
  // crt objects/archives at the root - none of which an agent edits. (R: the
  // original `!startsWith('vendor/')` denylist missed exactly these two SDK
  // platforms - same bug class as the original fix, second location.)
  const isVendored = (f) =>
    f.startsWith("vendor/") ||                    // cc65 libsrc, pvsneslib, sgdk src
    f.startsWith("include/") ||                   // SDK header trees (libtonc/libgba/SGDK/maxmod)
    f.startsWith("sysinclude/") ||                // libgba/libtonc system headers
    /^crt[a-z0-9]*\.o$/i.test(f) ||               // prebuilt crt objects (crti/crtn/crtbegin/crtend)
    /\.(a|lib)$/i.test(f);                         // prebuilt static archives
  const ownedFiles = writtenFiles.filter((f) => !isVendored(f));
  const vendorFileCount = writtenFiles.length - ownedFiles.length;
  return {
    path: projPath,
    platform,
    template: hasTemplates ? (template ?? "default") : null,
    // The files you actually edit. Vendored toolchain copies are summarized,
    // not listed - they're on disk under vendor/ if you ever need them.
    files: ownedFiles,
    fileCount: writtenFiles.length,
    vendorFileCount,
    ...(verbose ? { allFiles: writtenFiles } : {}),
    snippetsCopied: withSnippets ? snippetFiles : null,
    sourceFile: path.join(projPath, mainFilename),
    autoExport: deliveryPath(projPath,platform),
    testGameplay,
    verifyDelivery: {output:"verifyDelivery",platform,path:projPath,outputPath:deliveryPath(projPath,platform)},
    build: { output:"run", platform, path:projPath, frames:previewFrames(platform) },
    exportRom: { output:"rom", platform, path:projPath, outputPath:path.join(projPath, "romdev-export" + romExt) },
    toolchain: lang,
    nextStep: `Make small edits in ${ownedFiles.includes("game.h") ? "game.h" : mainFilename} first. Read only the relevant lines in edit (symbol@line). Keep identifiers and setup intact. Change the requested rules before polishing art. Use build(${JSON.stringify({output:"run",platform,path:projPath})}) with outputPath for the requested file. After the last edit test the objective and restart with play. Report the returned outputPath and any unverified rules.`,
  };
}

async function _createGameCore({ platform, genre, name, path: projPath, title, overwrite, verbose = false }) {
      // The five canonical genres. A genre is available on a platform iff
      // TEMPLATES[platform] has a matching template entry - we DERIVE
      // availability from TEMPLATES rather than maintain a parallel table,
      // so createGame can never drift out of sync with the registered
      // templates (the old hardcoded GENRE_MAP did exactly that - it
      // omitted c64/gba/lynx even though their genre templates were registered).
      //
      // R23 + R23e note: GB / GBC have no native 2P hardware (no second
      // controller port; the link cable would need custom serial code),
      // so their `sports` template is player-vs-AI. Everywhere else port 1
      // is a real second pad with AI fallback when none is plugged in.
      const CANONICAL_GENRES = ["shmup", "platformer", "puzzle", "sports", "racing", "3d"];
      const platformTemplates = TEMPLATES[platform];
      // Platforms that ship genre scaffolds = those whose TEMPLATES entry
      // has at least one canonical genre key.
      const genrePlatforms = Object.keys(TEMPLATES).filter((p) =>
        CANONICAL_GENRES.some((g) => TEMPLATES[p] && TEMPLATES[p][g])
      );
      const availableGenres = platformTemplates
        ? CANONICAL_GENRES.filter((g) => platformTemplates[g])
        : [];
      if (availableGenres.length === 0) {
        // Reached only by a platform that ships NO canonical genre yet (every
        // tier-1 platform now ships at least one - atari2600 ships 4, the rest
        // ship all 5 - so in practice this is the bring-up / non-genre tier).
        // List that platform's real project templates so the agent has a
        // concrete next step instead of a bare "default".
        const projTemplates = platformTemplates ? Object.keys(platformTemplates) : [];
        const hint = projTemplates.length ? projTemplates.join(", ") : null;
        throw new Error(
          `examples({op:'fork'}): no genre scaffolds for platform '${platform}' yet. ` +
          `Supported platforms: ${genrePlatforms.join(", ") || "(none)"}. ` +
          (hint
            ? `For ${platform}, use examples({op:'fork', platform:"${platform}", template:"...", name, path}) with one of: ${hint}.`
            : `For other platforms, use examples({op:'fork', platform, template:"default", name, path}) and build up from there.`)
        );
      }
      if (!availableGenres.includes(genre)) {
        throw new Error(
          `examples({op:'fork'}): genre '${genre}' not supported for platform '${platform}'. ` +
          `Available genres: ${availableGenres.join(", ")}.`
        );
      }
      // Genre id IS the template id (they're 1:1 by construction).
      const templateId = genre;
      const result = await createProjectImpl({
        platform, template: templateId, name, path: projPath, title, overwrite, verbose,
      });
      return { ...result, genre, template: templateId };
}

// ── The examples tool - the fork-don't-create surface (0.29.0) ──────────────
// "Scaffold" died as a concept: there are no empty frames, only complete
// working example games. Making a new game = forking the nearest example and
// modifying it. See internal plan: the weak-model case for this is that retro
// bring-up is a long conjunction of fragile steps with zero partial credit -
// modifying a working game converts "get 15 things right" into "change 2
// while 13 keep working", with a bisectable regression oracle.

const CANONICAL_GENRES = ["shmup", "platformer", "puzzle", "sports", "racing", "3d"];
const HANDHELDS = new Set(["gb", "gbc", "gba", "gg", "lynx", "nds", "psp"]);

// Mechanics inventory per genre - what an agent learns by forking each.
// (Hardware-technique anchors get added per-game as the Complete Game
// Contract lands; list derives the rest from the manifest.)
const GENRE_MECHANICS = {
  shmup:      ["scrolling field", "projectile pools", "enemy waves + spawning", "collision (point/rect)", "score + lives"],
  platformer: ["side-scrolling camera", "gravity + jump arc", "tile collision (walk/land/fall)", "world map"],
  puzzle:     ["grid logic", "piece falling + lock", "match detection (4-dir)", "gravity cascades + chain scoring"],
  sports:     ["versus court", "ball physics + paddle bounce", "2P input (second pad, AI fallback)", "serve/score states"],
  racing:     ["forward-scrolling road", "lane steering", "obstacle spawning", "speed/crash states"],
};

// Fork guidance for genres we don't ship - points at the nearest core loop.
const UNCOVERED_GENRE_GUIDANCE =
  "No example matches your genre exactly? Fork the NEAREST CORE LOOP and reshape it: " +
  "RPG/adventure → puzzle (grid + state machines) or platformer (world + camera); " +
  "tower defense → shmup (spawning + projectiles); " +
  "card/board game → puzzle (grid + turn logic); " +
  "beat-em-up → platformer (movement + collision); " +
  "pinball/breakout → sports (ball physics). " +
  "Fork for the core loop; read other examples (op:'show') for techniques to graft.";

/** "<platform>/<template>" → {platform, template}; also accepts separate args. */
function resolveExampleId({ example, platform, template }) {
  if (example) {
    // A client may supply the platform separately and the name in example.
    if (platform && /^[a-z0-9_-]+$/.test(example)) {
      if (template && template !== example) throw new Error("examples: example and template disagree. Supply one name.");
      return { platform, template: example };
    }
    const m = /^([a-z0-9]+)\/(.+)$/.exec(example);
    if (!m) throw new Error(`examples: bad example id '${example}' - use "<platform>/<name>" (e.g. "nes/shmup"). examples({op:'list'}) shows them all.`);
    return { platform: m[1], template: m[2] };
  }
  if (platform && template) return { platform, template };
  throw new Error("examples: pass `example` (\"nes/shmup\") or `platform` + `template`.");
}

/** One list entry from a TEMPLATES manifest record (defaults derived). */
function exampleEntry(platform, templateId, tmpl) {
  const isGame = CANONICAL_GENRES.includes(templateId);
  const players = tmpl.players ?? (templateId === "sports" && !pluginFor(platform) && !HANDHELDS.has(platform) ? 2 : 1);
  return {
    example: `${platform}/${templateId}`,
    ...(pluginFor(platform) ? { language: tmpl.lang } : {}),
    kind: tmpl.kind ?? (isGame ? "game" : "reference"),
    ...(isGame ? { genre: templateId } : {}),
    description: tmpl.describe ?? "",
    mechanics: tmpl.mechanics ?? (isGame ? GENRE_MECHANICS[templateId] : []),
    // Hardware techniques demonstrated, each with a file + marker anchor for
    // op:'show' extraction - populated per-game as the contract lands.
    techniques: tmpl.techniques ?? [],
    players,
    sram: tmpl.sram ?? false,
  };
}

/** Extract HARDWARE IDIOM / GAME LOGIC marked blocks from source text. */
function extractMarkedBlocks(text) {
  const blocks = [];
  const re = /\/\* ── (HARDWARE IDIOM|GAME LOGIC)([^\n]*?)── \*\/([\s\S]*?)(?=\/\* ── (?:HARDWARE IDIOM|GAME LOGIC)|$)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    blocks.push({ kind: m[1], header: m[2].trim(), body: m[3].trimEnd() });
  }
  return blocks;
}

export function registerProjectTools(server, z, _sessionKey, {small = false} = {}) {
  function sourcePage(args, key, text) {
    if (!(args.slim ?? small) && args.offset == null && args.limit == null) return {[key]:text};
    const {contents,...page} = docWindow({contents:text}, {offset:args.offset,limit:args.limit ?? 2400});
    return {[key]:contents,...page,...(page.nextOffset == null ? {} : {
      sourceHint:"Repeat with offset set to nextOffset or request slim:false for the full source.",
    })};
  }
  server.tool(
    "examples",
    "The example-game library - one buildable, rendering starting point per platform×genre, and the ONLY way to start " +
    "a new project: **never start from a blank file - fork the nearest example and modify it into your game, even a " +
    "very different game.** Keep the running example as a baseline for changes to mechanics, input, graphics and audio. " +
    "`op`: 'list' | 'fork' | 'show' | " +
    "'snippets'/'copySnippets': the legacy vetted-snippet library (browse/fetch/copy). Prefer forking + grafting from " +
    "real games; snippets remain for one-off references.",
    {
      op: z.enum(["list", "fork", "show", "snippets", "copySnippets"]).describe("list the library; fork an example into your game; show donor source/technique without forking; legacy snippets."),
      query: z.string().trim().min(1).max(512).optional().describe("For list, describe the desired gameplay with platform to rank starters."),
      platform: z.string().optional().describe("op=list: filter to one platform. op=fork/show/snippets/copySnippets: platform id (or encode it in `example`)."),
      example: z.string().optional().describe("op=fork/show: example id as \"<platform>/<name>\" (e.g. \"nes/shmup\", \"gb/puzzle\") from op:'list', or a short name with platform."),
      template: z.string().optional().describe("op=fork/show: example name when passing `platform` separately (alias of the id's second half)."),
      name: z.string().optional().describe("op=fork: YOUR game's name (project dir naming, output binary, and the in-game title where the example carries one). Required."),
      path: z.string().optional().describe("op=fork: absolute path where the project dir is created. Required."),
      title: z.string().optional().describe("op=fork: human-readable title for the README (defaults to `name`)."),
      overwrite: z.boolean().default(false).describe("op=fork: allow writing into an existing non-empty dir. op=copySnippets: overwrite existing files."),
      verbose: z.boolean().default(false).describe("op=fork: echo the FULL flat file manifest incl. vendor/** (default: only the files you own + a vendorFileCount)."),
      slim: z.boolean().optional().describe("op=list/show: short list or source excerpt. Set false for all details."),
      offset: z.number().int().min(0).optional().describe("op=show: continue from nextOffset."),
      limit: z.number().int().min(2).max(16000).optional().describe("op=show: maximum characters per excerpt."),
      file: z.string().optional().describe("op=show: which file of the example to read (default: the main source)."),
      technique: z.string().optional().describe("op=show: extract ONE marked technique block whose HARDWARE IDIOM header matches this string (case-insensitive substring), instead of the whole file."),
      // legacy snippets passthrough
      mode: z.enum(["list", "get", "getAll"]).default("list").describe("op=snippets: 'list' (names), 'get' (one, needs snippetName), 'getAll' (joined)."),
      snippetName: z.string().optional().describe("op=snippets mode:'get': snippet name."),
      language: z.string().optional().describe("op=snippets/copySnippets: filter 'c' | 'asm'."),
      outputPath: z.string().optional().describe("op=snippets mode:'getAll': write the joined snippets here (or inline:true)."),
      inline: z.boolean().default(false).describe("op=snippets mode:'getAll': return `combined` inline."),
      destinationDir: z.string().optional().describe("op=copySnippets: directory to write snippets into."),
      include: z.array(z.string()).optional().describe("op=copySnippets: whitelist of snippet names."),
    },
    safeTool(async (args) => {
      switch (args.op) {
        case "list": {
          const platforms = args.platform ? [args.platform] : Object.keys(TEMPLATES);
          const examples = [];
          for (const p of platforms) {
            const t = TEMPLATES[p];
            if (!t) continue;
            for (const id of Object.keys(t)) examples.push(exampleEntry(p, id, t[id]));
          }
          // Games first (the forkable starting points), references after.
          examples.sort((a, b) => (a.kind === b.kind ? Number(a.genre==="3d") - Number(b.genre==="3d") || a.example.localeCompare(b.example) : a.kind === "game" ? -1 : 1));
          const guide = args.platform && TEMPLATES[args.platform] && starterGuide(args.query,TEMPLATES[args.platform]);
          if (guide) {
            const index = examples.findIndex(e => e.example === args.platform+"/"+guide.template);
            if (index > 0) examples.unshift(...examples.splice(index,1));
          }
          const suggestion = examples.length ? {
            fork:{op:"fork",example:examples[0].example,name:"MyGame",path:"/absolute/path/to/MyGame"},
            ...(guide ? {adapt:guide.advice} : {}),
          } : {};
          if (args.slim ?? small) {
            const rows = examples.map(({example,description,players,language}) =>
              args.platform ? {example,description,players,language} : {example});
            return jsonContent({
              count:rows.length, examples:rows,
              ...suggestion,
              hint:"Use platform and query to find the closest game. Use slim:false for mechanics and techniques.",
            });
          }
          return jsonContent({
            count: examples.length,
            ...suggestion,
            doctrine: "Replace the fork fields with the closest example ID, your game name and a new absolute project path. Use op:'show' to inspect other examples. " +
              "Ranked: nearest fork alone > fork + one graft > fork + many grafts - prefer the leftmost that gets your game made.",
            uncoveredGenres: UNCOVERED_GENRE_GUIDANCE,
            examples,
          });
        }
        case "fork": {
          const { platform, template } = resolveExampleId(args);
          if (!args.name || !args.path) throw new Error("examples({op:'fork'}): `name` and `path` are required (your game's name + where to create it).");
          if (!TEMPLATES[platform]?.[template]) {
            const have = TEMPLATES[platform] ? Object.keys(TEMPLATES[platform]).join(", ") : "(no examples for this platform)";
            throw new Error(`examples({op:'fork'}): no example '${platform}/${template}'. This platform has: ${have}.`);
          }
          const result = await createProjectImpl({
            platform, template, name: args.name, path: args.path, title: args.title,
            overwrite: args.overwrite, verbose: args.verbose,
          });
          // Rename the game THROUGH: where the example carries a GAME_TITLE
          // define, stamp the new name so the title screen says YOUR game
          // (identity transfer is the cheap defense against base-game-concept
          // leakage - an agent working on "CAVERN RUN" treats leftover shmup
          // scoring as a bug in ITS game).
          let titleStamped = false;
          try {
            const fs = await import("node:fs/promises");
            const path = await import("node:path");
            const stamp = String(args.name).toUpperCase().replace(/[^A-Z0-9 \-]/g, "").slice(0, 16) || "MY GAME";
            for (const f of result.files ?? []) {
              if (!/\.(c|h|s|asm)$/i.test(f)) continue;
              const fp = path.join(result.path, f);
              let src;
              try { src = await fs.readFile(fp, "utf-8"); } catch { continue; }
              const re = /(#define\s+GAME_TITLE\s+")[^"]*(")/;
              if (re.test(src)) {
                await fs.writeFile(fp, src.replace(re, `$1${stamp}$2`), "utf-8");
                titleStamped = true;
              }
            }
          } catch { /* best-effort; the fork itself succeeded */ }
          const {basename} = await import("node:path");
          const edit = await recordStarter(result.path,basename(result.sourceFile),result.files.includes("game.h") ? "game.h" : null);
          return jsonContent({
            ...result, edit,
            ...(small && TEMPLATES[platform][template].orchard ?
              {testGameplay:{output:"run",platform,path:result.path,verify:"catch"}} : {}),
            forkedFrom: `${platform}/${template}`,
            template,
            ...(CANONICAL_GENRES.includes(template) ? { genre: template } : {}),
            ...(titleStamped ? { gameTitle: true } : {}),
            note: `Forked ${platform}/${template}. This is a baseline. Edit gameplay before delivery. Run build(testGameplay) and inspect gameplay.passed or review.passed. Adapt the replay to changed rules. Use verifyDelivery with your actual outputPath.`,
          });
        }
        case "show": {
          const { platform, template } = resolveExampleId(args);
          const tmpl = TEMPLATES[platform]?.[template];
          if (!tmpl) {
            const have = TEMPLATES[platform] ? Object.keys(TEMPLATES[platform]).join(", ") : "(none)";
            throw new Error(`examples({op:'show'}): no example '${platform}/${template}'. This platform has: ${have}.`);
          }
          const fs = await import("node:fs/promises");
          const path = await import("node:path");
          const { fileURLToPath } = await import("node:url");
          const baseDir = path.dirname(fileURLToPath(import.meta.url));
          const plugin = pluginFor(platform);
          const pkg = plugin && await ensureInstalled(plugin);
          const exDir = pkg ? path.join(pkg, "examples") : path.resolve(baseDir, "..", "..", "..", "examples");
          // Default file = the template's `main` source (relative to
          // examples/<platform>/). An explicit `file` resolves the same way.
          const rel = args.file ?? tmpl.main;
          if (template === "3d") {
            const source = await foxSource(platform,rel);
            return jsonContent({example:platform+"/3d",file:rel,...sourcePage(args,"source",source)});
          }
          if (tmpl.orchard && ["game.h","art.h","main.c"].includes(rel)) {
            const source = await orchardSource(platform,rel);
            return jsonContent({example:platform+"/"+template,file:rel,...sourcePage(args,"source",source)});
          }
          if (!rel) throw new Error(`examples({op:'show'}): example '${platform}/${template}' has no default source - pass the file arg.`);
          // Only resolve exact catalog destinations. Never join a caller-supplied
          // file path to the plugin runtime directory.
          const header = pkg && args.file && /\.(h|inc)$/i.test(rel) &&
            tmpl.runtime?.find(item => item.dst === rel);
          if (header) {
            const source = await fs.readFile(path.join(pkg, "src", "platforms", platform, header.src), "utf8");
            return jsonContent({ example: `${platform}/${template}`, file:rel, ...sourcePage(args,"source",source) });
          }
          const fp = path.resolve(exDir, platform, rel);
          if (!fp.startsWith(path.join(exDir, platform) + path.sep)) throw new Error("examples({op:'show'}): file path escapes the examples directory.");
          let text;
          try { text = await fs.readFile(fp, "utf-8"); }
          catch { throw new Error(`examples({op:'show'}): can't read '${rel}' for ${platform}/${template}.`); }
          if (args.technique) {
            const blocks = extractMarkedBlocks(text).filter((b) => b.kind === "HARDWARE IDIOM");
            const hit = blocks.find((b) => b.header.toLowerCase().includes(args.technique.toLowerCase()));
            if (!hit) {
              return jsonContent({
                example: `${platform}/${template}`, technique: args.technique, found: false,
                availableTechniques: blocks.map((b) => b.header),
                note: blocks.length
                  ? "No HARDWARE IDIOM block matches - availableTechniques lists this file's blocks."
                  : "This example has no marked technique blocks yet (markers land as games reach the Complete Game Contract). op:'show' without `technique` returns the whole file.",
              });
            }
            return jsonContent({
              example: `${platform}/${template}`, technique: hit.header, found: true,
              ...sourcePage(args,"code",hit.body),
              note: "The block header states its DEPENDENCIES (interrupt hooks, memory regions, register modes) - satisfy those in your game before transplanting the code.",
            });
          }
          const headers = plugin && tmpl.runtime?.map(f => f.dst).filter(f => /\.(h|inc)$/i.test(f));
          return jsonContent({ example: `${platform}/${template}`, file: rel, ...sourcePage(args,"source",text),
            ...(headers?.length ? { headers, hint:"Fork this example to include these headers. Use op=show with file to read one." } : {}) });
        }
        case "snippets":
          return await starterSnippetsCore({ ...args, name: args.snippetName });
        case "copySnippets": {
          if (!args.destinationDir) throw new Error("examples({op:'copySnippets'}): `destinationDir` is required.");
          return await copyStarterSnippetsCore({ ...args, overwrite: args.overwrite ?? true });
        }
        default: throw new Error(`examples: unknown op '${args.op}'`);
      }
    }),
  );

  // patchGbHeader was folded into romPatch({op:'gbHeader'}) (rom-id.js) - it's a
  // ROM-file patch op, same family as romPatch's other ops, not a scaffold tool.
}

// Glue that must also run in a browser / Web Worker (romdev-core-host's
// bytes-only path), i.e. whatever the 2D-core recipes and EM_CLI_FLAGS link
// with `-s ENVIRONMENT=node,web,worker`. A rebuild with `ENVIRONMENT=node`
// alone hard-codes ENVIRONMENT_IS_NODE=true and the glue then dies on
// `await import("module")` outside Node - refuse to publish that.
// (NODERAWFS builds, GPU cores and the gcc-family wraps stay node-only.)
export const BROWSER_GLUE = {
  "romdev-core-bluemsx": ["bluemsx_libretro.js"],
  "romdev-core-bsnes": ["bsnes_libretro.js"],
  "romdev-core-fake08": ["fake08_libretro.js"],
  "romdev-core-fceumm": ["fceumm_libretro.js"],
  "romdev-core-gambatte": ["gambatte_libretro.js"],
  "romdev-core-gametank": ["gametank_libretro.js"],
  "romdev-core-geargrafx": ["geargrafx_libretro.js"],
  "romdev-core-gpgx": ["genesis_plus_gx_libretro.js"],
  "romdev-core-handy": ["handy_libretro.js"],
  "romdev-core-prosystem": ["prosystem_libretro.js"],
  "romdev-core-vice": ["vice_x64_libretro.js"],
  "romdev-platform-atari2600": ["stella2014_libretro.js", "dasm.js"],
  "romdev-platform-gba": ["mgba_libretro.js"],
  "romdev-platform-snes": ["snes9x_libretro.js", "asar.js", "tcc816.js", "wla-65816.js", "wlalink.js"],
  "romdev-toolchain-cc65": ["ca65.js", "cc65.js", "da65.js", "ld65.js"],
  "romdev-toolchain-m68k-gcc": ["sjasm.js"],
  "romdev-toolchain-rgbds": ["rgbasm.js", "rgbfix.js", "rgblink.js"],
  "romdev-toolchain-sdcc": ["mcpp.js", "sdasgb.js", "sdasz80.js", "sdcc.js", "sdld.js"],
};

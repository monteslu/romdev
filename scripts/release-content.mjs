import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

// MEGA65 Open ROMs, C-BIOS and public-domain libdragon boot blocks.
// A filename alone cannot identify a redistributable firmware replacement.
const pins = {
  "romdev-core-vice": {
    "roms/basic-901226-01.bin": "54a1464b4b27c9dc61bbd62a818fdd12ec99af9089111005a5add0ad0e6bd5ec",
    "roms/chargen-901225-01.bin": "5e3451466841b93df7e01e4b635b07b8d8633351bae483b1961d96b3131186e7",
    "roms/kernal-901227-03.bin": "88e86ed3d0c710edab8f90ad146faa8de1ead11f43494b176c7b54724ca721c6"
  },
  "romdev-core-bluemsx": {
    "bios/Machines/MSX - C-BIOS/cbios_logo_msx1.rom": "0859615554861142a8262354e1347e67a45016448322f8180f24ea1976a368d2",
    "bios/Machines/MSX - C-BIOS/cbios_main_msx1.rom": "b7cec7c09c4381675050313e822f3e1fe5af07ee83ee58a2fb304afab2f5c8aa",
    "bios/Machines/MSX2 - C-BIOS/cbios_logo_msx2.rom": "ba26b4fa1f47912351dedfb26f883c55d0ec370ca96f745d6fc808bcafe8141d",
    "bios/Machines/MSX2 - C-BIOS/cbios_main_msx2.rom": "0172ae8c78d7164fd2283214e6702ca8812574ec2e1299a3d10096b91c6cfea2",
    "bios/Machines/MSX2 - C-BIOS/cbios_sub.rom": "fa89daa803d4f1f284c530d3e396a3a88ce74f3a45c459339c6ed154f2d836df",
    "bios/Machines/MSX2+ - C-BIOS/cbios_logo_msx2+.rom": "3436ed432f8afca2da51e004b895f6e7d3120fbb43ba45e864cc5a4af7e17754",
    "bios/Machines/MSX2+ - C-BIOS/cbios_main_msx2+.rom": "ca2814c8f28d745fba3ba0730d63c29ceb1e18da10747582735dc95d99a11aa1",
    "bios/Machines/MSX2+ - C-BIOS/cbios_music.rom": "8b4adaea1893d8176f32f64fbb87603663b070ee7c0c3f028d141a37d7ed4bc4",
    "bios/Machines/MSX2+ - C-BIOS/cbios_sub.rom": "fa89daa803d4f1f284c530d3e396a3a88ce74f3a45c459339c6ed154f2d836df"
  },
  "romdevtools": {
    "src/platforms/n64/boot/compat.ipl3": "f522db2e31a701f82597f399e76d55c9487760d015aff9d90176b463ae39a068",
    "src/platforms/n64/boot/dev.ipl3": "8bb809b39fd8e6b2df35eded231e7a508bb0cdfab61c10ee3cb9228b5088cf14"
  }
};
const images = /\.(nes|fds|sfc|smc|gb|gbc|gba|nds|sms|gg|gen|smd|32x|pce|z64|n64|v64|iso|cue|chd|cdi|gdi|a26|a78|lnx|rom|bios|ipl3|cso|zso|pbp|prx|srm|sav|state|ppst|p2s|mcr|ps2|d64|adf|atr|car|mdf|rvz|wbfs)$/i;
const home = /\/(?:home|Users)\/[A-Za-z0-9_.-]+\/|[A-Za-z]:\\Users\\[A-Za-z0-9_.-]+\\/;
const secret = /-----BEGIN (?:OPENSSH |RSA |EC )?PRIVATE KEY-----|github_pat_[A-Za-z0-9_]{60,}|npm_[A-Za-z0-9]{36}|gh[pousr]_[A-Za-z0-9]{36}/;

export function checkReleaseContent(name, root, files) {
  const errors = [];
  const expected = Object.hasOwn(pins, name) ? pins[name] : {};
  const entries = new Set(files.map(f => f.split(path.sep).join("/")));
  for (const rel of Object.keys(expected)) {
    if (!entries.has(rel)) errors.push("missing pinned firmware " + rel);
  }
  const required = {
    "romdev-core-vice": ["roms/COPYING", "roms/COPYING.LESSER", "roms/README.md"],
    "romdev-core-bluemsx": Object.keys(expected).map(f => path.posix.dirname(f) + "/cbios.txt"),
    romdevtools: ["src/platforms/n64/boot/LICENSE-libdragon.md"],
    romdev_game_codes: ["LICENSE", "LICENSE-DATA", "README.md"],
  };
  if (Object.hasOwn(required, name)) for (const rel of new Set(required[name]))
    if (!entries.has(rel)) errors.push("missing attribution " + rel);
  for (const rel of entries) {
    const file = path.join(root, rel);
    if (statSync(file).size > 512 * 1024 * 1024) {
      errors.push("oversized file needs review " + rel);
      continue;
    }
    const bytes = readFileSync(file);
    if (Object.hasOwn(expected, rel)) {
      if (createHash("sha256").update(bytes).digest("hex") !== expected[rel])
        errors.push("unexpected firmware digest " + rel);
    } else if (images.test(rel) || /^(?:bios|roms)\/.*\.bin$/i.test(rel) ||
               bytes.toString("latin1", 32769, 32774) === "CD001" ||
               bytes.toString("latin1", 0, 8) === "MComprHD") {
      errors.push("disc, cartridge, firmware or save " + rel);
    }
    const text = bytes.toString("latin1");
    if (home.test(text)) errors.push("user home path in " + rel);
    if (secret.test(text) || /(^|\/)(\.env(\..*)?|\.npmrc|id_rsa|id_ed25519)$/i.test(rel))
      errors.push("possible credential in " + rel);
  }
  return errors;
}

// Cartridge timing and controls from retro-3d-ridge. Variants share a core.
export const ridgeTargets = {
  atari2600: {
    views: 28,
    stepFrames: 16,
    framesPerView: 9,
    controls:
      "Joystick moves, Fire jumps, Fire + Left/Right turns, Reset restarts. Only the nearest remaining crystal is shown.",
  },
  sms: {
    views: 128,
    stepFrames: 8,
    framesPerView: 2,
    controls: "D-pad walks, 1 jumps, 2 turns, Left + 2 reverses, both buttons restart.",
  },
  nes: {
    views: 60,
    aerialViews: 3,
    stepFrames: 8,
    framesPerView: 4,
    controls: "D-pad moves, A jumps, B turns, Left+B reverses, Select toggles aerial mode, Start resets.",
  },
  snes: {
    views: 60,
    stepFrames: 16,
    framesPerView: 3,
    controls: "D-pad moves, A jumps, B or R turns, L reverses, Start resets.",
  },
  gbc: {
    views: 64,
    stepFrames: 8,
    framesPerView: 4,
    controls: "D-pad walk, A jump, B/Select rotate, Start restart. Collect seven gems.",
  },
  atari7800: {
    views: 30,
    stepFrames: 16,
    framesPerView: 8,
    controls: "D-pad moves, A jumps, B turns, Left+B reverses, A+B resets.",
  },
  pce: {
    views: 60,
    stepFrames: 8,
    framesPerView: 3,
    controls:
      "D-pad moves, I (A) jumps, II (B) rotates, Left + II reverses rotation. Run resets. Collect seven crystals.",
  },
  c64: {
    views: 60,
    stepFrames: 8,
    framesPerView: 3,
    controls:
      "Joystick port 2 moves, Fire (B) jumps, Fire + Down rotates, add Left to reverse. After seven crystals, Fire + Up resets.",
  },
  genesis: {
    views: 64,
    stepFrames: 8,
    framesPerView: 5,
    controls:
      "D-pad walk, A/C rotate, B jump, Start restart. RetroPad y/b/a correspond to A/B/C. Collect seven gems.",
  },
  gb: {
    views: 64,
    stepFrames: 8,
    framesPerView: 5,
    controls: "D-pad walk, A jump, B/Select rotate, Start restart. Collect seven gems.",
  },
  amiga: {
    views: 32,
    stepFrames: 16,
    framesPerView: 8.84375,
    controls: "Joystick moves, Fire jumps, Fire + Right/Left rotates, Fire + Down restarts.",
  },
  lynx: {
    views: 48,
    stepFrames: 10,
    framesPerView: 5,
    controls: "D-pad walks, A jumps, B rotates, Left+B reverses, A+B resets.",
  },
  gg: {
    views: 128,
    stepFrames: 8,
    framesPerView: 2,
    controls: "D-pad walks, 1 jumps, 2 turns, Left + 2 reverses, both buttons restart.",
  },
  gba: {
    views: 128,
    stepFrames: 8,
    framesPerView: 2,
    controls: "D-pad walks, A jumps, B or R turns, Left+B or L reverses, Start resets.",
  },
  mac: {
    views: 40,
    stepFrames: 8,
    framesPerView: 8,
    controls: "D-pad walks, A jumps, B rotates, Left+B reverses, Start resets.",
  },
  msx: {
    views: 60,
    stepFrames: 8,
    framesPerView: 4,
    controls: "D-pad walks, A jumps, B rotates, Left+B reverses, A+B resets.",
  },
  msx2: {
    views: 60,
    stepFrames: 8,
    framesPerView: 4,
    controls: "D-pad walks, A jumps, B rotates, Left+B reverses, A+B resets.",
  },
  maccolor: {
    views: 48,
    stepFrames: 6,
    framesPerView: 6,
    controls: "D-pad walks, A jumps, B rotates, Left+B reverses, Start resets.",
  },
  gametank: {
    views: 96,
    stepFrames: 8,
    framesPerView: 2,
    controls: "D-pad walks, A rotates, Left+A reverses, B or C jumps, Start resets.",
  },
  atari5200: {
    views: 60,
    stepFrames: 8,
    framesPerView: 3,
    controls: "Stick walks, lower trigger jumps, upper trigger turns, Left + upper reverses, both restart.",
  },
};

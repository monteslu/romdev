// getInputLayout - return per-platform input register/protocol info plus
// the libretro→hardware id mapping. Lets agents writing asm input handlers
// know exactly what each bit/id means.

import { FACE_BUTTON_MAP } from "romdev-core-host/types.js";

// sync32's spatial face-button map ships in romdev-core-host >= 0.12.0. Fill
// it in here for an older pinned host so input({op:'set', ports:[{east:true}]})
// resolves instead of silently pressing nothing.
if (!FACE_BUTTON_MAP.sync32) FACE_BUTTON_MAP.sync32 = { north: "x", east: "a", south: "b", west: "y" };
if (!FACE_BUTTON_MAP.pico8) FACE_BUTTON_MAP.pico8 = { east: "a", south: "b" };

// Keep these consoles usable with a pinned core host from before these mappings.
FACE_BUTTON_MAP.n64 ??= { south: "b", west: "y" };
for (const id of ["ps1", "dreamcast", "saturn"]) {
  FACE_BUTTON_MAP[id] ??= { north: "x", east: "a", south: "b", west: "y" };
}

FACE_BUTTON_MAP.mac ??= { south: "b", east: "a", west: "y" };
FACE_BUTTON_MAP.amiga ??= { south: "b" };
FACE_BUTTON_MAP.atari5200 ??= { east:"a", south:"b" };
FACE_BUTTON_MAP.atari800 ??= { south:"b" };
const HARDWARE_LAYOUTS = {
  atari800: {
    register:"PORTA ($D300), TRIG0 ($D010), CONSOL ($D01F)",
    protocol:"Digital joystick in port 1",
    readSequence:"Read PORTA bits 0..3 for up, down, left, right. Read TRIG0 bit 0 for fire.",
    note:"Active low. RetroPad b fires. CONSOL bits 0..2 read Start, Select and Option.",
    faceButtons:FACE_BUTTON_MAP.atari800,
  },
  atari5200: {
    register:"POT0/POT1 ($E800/$E801), TRIG0 ($C010)",
    protocol:"POKEY potentiometers and GTIA trigger",
    readSequence:"Strobe POTGO ($E80B), allow the scan to finish, then read horizontal and vertical values. TRIG0 bit 0 is active low.",
    note:"Use a for Fire 1, b for Fire 2 and the D-pad to steer.",
    faceButtons:FACE_BUTTON_MAP.atari5200,
  },
  mac: {
    register: "KeyMap ($174)",
    protocol: "GetKeys (A976)",
    readSequence: "Read the 16-byte map. Left/right use byte 15 masks 8/16, Space uses byte 6 mask 2.",
    note: "Port 0 maps b to Space, a to W and y to Shift.",
    faceButtons: FACE_BUTTON_MAP.mac,
  },
  amiga: {
    register: "JOY1DAT ($DFF00C), CIA-A PRA ($BFE001)",
    protocol: "Joystick in Amiga port 2",
    readSequence: "Right is bit 1, left bit 9. XOR bits 1 and 0 for down, 9 and 8 for up.",
    note: "Fire is active low on CIA-A bit 7. Use b on RetroPad port 0.",
    faceButtons: FACE_BUTTON_MAP.amiga,
  },
  saturn: {
    register: "SMPC PDR1 ($20100075), buttons() in arcade.h",
    protocol: "Saturn digital pad, direct mode",
    strobe: "Set DDR1 ($20100079) to $60. Write $20 then $40 to PDR1 to select each bank.",
    readSequence: "Invert the low nibble after each write. Combine directions with the second nibble shifted left four bits.",
    bitOrder: ["Up", "Down", "Left", "Right", "B", "C", "A", "Start"],
    note: "Low bit first in the starter mask. Use start to play and b for Saturn A. Buttons a and r map to Saturn B and C. All three trigger ACTION.",
    faceButtons: FACE_BUTTON_MAP.saturn,
  },
  n64: {
    register: "n64_pad() in n64.h",
    protocol: "Joybus",
    strobe: "The helper sends a controller read through SI to the PIF.",
    readSequence: "Read once per game tick. The helper also converts the analog stick to direction bits.",
    bitOrder: ["A", "B", "Z", "Start", "Up", "Down", "Left", "Right", "-", "-", "L", "R", "C-Up", "C-Down", "C-Left", "C-Right"],
    note: "High bit first. Use start to play, b for N64 A (PAD_ACTION), y for B (PAD_ALT), l2 for Z. The racing example also accepts up for throttle.",
    faceButtons: FACE_BUTTON_MAP.n64,
  },
  ps1: {
    register: "psx_pad() in psx.h",
    protocol: "SIO",
    strobe: "The helper polls the digital pad through the serial port.",
    readSequence: "Test the returned active-high mask with PAD_* constants.",
    bitOrder: ["Select", "-", "-", "Start", "Up", "Right", "Down", "Left", "L2", "R2", "L1", "R1", "Triangle", "Circle", "Cross", "Square"],
    note: "Low bit first. Use start to play, b for Cross (PAD_ACTION), y for Square (PAD_ALT), a for Circle and x for Triangle.",
    faceButtons: FACE_BUTTON_MAP.ps1,
  },
  dreamcast: {
    register: "dc_pad() in dc.h",
    protocol: "Maple DMA",
    strobe: "Request controller data on port A.",
    readSequence: "dc_pad() inverts the reply. Test DC_BTN_* on the returned word. arcade.h supplies held and pressed.",
    bitOrder: ["C", "B", "A", "Start", "Up", "Down", "Left", "Right", "-", "Y", "X"],
    note: "Low bit first. Use start to play, b for Dreamcast A, a for B, y for X and x for Y. dc_pad() returns digital buttons only.",
    faceButtons: FACE_BUTTON_MAP.dreamcast,
  },
  pico8: {
    register: "btn(index, player) / btnp(index, player)",
    protocol: "Lua API",
    strobe: "FAKE-08 samples the joypad for the cart.",
    readSequence: "Use btn(0) for held left and btnp(4) for an O press with repeat.",
    bitOrder: ["left", "right", "up", "down", "O", "X"],
    note: "Player 0 uses port 0. FAKE-08 maps libretro b to O (4) and a to X (5).",
    faceButtons: FACE_BUTTON_MAP.pico8,
  },
  sync32: {
    register: "none - a game calls api->pad(port, &pad) and reads pad.buttons (uint16_t) + pad.lx/ly (int8_t sticks) + pad.connected",
    protocol: "api-struct",
    strobe: "No strobe and no register: the console polls the pad for you; api->pad() returns the state sampled for this frame.",
    readSequence: "s32_pad_t pad; api->pad(0, &pad); if (pad.buttons & S32_PAD_A) jump(); - edge-detect yourself by keeping last frame's word (pressed = now & ~prev).",
    bitOrder: ["UP 0x0001", "DOWN 0x0002", "LEFT 0x0004", "RIGHT 0x0008", "START 0x0010", "SELECT 0x0020", "L 0x0100", "R 0x0200", "A 0x1000", "B 0x2000", "X 0x4000", "Y 0x8000"],
    note: "Bits are the S32_PAD_* constants in sync32.h (platform({op:'doc', platform:'sync32', name:'abi'})). The s32core libretro frontend maps by NAME, not position: libretro a→S32_PAD_A (0x1000), b→S32_PAD_B (0x2000), x→S32_PAD_X, y→S32_PAD_Y, l/r→S32_PAD_L/R, start/select/dpad→their bits. So input({op:'set', ports:[{a:true}]}) is what a cart reads as S32_PAD_A. Playtest window keyboard (the romdev default binding): arrows = dpad, Z = libretro b (S32_PAD_B), X = libretro a (S32_PAD_A), A = libretro y, S = libretro x, Q/W = l/r, Enter = start, RShift = select; ESC closes the window. Port 0..3 are the four pads; pad.connected==0 means nothing plugged in that port.",
    faceButtons: FACE_BUTTON_MAP.sync32,
  },
  nes: {
    register: "$4016 (port 1), $4017 (port 2)",
    protocol: "strobe-and-shift",
    strobe: "Write 1 then 0 to $4016 to latch button state.",
    readSequence: "Each read of $4016 returns the next button in bit 0. Read 8 times.",
    bitOrder: ["A", "B", "Select", "Start", "Up", "Down", "Left", "Right"],
    note: "Bit 0 of each read is the button state. After 8 reads with `lsr ; rol keydown`, keydown holds A in bit 7 ... Right in bit 0.",
    faceButtons: FACE_BUTTON_MAP.nes,
  },
  gb: {
    register: "$FF00 (P1/JOYP)",
    protocol: "row-select",
    strobe: "Write bit 5 low to select directions, bit 4 low to select buttons.",
    readSequence: "Bits 0-3 read low when the corresponding button in the selected row is pressed.",
    bitOrder: [
      "Right/A (bit 0)",
      "Left/B (bit 1)",
      "Up/Select (bit 2)",
      "Down/Start (bit 3)",
    ],
    note: "Active-low. Bit 0 with directions selected = Right; with buttons selected = A.",
    faceButtons: FACE_BUTTON_MAP.gb,
  },
  gbc: {
    register: "$FF00 (P1/JOYP)",
    protocol: "row-select",
    strobe: "Same as Game Boy. CGB adds nothing here.",
    readSequence: "Same as Game Boy.",
    bitOrder: ["Right/A", "Left/B", "Up/Select", "Down/Start"],
    faceButtons: FACE_BUTTON_MAP.gbc,
  },
  snes: {
    register: "$4016 (port 1), $4017 (port 2)",
    protocol: "strobe-and-shift",
    strobe: "Write 1 then 0 to $4016. Same protocol as NES, 16 reads.",
    readSequence: "16 reads per port - first 12 are buttons, last 4 are device-id padding.",
    bitOrder: [
      "B", "Y", "Select", "Start",
      "Up", "Down", "Left", "Right",
      "A", "X", "L", "R",
      "(0)", "(0)", "(0)", "(1)",
    ],
    faceButtons: FACE_BUTTON_MAP.snes,
  },
  genesis: {
    register: "$A10003 (port 1), $A10005 (port 2)",
    protocol: "select-line",
    strobe: "TH bit (bit 6) of CTRL register selects which set of buttons is read.",
    readSequence: "TH=0: read Up/Down/0/0/A/Start. TH=1: read Up/Down/Left/Right/B/C. 6-button pad uses extra TH transitions.",
    bitOrder: ["Up", "Down", "Left/0", "Right/0", "B/A", "C/Start"],
    note: "Bit positions vary by TH state. genesis_plus_gx maps the Genesis face buttons A/B/C onto libretro Y/B/A respectively - so to PRESS a Genesis button via input({op:'set'}): Genesis A → input({op:'set', ports:[{y:true}]}) (or spatial {west:true}), Genesis B → {b:true} (spatial {south:true}), Genesis C → {a:true} (spatial {east:true}). NOTE the inversion: libretro 'a' is Genesis C, NOT Genesis A. (libretro 'C' doesn't exist; the 6-button pad's X/Y/Z map to libretro x/north/l.) Use pressButton({button:'c'}) for the Genesis-native alias, or getInputLayout's faceButtons. Verified empirically against genesis_plus_gx 2026-06-05.",
    faceButtons: FACE_BUTTON_MAP.genesis,
  },
  atari2600: {
    register: "SWCHA ($280), INPT4/INPT5 (fire buttons)",
    protocol: "direct-read",
    strobe: "None - bits are wired directly.",
    readSequence: "SWCHA: high nibble = player 1 directions (active-low). INPT4 bit 7 = player 1 fire (active-low).",
    bitOrder: ["P1 Right", "P1 Left", "P1 Down", "P1 Up", "P2 Right", "P2 Left", "P2 Down", "P2 Up"],
    note: "One fire button per player. Active-low everywhere.",
    faceButtons: FACE_BUTTON_MAP.atari2600,
  },
  c64: {
    register: "$DC00 (CIA1 PRA, port 2) and $DC01 (PRB, port 1)",
    protocol: "direct-read",
    strobe: "None.",
    readSequence: "Bits 0-4 are Up/Down/Left/Right/Fire, active-low.",
    bitOrder: ["Up", "Down", "Left", "Right", "Fire"],
    faceButtons: FACE_BUTTON_MAP.c64,
    // The C64 needs more than joystick: many games use KEYBOARD setup screens
    // (F1=1 player, RUN/STOP, SPACE/RETURN) before joystick gameplay starts.
    keyboard: {
      note: "C64 games often need keyboard input to START (F1 to pick 1 player, fire/RETURN to begin). Joystick alone can't pass these. Use input({op:'pressKey', key}) for a single key, input({op:'typeText', text}) to type a string (LOAD/RUN/filenames).",
      keys: ["f1", "f3", "f5", "f7", "return", "space", "run/stop", "ctrl", "cbm", "home", "down", "right", "lshift", "rshift", "0-9", "a-z"],
    },
    joyport: {
      note: "The RetroPad drives ONE C64 joystick port at a time. Default is port 2 (most games). Use input({op:'joyport'}) to read it, input({op:'joyport', joyport:1|2}) to switch.",
      default: 2,
    },
  },
  sms: {
    register: "I/O port $DC (controllers, read via `in a,($DC)`) and $DD (port 2 high bits + reset)",
    protocol: "direct-read",
    strobe: "None - the SMS reads controller bits directly from the Z80 I/O port.",
    readSequence: "$DC: bit0 P1 Up, bit1 P1 Down, bit2 P1 Left, bit3 P1 Right, bit4 P1 button 1 (TL), bit5 P1 button 2 (TR), bits6-7 P2 Up/Down. $DD: bits0-3 P2 Left/Right/TL/TR, bit6 reset. ALL ACTIVE-LOW (0 = pressed).",
    bitOrder: ["P1 Up", "P1 Down", "P1 Left", "P1 Right", "P1 Button1", "P1 Button2", "P2 Up", "P2 Down"],
    note: "Active-low: a pressed button reads 0. Two face buttons per pad (1=TL, 2=TR); no Start on the SMS pad (the console has a physical Pause button wired to the Z80 NMI). genesis_plus_gx maps button 1 (TL) → libretro 'b' and button 2 (TR) → libretro 'a' (NOTE the inversion: input({op:'set', ports:[{a:true}]}) presses button 2, not button 1). Spatial names are correct: west→button 1, east→button 2. pressButton({button:'1'|'2'}) takes the printed labels. Verified vs gpgx 2026-06-05.",
    faceButtons: FACE_BUTTON_MAP.sms,
  },
  gg: {
    register: "I/O port $DC (D-pad + buttons 1/2) and $00 (START button, bit 7)",
    protocol: "direct-read",
    strobe: "None - same VDP/controller chip as the SMS, read directly from Z80 I/O.",
    readSequence: "$DC: bit0 Up, bit1 Down, bit2 Left, bit3 Right, bit4 button 1, bit5 button 2 - all active-low. The Game Gear's extra START button is bit 7 of port $00 (also active-low).",
    bitOrder: ["Up", "Down", "Left", "Right", "Button1", "Button2"],
    note: "Active-low. Handheld single controller. START is at port $00 bit 7, NOT in $DC. genesis_plus_gx maps button 1 → libretro 'b' and button 2 → libretro 'a' (same inversion as SMS - input({op:'set', ports:[{a:true}]}) presses button 2), START → 'start'. Spatial names are correct: west→button 1, east→button 2. Verified vs gpgx 2026-06-05.",
    faceButtons: FACE_BUTTON_MAP.gg,
  },
  atari7800: {
    register: "SWCHA ($0280, RIOT - directions), INPT0/INPT1 (2-button ProLine fire) OR INPT4/INPT5 (1-button/2600-compat fire), CTLSWA/CTLSWB ($0281/$0283) to select mode",
    protocol: "direct-read",
    strobe: "None for directions. The fire-button read DEPENDS on controller mode: a 2-button ProLine pad reads fire via INPT0 (right/button 2/libretro 'a') + INPT1 (left/button 1/libretro 'b') when the port is driven; a 1-button or 2600-style joystick reads fire via INPT4/INPT5. Set the CTLSWx mode bits accordingly before reading. (Default boot is 1-BUTTON mode - both 'a' and 'b' collapse onto INPT4 until you enable 2-button mode by driving CTLSWB bit2.)",
    readSequence: "SWCHA: high nibble = player 1 directions (active-low: bit7 Right, bit6 Left, bit5 Down, bit4 Up). ProLine fire: INPT0/INPT1 bit 7 (the polarity flips with the port-drive state - verify against the emulator with memory({op:'read'})). 2600-compat fire: INPT4/INPT5 bit 7 (active-low).",
    bitOrder: ["P1 Right", "P1 Left", "P1 Down", "P1 Up", "P2 Right", "P2 Left", "P2 Down", "P2 Up"],
    note: "The 2-button-vs-1-button fire path is the #1 7800 input footgun - if fire 'doesn't register', you're likely reading the wrong register for the pad mode. Directions are the SAME as the 2600 (shared RIOT SWCHA). libretro maps the two ProLine buttons onto JOYPAD 'a' → INPT0 (right/button 2) and 'b' → INPT1 (left/button 1), active-HIGH bit7 (confirmed empirically vs prosystem 2026-06-05 + Riot.c). NOTE: default boot is 1-BUTTON mode (SWCHB bit2 set) where BOTH 'a' and 'b' read via INPT4 (active-low) and INPT0/1 stay dead - enable 2-button mode (CTLSWB bit2 = output, SWCHB bit2 = 0) to split them. Verify empirically: drive holdInputs and memory({op:'read'}) the INPT register to confirm which bit moved.",
    faceButtons: FACE_BUTTON_MAP.atari7800,
  },
  lynx: {
    register: "Mikey JOYSTICK ($FCB0) - D-pad + A/B/Opt1/Opt2; SWITCHES ($FCB1) - Pause (bit 0)",
    protocol: "direct-read",
    strobe: "None - read the memory-mapped Mikey registers directly.",
    readSequence: "JOYSTICK ($FCB0): bit7 Up, bit6 Down, bit5 Left, bit4 Right, bit3 Opt1, bit2 Opt2, bit1 B (inner), bit0 A (outer). ACTIVE-HIGH (1 = pressed) - unlike most retro pads. SWITCHES ($FCB1) bit0 = Pause.",
    bitOrder: ["A", "B", "Opt2", "Opt1", "Right", "Left", "Down", "Up"],
    note: "Two gotchas: (1) buttons are ACTIVE-HIGH on the Lynx (1=pressed), opposite the active-low convention almost everywhere else. (2) The D-pad's physical Up/Down/Left/Right is RELATIVE TO SCREEN ROTATION - Mikey flips the direction bits when the screen is set to the flipped/left-handed orientation, so 'Up' in code may be physical-down on a rotated game. cc65's lynx target + the bundled lynx lib expose these via joy_read-style helpers. libretro maps A→'a', B→'b', Opt1/Opt2→'start'/'select', Pause→'select' (verify with holdInputs + memory({op:'read'}) at $FCB0).",
    faceButtons: FACE_BUTTON_MAP.lynx,
  },
  pce: {
    register: "Joypad port - strobe via the I/O port; the BIOS reads it for you",
    protocol: "strobe-and-scan",
    strobe: "The standard PCE pad is a 2-button pad (I and II) + Run + Select. A SEL/CLR strobe to the joyport latches the directions then the buttons; the cc65 pce target's joystick driver and the BIOS handle this.",
    readSequence: "After strobe: a nibble for D-pad (Up/Right/Down/Left) then a nibble for buttons (I, II, Select, Run). Active-low.",
    bitOrder: ["I", "II", "Select", "Run", "Up", "Right", "Down", "Left"],
    note: "libretro maps button I → 'a' (east), II → 'b' (west), Run → 'start', Select → 'select'. The cc65 `pce` target exposes JOY_BTN_1_MASK/JOY_BTN_2_MASK + direction masks in pce.h. 6-button Avenue Pad exists but the standard pad is 2-button.",
    faceButtons: FACE_BUTTON_MAP.pce,
  },
  msx: {
    register: "PSG (AY-3-8910) port A/B via the PPI - read via BIOS GTSTCK ($00D5) + GTTRIG ($00D8)",
    protocol: "bios-call",
    strobe: "None for the common path - call the BIOS: GTSTCK(n) returns the joystick/cursor direction (0-8), GTTRIG(n) returns the trigger state. Direct PSG reads are possible but the BIOS is the portable way.",
    readSequence: "GTSTCK: 0=center, 1-8 = the 8 compass directions (1=up, clockwise). GTTRIG: bit 7 set = trigger pressed. Trigger 1 = button 'a', trigger 2 = button 'b'.",
    bitOrder: ["Trigger1", "Trigger2", "Up", "Down", "Left", "Right"],
    note: "libretro maps trigger 1 → 'a' (east), trigger 2 → 'b' (west). The keyboard is also an input source on MSX (BIOS CHGET $009F / read the key matrix), but for games the joystick via GTSTCK/GTTRIG is the standard path. Port 0 = keyboard cursor + space; ports 1/2 = the joystick ports.",
    faceButtons: FACE_BUTTON_MAP.msx,
  },
};

const LIBRETRO_JOYPAD_IDS = {
  b: 0, y: 1, select: 2, start: 3,
  up: 4, down: 5, left: 6, right: 7,
  a: 8, x: 9, l: 10, r: 11,
  l2: 12, r2: 13, l3: 14, r3: 15,
};

// Per-platform mapping from button name → hardware register bit position
// (as it appears in the ROM-readable joypad register, NOT libretro's id).
// SNES read of $4218 returns a 16-bit value: button = (val & bit) != 0.
// NES read of $4016 returns 8 sequential bits: each `lda $4016 ; lsr a ;
// rol keydown` extracts one - bit-position here = byte position in that
// keydown register after 8 shifts.
//
// These are the bits a ROM ACTUALLY reads. The libretro JOYPAD ids above
// are protocol ids for setInput, NOT hardware bit positions. (Confusing
// the two is a classic footgun.)
const HARDWARE_BITS = {
  n64: {
    a: 0x8000, b: 0x4000, z: 0x2000, start: 0x1000,
    up: 0x800, down: 0x400, left: 0x200, right: 0x100, l: 0x20, r: 0x10,
    cUp: 8, cDown: 4, cLeft: 2, cRight: 1,
  },
  ps1: {
    select: 1, start: 8, up: 0x10, right: 0x20, down: 0x40, left: 0x80,
    l2: 0x100, r2: 0x200, l1: 0x400, r1: 0x800,
    triangle: 0x1000, circle: 0x2000, cross: 0x4000, square: 0x8000,
  },
  saturn: { up: 1, down: 2, left: 4, right: 8, b: 16, c: 32, a: 64, start: 128 },
  dreamcast: { b: 2, a: 4, start: 8, up: 0x10, down: 0x20, left: 0x40, right: 0x80, y: 0x200, x: 0x400 },
  sync32: { // the uint16 `buttons` word api->pad() fills; identical to sync32.h's S32_PAD_*
    up: 0x0001, down: 0x0002, left: 0x0004, right: 0x0008,
    start: 0x0010, select: 0x0020, l: 0x0100, r: 0x0200,
    a: 0x1000, b: 0x2000, x: 0x4000, y: 0x8000,
  },
  nes: { // 8-bit shift register; bit positions in the 8-bit keydown byte
    a: 0x80, b: 0x40, select: 0x20, start: 0x10,
    up: 0x08, down: 0x04, left: 0x02, right: 0x01,
  },
  snes: { // 16-bit auto-read at $4218
    b: 0x8000, y: 0x4000, select: 0x2000, start: 0x1000,
    up: 0x0800, down: 0x0400, left: 0x0200, right: 0x0100,
    a: 0x0080, x: 0x0040, l: 0x0020, r: 0x0010,
  },
  gb: { // $FF00 P1 register, active-low - bits 0-3
    // Note: row-select dependent. These are the bits READ when each row is selected.
    a: 0x01, b: 0x02, select: 0x04, start: 0x08,        // buttons row (bit 5 low)
    right: 0x01, left: 0x02, up: 0x04, down: 0x08,      // directions row (bit 4 low)
  },
  gbc: { // Same as gb
    a: 0x01, b: 0x02, select: 0x04, start: 0x08,
    right: 0x01, left: 0x02, up: 0x04, down: 0x08,
  },
  genesis: { // $A10003 - bit positions depend on TH state
    // TH=1 reads: bit 0=Up, 1=Down, 2=Left, 3=Right, 4=B, 5=C
    up: 0x01, down: 0x02, left: 0x04, right: 0x08, b: 0x10, c: 0x20,
    // TH=0 reads: bit 4=A, 5=Start
    a: 0x10, start: 0x20,
  },
  c64: { // CIA1 PRB ($DC01), active-low - bits 0-4
    up: 0x01, down: 0x02, left: 0x04, right: 0x08, fire: 0x10,
  },
  atari2600: { // SWCHA ($280) high nibble = P1; INPT4 ($28C) bit 7 = P1 fire
    up: 0x10, down: 0x20, left: 0x40, right: 0x80, // SWCHA bits
    fire: 0x80, // INPT4 bit 7
  },
};

// Which physical buttons each platform actually has. The setInput surface
// accepts the full Xbox-shaped set, but pressing buttons that aren't wired
// on a platform is a silent no-op. This map lets the agent ask "what's real
// here" instead of probing.
const PHYSICAL_BUTTONS = {
  atari800: ["up","down","left","right","south","start","select","l"],
  atari5200: ["up","down","left","right","east","south","start"],
  mac: ["up", "down", "left", "right", "south", "east", "west", "start", "select"],
  amiga: ["up", "down", "left", "right", "south"],
  n64: ["up", "down", "left", "right", "south", "west", "l", "r", "l2", "start"],
  ps1: ["up", "down", "left", "right", "north", "east", "south", "west", "l", "r", "l2", "r2", "start", "select"],
  saturn: ["up", "down", "left", "right", "south", "east", "r", "start"],
  dreamcast: ["up", "down", "left", "right", "north", "east", "south", "west", "start"],
  pico8: ["up", "down", "left", "right", "south", "east"],
  // dpad and start/select are universal on platforms that have any input at all
  nes:       ["up", "down", "left", "right", "east", "west", "start", "select"],
  gb:        ["up", "down", "left", "right", "east", "west", "start", "select"],
  gbc:       ["up", "down", "left", "right", "east", "west", "start", "select"],
  sms:       ["up", "down", "left", "right", "east", "west", "start"],
  gg:        ["up", "down", "left", "right", "east", "west", "start"],
  snes:      ["up", "down", "left", "right", "north", "east", "south", "west", "l", "r", "start", "select"],
  genesis:   ["up", "down", "left", "right", "east", "south", "west", "start"], // 3-button; 6-button adds north + l/r-like Z/X
  gba:       ["up", "down", "left", "right", "east", "south", "l", "r", "start", "select"],
  atari2600: ["up", "down", "left", "right", "south"],
  atari7800: ["up", "down", "left", "right", "east", "south", "start", "select"],
  lynx:      ["up", "down", "left", "right", "east", "south", "start"],
  c64:       ["up", "down", "left", "right", "south"],
  pce:       ["up", "down", "left", "right", "east", "west", "start", "select"], // pad I/II + Run/Select
  msx:       ["up", "down", "left", "right", "east", "west"],                      // joystick + 2 triggers
  sync32:    ["up", "down", "left", "right", "north", "east", "south", "west", "l", "r", "start", "select"], // + lx/ly analog on the same pad
};

/** op:'layout' on the `input` tool - platform input register format + physical buttons. */
export function getInputLayoutCore({ platform }) {
      const layout = HARDWARE_LAYOUTS[platform];
      if (!layout) {
        throw new Error(`no input layout documented for platform '${platform}'. Supported: ${Object.keys(HARDWARE_LAYOUTS).join(", ")}`);
      }
      return {
        platform,
        ...layout,
        physicalButtons: PHYSICAL_BUTTONS[platform] ?? [],
        controllerModel: "romdev uses an Xbox-shaped baseline for input: dpad + 4 face buttons (north/east/south/west) + l/r/l2/r2 + l3/r3 sticks + start/select. Older platforms are subsets - physicalButtons lists what's actually wired. Pressing a button not in that list is a silent no-op.",
        libretroJoypadIds: LIBRETRO_JOYPAD_IDS,
        hardwareBits: HARDWARE_BITS[platform] ?? null,
        hardwareBitsCaveat:
          "libretroJoypadIds are PROTOCOL ids for the input tool; they are NOT the bit positions a ROM reads from the hardware register. " +
          "hardwareBits gives the actual register bits a ROM tests (e.g. SNES: `lda $4218 ; bit #$1000` for start). " +
          "Confusing the two silently breaks input handling.",
        note2: "Names from libretroJoypadIds work universally. Spatial face-button names (north/east/south/west) translate to the right physical button per platform - east is A on NES/SNES, C on Genesis. Prefer spatial names in cross-platform code.",
      };
}

// getInputLayout folded into the `input` tool as input({op:'layout'}).
export function registerInputLayoutTools() { /* folded into `input` */
}

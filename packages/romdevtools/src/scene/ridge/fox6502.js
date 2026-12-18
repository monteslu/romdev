// Fox Hollow. Three rounds share the same projection banks. Index 6 is
// the exit guardian. The sentry pattern changes with the season.
// Only the opt-in build gets these routines. The emitted assembly is
// standalone and can be edited directly without re-baking the landscape.
const systems = {
  c64: [0x67, "jump", "gems", "bits"],
  pce: [0x67, "jump", "gems", "bits"],
  atari5200: [0x67, "jump", "gems", "bits"],
  lynx: [0xc0, "leap", "score", "bits"],
  gametank: [0x30, "air", "score", "bits"],
  atari7800: [0x99, "jump", "gems", "bitmask"],
  atari2600: [0xf8, "jump", "bits", "Flags"],
};

// X is the object index. Preserve X. Carry set admits a pickup.
// The cooldown prevents life drain while the fox is still recovering.
export function hollow6502(id, source, enabled) {
  if (!enabled) return source;
  const [base, air, progress, flags] = systems[id];
  const tia = id === "atari2600";
  const count = tia || id === "atari7800";
  // The 2600 has only three free bytes below its call stack. It charges
  // one life per bad move. Other systems also time a recovery interval.
  const chime =
    {
      atari2600: " lda #32\n sta sound\n lda #29\n sta note",
      atari7800: " lda #28\n sta jingle",
      lynx: " lda #48\n sta cue",
      gametank: "",
    }[id] ?? " jsr ping";
  const code = `
fhRound = $${base.toString(16)}
fhLives = fhRound+1
${tia ? "fhGuards = fhRound+2" : "fhSafe = fhRound+2\nfhClock = fhRound+3\nfhGuards = fhRound+4"}
${
  tia
    ? ""
    : `
fhStart:
 lda #0
 sta fhRound
 sta fhClock
 sta fhSafe
 lda #3
 sta fhLives
 lda #106
 sta fhGuards
 rts
fhTick:
 inc fhClock
 lda fhSafe
 beq fhReady
 dec fhSafe
fhReady:
 lda fhLives
 rts
`
}
fhTouch:
 lda fhLives
 beq fhNo
 lda ${flags},x
 and ${progress}
 bne fhNo
 cpx #6
 bne fhOrdinary
 lda ${progress}
 cmp #63
 bne fhNo
 lda ${air}
 beq fhHit
 lda fhRound
 cmp #2
 beq fhYes
 inc fhRound
 ldy fhRound
 lda fhPatterns,y
 sta fhGuards
 lda #0
 sta ${progress}
${count ? " sta score" : ""}
 lda #3
 sta fhLives
${chime}
 clc
 rts
fhOrdinary:
 lda ${flags},x
 and fhGuards
 beq fhYes
 lda ${air}
 bne fhYes
fhHit:
${
  tia
    ? " dec fhLives"
    : ` lda fhSafe
 bne fhNo
 dec fhLives
 lda #${id === "lynx" ? 20 : id === "gametank" ? 50 : 100}
 sta fhSafe`
}
fhNo:
 clc
 rts
fhYes:
 sec
 rts
fhPatterns:
 .byte 106,85,117
; Oscillate inside the contact cell. Keys stay still.
fhDrift:
 lda ${flags},x
 and fhGuards
 and #127
 beq fhStill
 lda ${tia ? "tick" : "fhClock"}
${id === "lynx" ? "" : " lsr\n lsr"}
 and #15
 tay
 lda fhWave,y
fhStill:
 rts
fhWave:
 .byte 0,1,2,3,4,3,2,1,0,255,254,253,252,253,254,255
`;
  if (!source.includes("; HOLLOW")) throw Error("Missing Fox Hollow source marker");
  // Put zero-page constants before the first reference. C64 and 5200
  // provide FOX_HOLLOW in the outer source before including this code.
  const split = code.indexOf(tia ? "fhTouch:" : "fhStart:");
  return (
    (id === "c64" || id === "atari5200" ? "" : "FOX_HOLLOW=1\n") +
    code.slice(0, split) +
    source.replace("; HOLLOW", tia ? code.slice(split).replaceAll(":\n", "\n") : code.slice(split))
  );
}

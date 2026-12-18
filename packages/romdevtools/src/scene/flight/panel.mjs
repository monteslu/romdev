const font = {
  M: "57755",
  S: "74617",
  K: "55655",
  Y: "55222",
  E: "74747",
  T: "72222",
  U: "55557",
  A: "25755",
  R: "75655",
  F: "74644",
  L: "44447",
  I: "72227",
  G: "74557",
  H: "55755",
  C: "74447",
  O: "75557",
  V: "55552",
  N: "57555",
  D: "65556",
  J: "11152",
  Z: "71247",
  P: "75744",
  " ": "00000",
};
const digit = "75557 26227 71747 71717 55711 74717 74757 71111 75757 75717"
  .replaceAll(" ", "")
  .split("")
  .map(Number);
const back = (v) => ((v & 1) << 2) | (v & 2) | ((v & 4) >> 2);
function panel(s) {
  const o = Buffer.alloc(30);
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 5; j++)
      for (let k = 0; k < 3; k++) {
        const x = i * 4 + k,
          b = x % 20;
        if (font[s[i]][j] & (4 >> k))
          o[6 * j + (x >= 20 ? 3 : 0) + (b < 4 ? 0 : b < 12 ? 1 : 2)] |=
            b < 4 ? 16 << b : b < 12 ? 128 >> (b - 4) : 1 << (b - 12);
      }
  return o;
}
const series = (fn) => Array.from({ length: 16 }, (_, i) => fn(Math.ceil((i * 8) / 15)) & 255);
export const panelData = Object.entries({
  Title: panel("SKYESTUARY"),
  Lost: panel(" GAME OVER"),
  Clear: panel(" ALL CLEAR"),
  Instruments: panel("F  J Z P  "),
  Numbers: digit,
  Backwards: digit.map(back),
  Meter1: series((i) => 256 - (256 >> i)),
})
  .map(([k, v]) => k + "\n    .byte " + v.join(","))
  .join("\n");
